import { describe, it, expect } from 'vitest'
import { ppm, presetRange, applyMachine, kpis, stagePpm, ppmTrend, pareto, pendingAtVendor, filterLotAlerts, schedulesInRange, formatMinutes } from './dashboardRules'

// Two-step route on p1: step 1 machine M1 (started), step 2 machine M2 (not
// started), plus a manual step 3. Produced must count step 1 only.
const internal = [
  { day: '2026-11-03', month: '2026-11-01', source: 'MACHINE', product_id: 'p1', machine_id: 'm1', step_no: 1, taken_in: 1000, started: 1000, rejected: 10 },
  { day: '2026-11-04', month: '2026-11-01', source: 'MACHINE', product_id: 'p1', machine_id: 'm2', step_no: 2, taken_in: 990, started: 0, rejected: 20 },
  { day: '2026-12-01', month: '2026-12-01', source: 'MANUAL', product_id: 'p1', machine_id: null, step_no: 3, taken_in: 970, started: 0, rejected: 5 },
  { day: '2026-12-02', month: '2026-12-01', source: 'MACHINE', product_id: 'p1', machine_id: 'm1', step_no: 1, taken_in: 500, started: 500, rejected: 0 },
]
const fi = [{ month: '2026-11-01', inspected: 400, rejected: 4 }, { month: '2026-12-01', inspected: 100, rejected: 0 }]
const vendor = [{ month: '2026-11-01', received: 195, vendor_rejected: 5 }]
const customer = [{ month: '2026-11-01', invoiced: 300, complained: 3 }, { month: '2026-12-01', invoiced: 0, complained: 1 }]
const downtime = [{ machine_id: 'm1', downtime_min: 90 }, { machine_id: 'm2', downtime_min: 35 }]
const reasons = [
  { source: 'PRODUCTION', machine_id: 'm1', reason: 'Burr', qty: 10 },
  { source: 'PRODUCTION', machine_id: 'm2', reason: 'Dent', qty: 20 },
  { source: 'MANUAL', machine_id: null, reason: 'Burr', qty: 5 },
  { source: 'FI', machine_id: null, reason: 'Size', qty: 4 },
]
const data = { internal, fi, vendor, customer, downtime, reasons }

describe('ppm', () => {
  it('rounds and is null without a base', () => {
    expect(ppm(1, 3)).toBe(333333)
    expect(ppm(5, 0)).toBeNull()
  })
})

