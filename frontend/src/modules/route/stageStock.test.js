import { describe, expect, it } from 'vitest'
import { routesByProduct, stockContext, stepOutput, stepInput, availableAtStep, preRouteOutput, finishedOutput, lastRouteStep, overAvailableWarnings, stepsOfType, stepLabel } from './stageStock'
import { availableToSend } from '../jobWork/jobWorkRules'
import { receiptSources, inspectedTotals } from '../quality/finalInspectionRules'

const step = (product_id, step_no, step_type, operation, extra = {}) => ({ product_id, step_no, step_type, operation, ...extra })

// P1: 1 Turning (MACHINE) -> 2 Milling (MACHINE) -> 3 Plating (JOBWORK) -> final inspection
const routeRows = [
  step('P1', 3, 'JOBWORK', 'Plating'),
  step('P1', 1, 'MACHINE', 'Turning', { default_machine_id: 'm1' }),
  step('P1', 2, 'MACHINE', 'Milling', { default_machine_id: 'm2' }),
  step('P1', 9, 'MANUAL', 'Old step', { is_active: false }),
]
const prodLogs = [
  { id: 'a', product_id: 'P1', step_no: 1, produced_qty: 1000, rejected_qty: 20 }, // good 980
  { id: 'b', product_id: 'P1', step_no: null, produced_qty: 100, rejected_qty: 0 }, // old row -> step 1 (first step is MACHINE)
  { id: 'c', product_id: 'P1', step_no: 2, produced_qty: 900, rejected_qty: 10 }, // good 890
]
const dispatches = [{ id: 'd1', product_id: 'P1', step_no: 3, qty: 600, dc_no: 'DC-1' }]
const receipts = [{ id: 'r1', dispatch_id: 'd1', receipt_date: '2026-12-01', received_qty: 550, vendor_reject_qty: 5 }]
const routes = routesByProduct(routeRows)
const ctx = stockContext({ routes, prodLogs, dispatches, receipts })

describe('route', () => {
  it('active steps in step order', () => {
    expect(routes.get('P1').map((s) => s.step_no)).toEqual([1, 2, 3])
    expect(stepsOfType(routes.get('P1'), 'MACHINE').map((s) => s.operation)).toEqual(['Turning', 'Milling'])
    expect(stepLabel(routes.get('P1')[2])).toBe('3 – Plating (Job work)')
  })
})

describe('machine -> machine -> job work -> final inspection', () => {
  it('step 1 (first, MACHINE) has no limit; old no-step rows count as step 1', () => {
    expect(availableAtStep(ctx, 'P1', 1)).toBeNull()
    expect(stepOutput(ctx, 'P1', routes.get('P1')[0])).toBe(1080)
  })
  it('step 2 = good out of step 1 - produced at step 2', () => {
    expect(availableAtStep(ctx, 'P1', 2)).toBe(1080 - 900)
  })
  it('step 3 (job work) = good out of step 2 - sent on DCs at step 3', () => {
    expect(stepInput(ctx, 'P1', routes.get('P1')[2])).toBe(600)
    expect(availableAtStep(ctx, 'P1', 3)).toBe(890 - 600)
    expect(availableToSend({ productId: 'P1', stepNo: 3, ctx })).toBe(290)
    expect(availableToSend({ productId: 'P1', stepNo: 3, ctx, excludeDispatchId: 'd1' })).toBe(890)
  })
  it('final inspection: last step is job work -> per receipt (good received - inspected)', () => {
    expect(lastRouteStep(ctx, 'P1').step_type).toBe('JOBWORK')
    const src = receiptSources({ productId: 'P1', lastStep: 3, receipts, dispatchesById: new Map(dispatches.map((d) => [d.id, d])), inspectedByReceipt: inspectedTotals([{ receipt_id: 'r1', inspected_qty: 50 }]).byReceipt })
    expect(src.map((s) => s.available)).toEqual([500])
  })
  it('a step not on the route has no limit', () => {
    expect(availableAtStep(ctx, 'P1', 9)).toBeNull()
  })
})

describe('first step job work / manual, last step in-house', () => {
  // P2: 1 Plating (JOBWORK) -> 2 Deburring (MANUAL)
  const r = routesByProduct([step('P2', 1, 'JOBWORK', 'Plating'), step('P2', 2, 'MANUAL', 'Deburring')])
  const c = stockContext({
    routes: r,
    prodLogs: [{ product_id: 'P2', step_no: null, produced_qty: 500, rejected_qty: 50 }],
    manualLogs: [
      { product_id: 'P2', step_no: 2, qty_done: 300, rejected_qty: 10 },
      { product_id: 'P2', step_no: null, qty_done: 999, rejected_qty: 0 }, // no step: not counted
    ],
    dispatches: [{ id: 'x', product_id: 'P2', step_no: 1, qty: 400 }],
    receipts: [{ dispatch_id: 'x', received_qty: 380 }],
  })
  it('first JOBWORK step takes pre-route production', () => {
    expect(preRouteOutput(c, 'P2')).toBe(450)
    expect(availableAtStep(c, 'P2', 1)).toBe(450 - 400)
  })
  it('MANUAL step = good received - qty done', () => {
    expect(availableAtStep(c, 'P2', 2)).toBe(380 - 300)
  })
  it('final inspection from the last in-house step = its good out', () => {
    expect(finishedOutput(c, 'P2')).toBe(290)
  })
  it('no route: final inspection takes all production', () => {
    expect(finishedOutput(stockContext({ routes: new Map(), prodLogs: [{ product_id: 'P3', produced_qty: 70, rejected_qty: 5 }] }), 'P3')).toBe(65)
  })
})

describe('over-available warnings for a grid', () => {
  it('sums the rows of one product + step, warns each of them', () => {
    const ctx2 = stockContext({ routes, prodLogs: prodLogs.filter((l) => l.id !== 'c'), dispatches, receipts })
    const w = overAvailableWarnings(ctx2, [
      { key: 'k1', product_id: 'P1', step_no: '2', qty: 700 },
      { key: 'k2', product_id: 'P1', step_no: '2', qty: 500 },
      { key: 'k3', product_id: 'P1', step_no: '1', qty: 99999 }, // first MACHINE step: no limit
    ], 'Produced')
    expect(w.get('k1')).toBe('Produced at step 2 (1200 in total) is more than available at that step (1080).')
    expect(w.get('k2')).toBe(w.get('k1'))
    expect(w.has('k3')).toBe(false)
  })
  it('rows of an earlier step on the same screen feed the later step', () => {
    const ctx3 = stockContext({ routes, prodLogs: [], dispatches: [], receipts: [] })
    const entries = [
      { key: 's1', product_id: 'P1', step_no: '1', qty: 500, log: { product_id: 'P1', step_no: '1', produced_qty: 500, rejected_qty: 10 } },
      { key: 's2', product_id: 'P1', step_no: '2', qty: 490, log: { product_id: 'P1', step_no: '2', produced_qty: 490, rejected_qty: 0 } },
    ]
    expect(overAvailableWarnings(ctx3, entries, 'Produced', 'prodLogs').size).toBe(0)
    entries[1].qty = 491
    expect(overAvailableWarnings(ctx3, entries, 'Produced', 'prodLogs').get('s2')).toMatch(/available at that step \(490\)/)
  })
  it('no warning within available or without a step', () => {
    const w = overAvailableWarnings(ctx, [{ key: 'k', product_id: 'P1', step_no: '2', qty: 180 }, { key: 'z', product_id: 'P1', step_no: '', qty: 1e6 }])
    expect(w.size).toBe(0)
  })
})
