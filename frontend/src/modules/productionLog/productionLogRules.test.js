import { describe, expect, it } from 'vitest'
import { cycleTimeLookup, cycleTimeFor, capacity, runMinutes, emptyRow, isRowEmpty, rowErrors, rowWarnings, checkGrid, toPayload, daySummary, missingMachines, buildGrid, yesterdayISO, operatorClashes, OPERATOR_ON_TWO_MACHINES_BLOCKS, activeShifts, defaultShift, shiftHoursFor } from './productionLogRules'

const M1 = { id: 'm1', code: 'CNC-03', default_product_id: 'p1', is_active: true }
const M2 = { id: 'm2', code: 'CNC-06', default_product_id: 'p2', is_active: true }
const OFF = { id: 'm3', code: 'OLD-01', default_product_id: null, is_active: false }
const row = (over = {}) => ({ ...emptyRow(M1), ...over })

describe('capacity', () => {
  it('= (shift*60 - lunch - downtime) / cycle time (min), rounded down', () => {
    // (8*60 - 30 - 0) / 0.75 = 600 (same as 45 sec before 017)
    expect(capacity(row({ lunch_min: '30' }), 0.75)).toBe(600)
    // (10*60 - 30 - 60) / 2.25 = 226.67 -> 226
    expect(capacity(row({ shift_hours: '10', lunch_min: '30', downtime_min: '60' }), 2.25)).toBe(226)
    // decimal minutes: 480 / 1.5 = 320
    expect(capacity(row(), 1.5)).toBe(320)
  })
  it('exact divisions are not lost to floating point', () => {
    // 480 / 0.1 is 4799.999... in floating point; must be 4800
    expect(capacity(row(), 0.1)).toBe(4800)
    // migrated 50 sec = 0.8333 min: 480 / 0.8333 = 576.02 -> 576
    expect(capacity(row(), '0.8333')).toBe(576)
  })
  it('is null without a cycle time and never negative', () => {
    expect(capacity(row(), null)).toBeNull()
    expect(capacity(row(), 0)).toBeNull()
    expect(capacity(row({ downtime_min: '600' }), 0.75)).toBe(0)
  })
  it('run minutes subtract lunch and downtime', () => {
    expect(runMinutes(row({ shift_hours: '8.5', lunch_min: '30', downtime_min: '15' }))).toBe(465)
  })
})

describe('empty rows', () => {
  it('a fresh row (machine, default product, 8 hrs) is empty', () => {
    expect(isRowEmpty(row())).toBe(true)
  })
  it('zeros alone still count as empty', () => {
    expect(isRowEmpty(row({ produced_qty: '0', downtime_min: '0' }))).toBe(true)
  })
  it('any typed value makes it filled', () => {
    expect(isRowEmpty(row({ produced_qty: '10' }))).toBe(false)
    expect(isRowEmpty(row({ remarks: 'power cut' }))).toBe(false)
    expect(isRowEmpty(row({ operator_id: 'e1' }))).toBe(false)
  })
  it('a saved row is never empty (it is re-saved)', () => {
    expect(isRowEmpty(row({ id: 'x' }))).toBe(false)
  })
  it('checkGrid and the summary skip empty rows', () => {
    const rows = [row(), row({ produced_qty: '100' }), { ...emptyRow(M2) }]
    const checked = checkGrid(rows, new Map([[M1.id, M1], [M2.id, M2]]), new Map())
    expect(checked).toHaveLength(1)
    expect(daySummary(rows).produced).toBe(100)
  })
})

describe('validation (blocking)', () => {
  it('produced = 0 with downtime > 0 and a reason is valid (breakdown day)', () => {
    expect(rowErrors(row({ produced_qty: '0', downtime_min: '480', downtime_reason_id: 'r1' }))).toEqual([])
  })
  it('rejection reason only when rejected > 0', () => {
    expect(rowErrors(row({ produced_qty: '100', rejected_qty: '5' }))).toContain('Rejection reason is required when rejected > 0.')
    expect(rowErrors(row({ produced_qty: '100', rejected_qty: '0' }))).toEqual([])
  })
  it('downtime reason only when downtime > 0', () => {
    expect(rowErrors(row({ downtime_min: '30' }))).toContain('Downtime reason is required when downtime > 0.')
  })
  it('product required; shift hours 0-24 with one decimal; whole non-negative numbers', () => {
    expect(rowErrors(row({ product_id: '', produced_qty: '1' }))).toContain('Product is required.')
    expect(rowErrors(row({ shift_hours: '25' }))).toContain('Shift hours must be between 0 and 24.')
    expect(rowErrors(row({ shift_hours: '8.25' }))).toContain('Shift hours can have at most one decimal (e.g. 8.5).')
    expect(rowErrors(row({ produced_qty: '-1' }))).toContain('Produced must be a whole number, 0 or more.')
    expect(rowErrors(row({ produced_qty: '1.5' }))).toContain('Produced must be a whole number, 0 or more.')
  })
  it('same machine + same product twice on one date + shift is refused; another product is fine', () => {
    const a = row({ produced_qty: '1' })
    expect(rowErrors(row({ produced_qty: '2' }), [a])).toContain('This machine already has a row for this product and step on this date and shift.')
    expect(rowErrors(row({ product_id: 'p2', produced_qty: '2' }), [a])).toEqual([])
    expect(rowErrors({ ...emptyRow(M2, 'p1'), produced_qty: '2' }, [a])).toEqual([])
  })
})

