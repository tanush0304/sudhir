import { describe, it, expect } from 'vitest'
import { buildRouteCard, cycleMinError, formatCycleMin, leadTimeByProcess, routeCardCsvLines, routeCardHtml } from './routeCardRules'
import { csvField } from '../../utils/exportUtils'

const product = { id: 'p1', part_no: 'P-1', name: 'Shaft', raw_material: 'old', customer: { code: 'C1', name: 'Acme' }, rm: { rm_code: 'EN8-20', name: 'EN8 20 dia' } }
const machines = [{ id: 'm1', code: 'CNC-1', name: 'Lathe' }, { id: 'm2', code: 'VMC-1', name: 'Mill' }]
const steps = [
  { step_no: 3, step_type: 'JOBWORK', operation: 'Plating', lead_time_days: 7, is_active: true },
  { step_no: 1, step_type: 'MACHINE', operation: 'Turning', default_machine_id: 'm1', is_active: true },
  { step_no: 2, step_type: 'MANUAL', operation: 'Deburring', is_active: true },
  { step_no: 4, step_type: 'MACHINE', operation: 'Milling', default_machine_id: null, is_active: true },
  { step_no: 5, step_type: 'MACHINE', operation: 'Old', default_machine_id: 'm2', is_active: false },
]
const cycleTimes = [
  { product_id: 'p1', machine_id: 'm1', cycle_time_min: '1.5000', is_active: true },
  { product_id: 'p1', machine_id: 'm2', cycle_time_min: 2, is_active: true },
  { product_id: 'p2', machine_id: 'm1', cycle_time_min: 9, is_active: true },
]

describe('route card', () => {
  const card = buildRouteCard(product, steps, machines, cycleTimes)
  it('header: part, customer, raw material (RM master first, old text as fallback)', () => {
    expect(card.header).toEqual({ part_no: 'P-1', part_name: 'Shaft', customer: 'C1 – Acme', raw_material: 'EN8-20 – EN8 20 dia' })
    expect(buildRouteCard({ ...product, rm: null }, [], [], []).header.raw_material).toBe('old')
  })
  it('active steps in order; machine / Job Order / Manual; cycle time of that machine; lead time on job work only', () => {
    expect(card.rows).toEqual([
      { step_no: 1, machine: 'CNC-1 – Lathe', process: 'Turning', cycle_time_min: '1.5', lead_time_days: '' },
      { step_no: 2, machine: 'Manual', process: 'Deburring', cycle_time_min: '', lead_time_days: '' },
      { step_no: 3, machine: 'Job Order', process: 'Plating', cycle_time_min: '', lead_time_days: '7' },
      { step_no: 4, machine: '—', process: 'Milling', cycle_time_min: '', lead_time_days: '' },
    ])
  })
  it('CSV: header lines, blank line, table', () => {
    const lines = routeCardCsvLines(card, csvField).split('\n')
    expect(lines[1]).toBe('"Part No","P-1"')
    expect(lines[5]).toBe('')
    expect(lines[6]).toBe('"Stage No","Machine","Type of Process","Cycle Time (min)","Job work Lead time (days)"')
    expect(lines).toHaveLength(11)
  })
  it('print HTML escapes values; blank copy adds Date / Qty / Sign', () => {
    const html = routeCardHtml({ header: { ...card.header, part_name: '<b>x</b>' }, rows: card.rows })
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).not.toContain('<th>Sign</th>')
    expect(routeCardHtml(card, { blank: true })).toContain('<th>Sign</th>')
  })
})

describe('cycle time (min) helpers', () => {
  it('at most 2 decimals when typed', () => {
    expect(cycleMinError('1.5')).toBeNull()
    expect(cycleMinError('0.75')).toBeNull()
    expect(cycleMinError('0.833')).toMatch(/2 decimals/)
  })
  it('format drops trailing zeros, keeps migrated 4 decimals', () => {
    expect(formatCycleMin('1.5000')).toBe('1.5')
    expect(formatCycleMin('0.8333')).toBe('0.8333')
    expect(formatCycleMin(null)).toBe('')
  })
  it('lead time defaults per active process', () => {
    const m = leadTimeByProcess([{ process: 'Plating', default_lead_time_days: 7 }, { process: 'HT', default_lead_time_days: null }, { process: 'Old', default_lead_time_days: 3, is_active: false }])
    expect([...m]).toEqual([['Plating', 7]])
  })
})
