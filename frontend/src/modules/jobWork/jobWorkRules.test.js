import { describe, expect, it } from 'vitest'
import {
  receiptTotals, pendingQty, productionTotals, firstProductionDates, availableToSend, lotAlerts,
  addDays, daysBetween, suggestProdRange, nextDcNo, checkDispatch, checkReceipt, filterRows,
} from './jobWorkRules'
import { routesByProduct, stockContext } from '../route/stageStock'

// Product p1 goes Plating (step 1) then Heat treatment (step 2).
const logs = [
  { product_id: 'p1', entry_date: '2026-11-03', produced_qty: 1000, rejected_qty: 20 },
  { product_id: 'p1', entry_date: '2026-11-01', produced_qty: 1500, rejected_qty: 30 },
  { product_id: 'p2', entry_date: '2026-11-05', produced_qty: 100, rejected_qty: 0 },
]
const dispatches = [
  { id: 'd1', dc_no: 'DC-0001', dc_date: '2026-11-10', product_id: 'p1', step_no: 1, vendor_id: 'v1', qty: 1500, prod_from: '2026-11-01', prod_to: '2026-11-09' },
  { id: 'd2', dc_no: 'DC-0002', dc_date: '2026-11-20', product_id: 'p1', step_no: 2, vendor_id: 'v2', qty: 600, prod_from: null, prod_to: '2026-11-19' },
]
const receipts = [
  { id: 'r1', dispatch_id: 'd1', received_qty: 800, vendor_reject_qty: 10 },
  { id: 'r2', dispatch_id: 'd1', received_qty: 400, vendor_reject_qty: 5 },
  { id: 'r3', dispatch_id: 'd2', received_qty: 100, vendor_reject_qty: 0 },
]
const prodTotals = productionTotals(logs)
const jw = (product_id, step_no, operation) => ({ product_id, step_no, step_type: 'JOBWORK', operation })
const routes = routesByProduct([jw('p1', 1, 'Plating'), jw('p1', 2, 'Heat treatment'), jw('p1', 3, 'Passivation'), jw('p2', 1, 'Plating'), jw('p9', 1, 'Plating')])
// logs have no step (pre-route production) and the routes start with job work
const ctx = { ctx: stockContext({ routes, prodLogs: logs, dispatches, receipts }) }

describe('totals and pending', () => {
  it('net production = produced - rejected, per product', () => {
    expect(prodTotals.get('p1')).toBe(2450)
    expect(prodTotals.get('p2')).toBe(100)
  })
  it('first production date per product', () => {
    expect(firstProductionDates(logs).get('p1')).toBe('2026-11-01')
  })
  it('pending = sent - received - vendor rejects (partial receipts add up)', () => {
    const t = receiptTotals(receipts)
    expect(t.get('d1')).toEqual({ received: 1200, rejected: 15 })
    expect(pendingQty(dispatches[0], t)).toBe(285)
    expect(pendingQty(dispatches[1], t)).toBe(500)
  })
  it('a receipt being edited is left out of the totals', () => {
    expect(pendingQty(dispatches[0], receiptTotals(receipts, 'r2'))).toBe(690)
  })
  it('pending never goes below 0', () => {
    expect(pendingQty({ id: 'x', qty: 5 }, receiptTotals([{ dispatch_id: 'x', received_qty: 9, vendor_reject_qty: 0 }]))).toBe(0)
  })
})

describe('available to send', () => {
  it('step 1: net production - already sent on step 1', () => {
    expect(availableToSend({ productId: 'p1', stepNo: 1, ...ctx })).toBe(2450 - 1500)
  })
  it('step 2: good received from step 1 (rejects excluded) - already sent on step 2', () => {
    expect(availableToSend({ productId: 'p1', stepNo: 2, ...ctx })).toBe(1200 - 600)
  })
  it('step 3: received from step 2, nothing sent yet', () => {
    expect(availableToSend({ productId: 'p1', stepNo: '3', ...ctx })).toBe(100)
  })
  it('editing a DC does not count its own qty as already sent', () => {
    expect(availableToSend({ productId: 'p1', stepNo: 1, ...ctx, excludeDispatchId: 'd1' })).toBe(2450)
  })
  it('a product with no production has nothing to send', () => {
    expect(availableToSend({ productId: 'p9', stepNo: 1, ...ctx })).toBe(0)
  })
})

describe('lot alerts', () => {
  it('lists products whose first job-work step available >= lot size', () => {
    const products = [
      { id: 'p1', part_no: 'A', lot_size: 950, is_active: true }, // available 950
      { id: 'p2', part_no: 'B', lot_size: 200, is_active: true }, // available 100
      { id: 'p3', part_no: 'C', lot_size: 1, is_active: true }, // no route
    ]
    expect(lotAlerts({ products, ...ctx }).map((a) => [a.product.part_no, a.available])).toEqual([['A', 950]])
  })
  it('ignores products without a lot size, or inactive ones', () => {
    const products = [{ id: 'p1', lot_size: null }, { id: 'p2', lot_size: 1, is_active: false }]
    expect(lotAlerts({ products, ...ctx })).toEqual([])
  })
})