describe('cycle time per machine + product', () => {
  const cycleTimes = new Map([['p1|m1', 0.75], ['p1|m2', 0.5]])
  it("uses the row's own machine + product", () => {
    expect(cycleTimeFor(cycleTimes, row())).toBe(0.75)
    expect(cycleTimeFor(cycleTimes, { ...emptyRow(M2), product_id: 'p1' })).toBe(0.5)
  })
  it('lookup keeps active rows only', () => {
    const map = cycleTimeLookup([
      { product_id: 'p1', machine_id: 'm1', cycle_time_min: '1.50', is_active: true },
      { product_id: 'p1', machine_id: 'm2', cycle_time_min: 0.5, is_active: false },
    ])
    expect([...map]).toEqual([['p1|m1', 1.5]])
  })
  it('none for another machine / product, or with no table', () => {
    expect(cycleTimeFor(cycleTimes, { ...emptyRow(M2) })).toBeUndefined() // p2 on m2
    expect(cycleTimeFor(undefined, row())).toBeUndefined()
  })
  it('checkGrid warns on capacity only where that machine + product has a cycle time', () => {
    const rows = [row({ produced_qty: '700' }), { ...emptyRow(M2), produced_qty: '99999' }]
    const checked = checkGrid(rows, new Map([[M1.id, M1], [M2.id, M2]]), cycleTimes)
    expect(checked[0].warnings).toContain('Produced is more than capacity (640).')
    expect(checked[1].warnings).toEqual([]) // p2 on m2: no cycle time -> no capacity warning
  })
})

describe('warnings (non-blocking)', () => {
  const product = 0.75 // cycle time (min) for the row's machine + product
  it('none for a normal row', () => {
    expect(rowWarnings(row({ produced_qty: '500', lunch_min: '30' }), M1, product)).toEqual([])
  })
  it('product differs from the machine default', () => {
    expect(rowWarnings(row({ product_id: 'p9' }), M1, null)).toContain("Product differs from the machine's default product.")
  })
  it('rejected > produced', () => {
    expect(rowWarnings(row({ produced_qty: '5', rejected_qty: '6' }), M1, null)).toContain('Rejected is more than produced.')
  })
  it('produced > capacity, only with a cycle time', () => {
    expect(rowWarnings(row({ produced_qty: '601', lunch_min: '30' }), M1, product)).toContain('Produced is more than capacity (600).')
    expect(rowWarnings(row({ produced_qty: '601', lunch_min: '30' }), M1, undefined)).toEqual([])
  })
  it('downtime + lunch > shift minutes', () => {
    expect(rowWarnings(row({ lunch_min: '30', downtime_min: '460' }), M1, null)).toContain('Downtime + lunch is more than the shift minutes.')
  })
})

describe('payload, summary, missing, grid', () => {
  it('types numbers, blanks -> null / 0', () => {
    expect(toPayload(row({ produced_qty: '100', remarks: '  ok ' }), '2026-12-02', 's1')).toEqual({
      entry_date: '2026-12-02', shift_id: 's1', machine_id: 'm1', product_id: 'p1', step_no: null, operator_id: null, shift_hours: 8, lunch_min: 0,
      produced_qty: 100, rejected_qty: 0, rejection_reason_id: null, downtime_min: 0, downtime_reason_id: null, remarks: 'ok',
    })
  })
  it('PPM = rejected / produced * 1,000,000; null when nothing produced', () => {
    expect(daySummary([row({ produced_qty: '2000', rejected_qty: '3', downtime_min: '20' })])).toEqual({ produced: 2000, rejected: 3, downtime: 20, ppm: 1500 })
    expect(daySummary([row({ downtime_min: '480' })]).ppm).toBeNull()
  })
  it('missing = active machines without a filled row', () => {
    expect(missingMachines([M1, M2, OFF], [row({ produced_qty: '1' }), emptyRow(M2)]).map((m) => m.code)).toEqual(['CNC-06'])
  })
  it('grid: saved rows for a machine, else one empty row per active machine', () => {
    const logs = [
      { id: 'l1', machine_id: 'm1', product_id: 'p1', shift_hours: 8, produced_qty: 10 },
      { id: 'l2', machine_id: 'm1', product_id: 'p5', shift_hours: 8, produced_qty: 4 },
    ]
    const grid = buildGrid([M1, M2, OFF], logs)
    expect(grid.map((r) => [r.machine_id, r.product_id, r.id])).toEqual([['m1', 'p1', 'l1'], ['m1', 'p5', 'l2'], ['m2', 'p2', null]])
  })
  it('grid: new rows take the shift regular hours', () => {
    expect(buildGrid([M1], [], '10.5')[0].shift_hours).toBe('10.5')
    expect(emptyRow(M1, 'p1', '12').shift_hours).toBe('12')
  })
  it('yesterday in local time', () => {
    expect(yesterdayISO(new Date(2026, 0, 1, 10))).toBe('2025-12-31')
  })
})