describe('presetRange', () => {
  it('this / last month, quarter, FY (Apr–Mar)', () => {
    expect(presetRange('this-month', '2026-12-04')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetRange('last-month', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(presetRange('last-month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(presetRange('this-quarter', '2026-12-04')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(presetRange('this-quarter', '2026-04-01')).toEqual({ from: '2026-04-01', to: '2026-06-30' })
    expect(presetRange('this-fy', '2026-12-04')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
    expect(presetRange('this-fy', '2027-02-10')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
  })
})

describe('kpis', () => {
  it('produced = pieces started (no double count), internal PPM over it', () => {
    const k = kpis(data)
    expect(k.produced).toBe(1500)
    expect(k.rejected).toBe(35)
    expect(k.internalPpm).toBe(23333)
    expect(k.fiPpm).toBe(ppm(4, 500))
    expect(k.vendorPpm).toBe(25000) // 5 / (195 + 5)
    expect(k.customerPpm).toBe(ppm(4, 300))
    expect(k.downtimeMin).toBe(125)
  })
  it('machine filter: that machine’s output, rejects, downtime and production reasons only', () => {
    const m2 = applyMachine(data, 'm2')
    const k = kpis(m2)
    expect(k.produced).toBe(0)
    expect(k.rejected).toBe(20)
    expect(k.internalPpm).toBeNull()
    expect(k.downtimeMin).toBe(35)
    expect(m2.reasons.map((r) => r.reason)).toEqual(['Dent'])
    expect(k.fiPpm).toBe(kpis(data).fiPpm) // FI not machine-based
    expect(applyMachine(data, '')).toBe(data)
  })
})

describe('stagePpm', () => {
  it('by stage type, or by route step for one product', () => {
    expect(stagePpm(internal)).toEqual([
      { key: 'MACHINE', label: 'Machine', takenIn: 2490, rejected: 30, ppm: ppm(30, 2490) },
      { key: 'MANUAL', label: 'Manual', takenIn: 970, rejected: 5, ppm: ppm(5, 970) },
    ])
    const steps = stagePpm(internal, { byStep: true, stepLabel: (no) => `S${no}` })
    expect(steps.map((s) => [s.label, s.ppm])).toEqual([['S1', ppm(10, 1500)], ['S2', ppm(20, 990)], ['S3', ppm(5, 970)]])
  })
})

describe('ppmTrend', () => {
  it('one row per month, null where there is no base', () => {
    expect(ppmTrend(data)).toEqual([
      { month: '2026-11', internal: ppm(30, 1000), fi: ppm(4, 400), vendor: 25000, customer: 10000 },
      { month: '2026-12', internal: ppm(5, 500), fi: 0, vendor: null, customer: null },
    ])
  })
})

describe('pareto', () => {
  it('sorted with cumulative %, filtered by source, rest folded into Others', () => {
    expect(pareto(reasons)).toEqual([
      { reason: 'Dent', qty: 20, cumPct: 51.3 },
      { reason: 'Burr', qty: 15, cumPct: 89.7 },
      { reason: 'Size', qty: 4, cumPct: 100 },
    ])
    expect(pareto(reasons, { source: 'FI' })).toEqual([{ reason: 'Size', qty: 4, cumPct: 100 }])
    expect(pareto(reasons, { top: 1 }).map((r) => r.reason)).toEqual(['Dent', 'Others'])
  })
})

describe('tables', () => {
  it('pending at vendor: open DCs only, oldest first, filtered', () => {
    const rows = [
      { dispatch_id: 'a', dc_no: 'DC-2', dc_date: '2026-11-05', age_days: 30, pending: 10, customer_id: 'c1', product_id: 'p1' },
      { dispatch_id: 'b', dc_no: 'DC-1', dc_date: '2026-11-01', age_days: 34, pending: 5, customer_id: 'c2', product_id: 'p2' },
      { dispatch_id: 'c', dc_no: 'DC-3', dc_date: '2026-10-01', pending: 0, customer_id: 'c1', product_id: 'p1' },
    ]
    expect(pendingAtVendor(rows).map((r) => r.dispatch_id)).toEqual(['b', 'a'])
    expect(pendingAtVendor(rows, { customerId: 'c1' }).map((r) => r.dispatch_id)).toEqual(['a'])
    expect(filterLotAlerts([{ product_id: 'p1', customer_id: 'c1' }], { productId: 'p2' })).toEqual([])
  })
  it('pending at vendor: overdue first', () => {
    const rows = [
      { dispatch_id: 'old', dc_no: 'DC-1', age_days: 40, pending: 5, lead_time_days: null },
      { dispatch_id: 'late', dc_no: 'DC-2', age_days: 10, pending: 5, lead_time_days: 7 },
    ]
    expect(pendingAtVendor(rows).map((r) => r.dispatch_id)).toEqual(['late', 'old'])
  })
  it('schedules by month inside the range', () => {
    const s = [{ month: '2026-10-01', customer_id: 'c1' }, { month: '2026-11-01', customer_id: 'c1' }, { month: '2026-12-01', customer_id: 'c2' }]
    expect(schedulesInRange(s, { from: '2026-11-15', to: '2026-12-10' }).map((x) => x.month)).toEqual(['2026-11-01', '2026-12-01'])
    expect(schedulesInRange(s, { from: '2026-11-15', to: '2026-12-10', customerId: 'c2' }).map((x) => x.month)).toEqual(['2026-12-01'])
  })
  it('formats minutes', () => expect(formatMinutes(125)).toBe('2 h 05 m'))
})