describe('production range suggestion', () => {
  const firstProdDates = firstProductionDates(logs)
  it('from = day after previous DC prod_to (same step); to = DC date', () => {
    expect(suggestProdRange({ productId: 'p1', stepNo: 1, dcDate: '2026-12-01', dispatches, firstProdDates })).toEqual({ prod_from: '2026-11-10', prod_to: '2026-12-01' })
  })
  it('first DC of a step starts at the first production date', () => {
    expect(suggestProdRange({ productId: 'p2', stepNo: 1, dcDate: '2026-12-01', dispatches, firstProdDates })).toEqual({ prod_from: '2026-11-05', prod_to: '2026-12-01' })
  })
  it('another step has its own history', () => {
    expect(suggestProdRange({ productId: 'p1', stepNo: 2, dcDate: '2026-12-01', dispatches, firstProdDates }).prod_from).toBe('2026-11-20')
  })
  it('the DC being edited is not its own "previous" DC', () => {
    expect(suggestProdRange({ productId: 'p1', stepNo: 1, dcDate: '2026-11-10', dispatches, firstProdDates, excludeDispatchId: 'd1' }).prod_from).toBe('2026-11-01')
  })
  it('date helpers cross month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(daysBetween('2026-11-10', '2026-12-03')).toBe(23)
  })
})

describe('DC number', () => {
  it('increments the highest number, keeping prefix and width', () => {
    expect(nextDcNo(['DC-0009', 'DC-0041', 'DC-0002'])).toBe('DC-0042')
    expect(nextDcNo(['99'])).toBe('100')
    expect(nextDcNo([])).toBe('')
    expect(nextDcNo(['manual'])).toBe('')
  })
})

describe('outward DC checks', () => {
  const steps = [{ step_no: 1 }, { step_no: 2 }]
  const ok = { dc_no: 'DC-1', dc_date: '2026-12-01', product_id: 'p1', step_no: '1', vendor_id: 'v1', qty: '100', prod_from: '2026-11-01', prod_to: '2026-11-30' }
  const fields = (form, extra) => checkDispatch(form, { steps, ...extra }).errors.map((e) => e.field)
  it('a complete DC passes', () => {
    expect(checkDispatch(ok, { steps, available: 500 })).toEqual({ errors: [], warnings: [] })
  })
  it('requires DC no, date, product, step, vendor and a whole qty > 0', () => {
    expect(fields({ ...ok, dc_no: ' ', dc_date: '', vendor_id: '', qty: '0' })).toEqual(['dc_no', 'dc_date', 'vendor_id', 'qty'])
    expect(fields({ ...ok, qty: '2.5' })).toEqual(['qty'])
  })
  it('refuses a duplicate DC no (case-insensitive)', () => {
    expect(fields(ok, { dcNos: ['dc-1'] })).toEqual(['dc_no'])
  })
  it('refuses a product without steps, or a step it does not have', () => {
    expect(fields(ok, { steps: [] })).toContain('product_id')
    expect(fields({ ...ok, step_no: '3' })).toEqual(['step_no'])
  })
  it('prod_to must not be before prod_from', () => {
    expect(fields({ ...ok, prod_from: '2026-12-02', prod_to: '2026-12-01' })).toEqual(['prod_to'])
  })
  it("qty can't drop below what already came back", () => {
    expect(fields({ ...ok, qty: '50' }, { minQty: 80 })).toEqual(['qty'])
  })
  it('qty > available is only a warning', () => {
    const r = checkDispatch({ ...ok, qty: '600' }, { steps, available: 500 })
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual(['Qty 600 is more than available to send (500).'])
  })
})

describe('inward DC checks', () => {
  const dispatch = { id: 'd1', dc_date: '2026-11-10' }
  const ok = { receipt_date: '2026-11-15', received_qty: '200', vendor_reject_qty: '5' }
  const fields = (form, pending = 285) => checkReceipt(form, { dispatch, pending }).map((e) => e.field)
  it('a receipt within pending passes; partial is fine', () => {
    expect(fields(ok)).toEqual([])
  })
  it('received + rejects may equal pending but not exceed it', () => {
    expect(fields({ ...ok, received_qty: '280' })).toEqual([])
    expect(checkReceipt({ ...ok, received_qty: '281' }, { dispatch, pending: 285 })[0].message).toBe('Received + rejects (286) is more than pending at the vendor (285).')
  })
  it('receipt date can be the DC date, not before it', () => {
    expect(fields({ ...ok, receipt_date: '2026-11-10' })).toEqual([])
    expect(fields({ ...ok, receipt_date: '2026-11-09' })).toEqual(['receipt_date'])
  })
  it('rejects-only receipt is allowed; an all-zero one is not', () => {
    expect(fields({ ...ok, received_qty: '', vendor_reject_qty: '7' })).toEqual([])
    expect(fields({ ...ok, received_qty: '0', vendor_reject_qty: '' })).toEqual(['received_qty'])
  })
  it('whole numbers only; a DC must be picked', () => {
    expect(fields({ ...ok, vendor_reject_qty: '-1' })).toEqual(['vendor_reject_qty'])
    expect(checkReceipt(ok, { dispatch: null, pending: 0 }).map((e) => e.field)).toEqual(['dispatch_id'])
  })
})

describe('list filters', () => {
  const rows = [
    { dc_no: 'DC-1', product_id: 'p1', vendor_id: 'v1', dc_date: '2026-11-01', vendor_label: 'Plating Co' },
    { dc_no: 'DC-2', product_id: 'p2', vendor_id: 'v2', dc_date: '2026-11-15', vendor_label: 'HT Works' },
  ]
  const opts = { searchKeys: ['dc_no', 'vendor_label'], dateKey: 'dc_date' }
  it('by product, vendor, date range (inclusive) and text', () => {
    expect(filterRows(rows, { productId: 'p2' }, opts).map((r) => r.dc_no)).toEqual(['DC-2'])
    expect(filterRows(rows, { vendorId: 'v1' }, opts).map((r) => r.dc_no)).toEqual(['DC-1'])
    expect(filterRows(rows, { from: '2026-11-01', to: '2026-11-14' }, opts).map((r) => r.dc_no)).toEqual(['DC-1'])
    expect(filterRows(rows, { search: 'ht wo' }, opts).map((r) => r.dc_no)).toEqual(['DC-2'])
  })
})