describe('shifts', () => {
  const DAY = { id: 's1', name: 'Day', start_time: '08:00:00', regular_hours: 8 }
  const NIGHT = { id: 's2', name: 'Night', start_time: '20:00:00', regular_hours: 7.5 }
  const EARLY = { id: 's0', name: 'Early', start_time: '06:00:00', regular_hours: 8, is_active: false }
  it('active shifts in start-time order', () => {
    expect(activeShifts([NIGHT, EARLY, DAY]).map((s) => s.id)).toEqual(['s1', 's2'])
  })
  it('default = Day, else first active, else null', () => {
    expect(defaultShift([NIGHT, DAY]).id).toBe('s1')
    expect(defaultShift([NIGHT, EARLY]).id).toBe('s2')
    expect(defaultShift([EARLY])).toBeNull()
  })
  it('shift hours default from regular hours, 8 when unknown', () => {
    expect(shiftHoursFor(NIGHT)).toBe('7.5')
    expect(shiftHoursFor(undefined)).toBe('8')
    expect(shiftHoursFor({ regular_hours: null })).toBe('8')
  })
})

describe('operator on two machines', () => {
  const machinesById = new Map([[M1.id, M1], [M2.id, M2]])
  const employeesById = new Map([['e1', { id: 'e1', name: 'Ravi' }]])
  it('warns (not blocks) when the same operator is on another machine', () => {
    expect(OPERATOR_ON_TWO_MACHINES_BLOCKS).toBe(false)
    const a = row({ operator_id: 'e1', produced_qty: '1' })
    const b = { ...emptyRow(M2), operator_id: 'e1', produced_qty: '2' }
    const [ca, cb] = checkGrid([a, b], machinesById, new Map(), employeesById)
    expect(ca.warnings).toContain('Ravi is already on CNC-06 this shift.')
    expect(cb.warnings).toContain(`Ravi is already on ${M1.code} this shift.`)
    expect(ca.errors).toEqual([])
  })
  it('changeover rows of the same machine with the same operator do not warn', () => {
    const a = row({ operator_id: 'e1', produced_qty: '1' })
    const b = row({ product_id: 'p2', operator_id: 'e1', produced_qty: '2' })
    expect(operatorClashes(a, [b], machinesById, employeesById)).toEqual([])
  })
  it('no operator, different operators or an empty row: no warning', () => {
    const a = row({ produced_qty: '1' })
    expect(operatorClashes(a, [{ ...emptyRow(M2), produced_qty: '1' }], machinesById, employeesById)).toEqual([])
    expect(operatorClashes(row({ operator_id: 'e1' }), [{ ...emptyRow(M2), operator_id: 'e2' }], machinesById, employeesById)).toEqual([])
  })
  it('one message per other machine, even with changeovers there', () => {
    const others = [{ ...emptyRow(M2), operator_id: 'e1' }, { ...emptyRow(M2, 'p9'), operator_id: 'e1' }]
    expect(operatorClashes(row({ operator_id: 'e1' }), others, machinesById, employeesById)).toHaveLength(1)
  })
})

describe('route step on the grid', () => {
  it('same machine + product on two different steps is allowed', () => {
    const a = row({ step_no: '1', produced_qty: '1' })
    expect(rowErrors(row({ step_no: '2', produced_qty: '2' }), [a])).toEqual([])
    expect(rowErrors(row({ step_no: '1', produced_qty: '2' }), [a])).toContain('This machine already has a row for this product and step on this date and shift.')
  })
  it('grid pre-fills the step with suggestStep(machine, product)', () => {
    const grid = buildGrid([M1, M2], [], '8', (m) => (m.id === 'm1' ? '3' : ''))
    expect(grid.map((r) => r.step_no)).toEqual(['3', ''])
  })
  it('saved rows from before routes (no step) get the suggested step', () => {
    const grid = buildGrid([M1], [{ id: 'l1', machine_id: 'm1', product_id: 'p1', step_no: null, shift_hours: 8 }], '8', () => '1')
    expect(grid[0].step_no).toBe('1')
  })
  it('payload sends the step as a number', () => {
    expect(toPayload(row({ step_no: '2' }), 'd', 's').step_no).toBe(2)
  })
})
