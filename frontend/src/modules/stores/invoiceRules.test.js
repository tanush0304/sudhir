import { describe, it, expect } from 'vitest'
import {
  fiOkTotals,
  invoicedTotals,
  productAvailable,
  receiptCandidates,
  fifoSplit,
  inHouseRange,
  customerProducts,
  suggestTrace,
  checkInvoice,
  toInvoicePayload,
  invoiceRows,
  dispatchLines,
  filterInvoices,
  sourcesOnLines,
} from './invoiceRules'

// p1 = job-work product of c1, p2 = in-house product of c1, p3 = c2's product.
const products = [
  { id: 'p1', part_no: 'JW-1', customer_id: 'c1' },
  { id: 'p2', part_no: 'IH-2', customer_id: 'c1' },
  { id: 'p3', part_no: 'OT-3', customer_id: 'c2' },
  { id: 'p4', part_no: 'OLD-4', customer_id: 'c1', is_active: false },
]
const dispatchesById = new Map([
  ['d1', { id: 'd1', dc_no: 'DC-1', product_id: 'p1' }],
  ['d2', { id: 'd2', dc_no: 'DC-2', product_id: 'p1' }],
])
const receipts = [
  { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-01' },
  { id: 'r2', dispatch_id: 'd2', receipt_date: '2026-11-05' },
]
// r2 passed FI first (11-06), r1 later (11-10): r2 is the oldest FI-passed.
const inspections = [
  { id: 'f1', product_id: 'p1', receipt_id: 'r1', inspection_date: '2026-11-10', ok_qty: 50 },
  { id: 'f2', product_id: 'p1', receipt_id: 'r2', inspection_date: '2026-11-06', ok_qty: 100 },
  { id: 'f3', product_id: 'p2', receipt_id: null, inspection_date: '2026-11-03', ok_qty: 40 },
  { id: 'f4', product_id: 'p2', receipt_id: null, inspection_date: '2026-11-01', ok_qty: 30 },
  { id: 'f5', product_id: 'p2', receipt_id: null, inspection_date: '2026-11-07', ok_qty: 50 },
]
const items = [
  { id: 'i1', invoice_id: 'h1', product_id: 'p1', qty: 20 },
  { id: 'i2', invoice_id: 'h1', product_id: 'p2', qty: 30 },
]
const sources = [{ id: 's1', invoice_item_id: 'i1', receipt_id: 'r2', qty: 20 }]
const fi = fiOkTotals(inspections)
const inv = invoicedTotals(items, sources)
const isJobWork = (id) => id === 'p1'
const ctx = { isJobWork, receipts, dispatchesById, fi, inv, inspections }

describe('available', () => {
  it('FI OK - invoiced per product and per receipt', () => {
    expect(fi.byProduct.get('p1')).toBe(150)
    expect(fi.byReceipt.get('r2')).toBe(100)
    expect(fi.firstFiByReceipt.get('r1')).toBe('2026-11-10')
    expect(inv.byReceipt.get('r2')).toBe(20)
    expect(productAvailable('p1', fi, inv)).toBe(130)
    expect(productAvailable('p2', fi, inv)).toBe(90)
  })
  it('other lines of the same product on the form count too', () => {
    expect(productAvailable('p1', fi, inv, [{ product_id: 'p1', qty: '100' }, { product_id: 'p2', qty: '5' }])).toBe(30)
    expect(productAvailable('p1', fi, inv, [{ product_id: 'p1', qty: '500' }])).toBe(0)
  })
  it('customer products: only that customer, active', () => {
    expect(customerProducts(products, 'c1').map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(customerProducts(products, '')).toEqual([])
  })
})

describe('job-work receipts (FIFO)', () => {
  it('oldest FI-passed receipt first, with what is left', () => {
    const c = receiptCandidates({ productId: 'p1', receipts, dispatchesById, fi, inv })
    expect(c.map((x) => [x.receipt.id, x.available])).toEqual([['r2', 80], ['r1', 50]])
  })
  it('splits a line across receipts', () => {
    const c = receiptCandidates({ productId: 'p1', receipts, dispatchesById, fi, inv })
    expect(fifoSplit(c, 100)).toEqual([{ receipt_id: 'r2', qty: 80 }, { receipt_id: 'r1', qty: 20 }])
    expect(fifoSplit(c, 30)).toEqual([{ receipt_id: 'r2', qty: 30 }])
    expect(fifoSplit(c, 999).reduce((s, x) => s + x.qty, 0)).toBe(130) // short: covers what there is
  })
  it('receipts taken by other lines of the form are used up', () => {
    const onForm = sourcesOnLines([{ sources: [{ receipt_id: 'r2', qty: '80' }] }])
    expect(receiptCandidates({ productId: 'p1', receipts, dispatchesById, fi, inv, onForm }).map((x) => x.receipt.id)).toEqual(['r1'])
  })
})

describe('in-house production range', () => {
  it('oldest un-invoiced FI dates', () => {
    // 30 already invoiced = all of 11-01; next 50 = 40 of 11-03 + 10 of 11-07
    expect(inHouseRange(inspections, 'p2', 30, 50)).toEqual({ prod_from: '2026-11-03', prod_to: '2026-11-07' })
    expect(inHouseRange(inspections, 'p2', 0, 10)).toEqual({ prod_from: '2026-11-01', prod_to: '2026-11-01' })
    expect(inHouseRange(inspections, 'p2', 120, 5)).toEqual({ prod_from: '', prod_to: '' })
  })
})

describe('suggestTrace', () => {
  it('job-work line gets FIFO sources; a second line continues after the first', () => {
    const lines = [
      { key: 'a', product_id: 'p1', qty: '90', sources: [] },
      { key: 'b', product_id: 'p1', qty: '10', sources: [] },
    ]
    const first = suggestTrace(lines, 0, ctx)
    expect(first.sources.map((s) => [s.receipt_id, s.qty])).toEqual([['r2', '80'], ['r1', '10']])
    lines[0] = { ...lines[0], ...first }
    expect(suggestTrace(lines, 1, ctx).sources.map((s) => [s.receipt_id, s.qty])).toEqual([['r1', '10']])
  })
  it('in-house line gets a production range', () => {
    expect(suggestTrace([{ product_id: 'p2', qty: '50', sources: [] }], 0, ctx)).toMatchObject({ sources: [], prod_from: '2026-11-03', prod_to: '2026-11-07' })
  })
  it('nothing until product and qty are set', () => {
    expect(suggestTrace([{ product_id: 'p1', qty: '', sources: [] }], 0, ctx)).toEqual({ sources: [], prod_from: '', prod_to: '' })
  })
})

describe('checkInvoice', () => {
  const base = { invoice_no: 'INV-9', invoice_date: '2026-12-01', customer_id: 'c1', remarks: '' }
  const check = (form, extra = {}) => checkInvoice({ ...base, ...form }, { ...ctx, existingNos: new Set(['inv-1']), products: customerProducts(products, 'c1'), today: '2026-12-03', ...extra }).map((e) => e.message)
  const jw = (qty, srcs) => ({ key: 'l', product_id: 'p1', qty: String(qty), sources: srcs.map(([receipt_id, q]) => ({ receipt_id, qty: String(q) })) })

  it('header fields', () => {
    expect(check({ invoice_no: ' ', lines: [jw(10, [['r2', 10]])] })).toContain('Invoice No is required.')
    expect(check({ invoice_no: 'inv-1', lines: [jw(10, [['r2', 10]])] })).toContain('Invoice No inv-1 already exists.')
    expect(check({ invoice_date: '2026-12-09', lines: [jw(10, [['r2', 10]])] })[0]).toMatch(/future/)
    expect(check({ customer_id: '', lines: [] })).toEqual(['Customer is required.', 'Add at least one line.'])
  })
  it('valid job-work and in-house lines pass', () => {
    expect(check({ lines: [jw(100, [['r2', 80], ['r1', 20]]), { key: 'm', product_id: 'p2', qty: '90', prod_from: '2026-11-01', prod_to: '2026-11-07', sources: [] }] })).toEqual([])
  })
  it('blocks qty above available (FI OK - invoiced)', () => {
    expect(check({ lines: [jw(131, [['r2', 80], ['r1', 51]])] })[0]).toBe('Line 1: qty (131) is more than available (130: FI OK - already invoiced).')
    // two lines of the same product share what is available
    expect(check({ lines: [{ key: 'm', product_id: 'p2', qty: '60', sources: [] }, { key: 'n', product_id: 'p2', qty: '31', sources: [] }] })[0]).toMatch(/Line 1: qty \(60\) is more than available \(59/)
  })
  it('job-work sources must add up and fit each receipt', () => {
    expect(check({ lines: [jw(50, [])] })[0]).toMatch(/pick the inward receipts/)
    expect(check({ lines: [jw(50, [['r2', 40]])] })[0]).toBe('Line 1: receipt qty (40) must add up to the line qty (50).')
    expect(check({ lines: [jw(60, [['r1', 60]])] })[0]).toBe('Line 1: qty from DC DC-1 (60) is more than its FI OK qty left (50).')
    expect(check({ lines: [jw(20, [['r2', 10], ['r2', 10]])] })[0]).toMatch(/same receipt is picked twice/)
  })
  it('other customer’s product, bad qty, bad range', () => {
    expect(check({ lines: [{ key: 'x', product_id: 'p3', qty: '1', sources: [] }] })[0]).toMatch(/not a product of this customer/)
    expect(check({ lines: [{ key: 'x', product_id: 'p2', qty: '1.5', sources: [] }] })[0]).toMatch(/whole number/)
    expect(check({ lines: [{ key: 'x', product_id: 'p2', qty: '5', prod_from: '2026-11-07', prod_to: '2026-11-01', sources: [] }] })[0]).toMatch(/from is after/)
  })
})

describe('payload, list, PO summary', () => {
  it('payload: sources only for job-work, range only for in-house; blank lines dropped', () => {
    const form = {
      invoice_no: ' INV-9 ', invoice_date: '2026-12-01', customer_id: 'c1', remarks: ' ',
      lines: [
        { product_id: 'p1', qty: '30', prod_from: '2026-01-01', prod_to: '', sources: [{ receipt_id: 'r2', qty: '30' }, { receipt_id: '', qty: '' }] },
        { product_id: 'p2', qty: '5', prod_from: '2026-11-01', prod_to: '2026-11-01', sources: [] },
        { product_id: '', qty: '', sources: [] },
      ],
    }
    expect(toInvoicePayload(form, isJobWork)).toEqual({
      p_header: { invoice_no: 'INV-9', invoice_date: '2026-12-01', customer_id: 'c1', remarks: null },
      p_lines: [
        { product_id: 'p1', qty: 30, prod_from: null, prod_to: null, sources: [{ receipt_id: 'r2', qty: 30 }] },
        { product_id: 'p2', qty: 5, prod_from: '2026-11-01', prod_to: '2026-11-01', sources: [] },
      ],
    })
  })
  const headers = [
    { id: 'h1', invoice_no: 'INV-1', invoice_date: '2026-11-20', customer_id: 'c1', remarks: 'urgent' },
    { id: 'h2', invoice_no: 'INV-2', invoice_date: '2026-12-02', customer_id: 'c2' },
  ]
  it('list rows: lines and total qty; filters', () => {
    const rows = invoiceRows(headers, items, (id) => `Cust ${id}`)
    expect(rows[0]).toMatchObject({ lines: 2, total_qty: 50, customer_label: 'Cust c1' })
    expect(rows[1]).toMatchObject({ lines: 0, total_qty: 0 })
    expect(filterInvoices(rows, { customerId: 'c2' }).map((r) => r.id)).toEqual(['h2'])
    expect(filterInvoices(rows, { from: '2026-12-01' }).map((r) => r.id)).toEqual(['h2'])
    expect(filterInvoices(rows, { search: 'URGENT' }).map((r) => r.id)).toEqual(['h1'])
  })
  it('dispatch lines for PO Summary: customer + product + invoice date', () => {
    expect(dispatchLines(headers, [...items, { id: 'x', invoice_id: 'gone', product_id: 'p1', qty: 9 }])).toEqual([
      { customer_id: 'c1', product_id: 'p1', date: '2026-11-20', qty: 20 },
      { customer_id: 'c1', product_id: 'p2', date: '2026-11-20', qty: 30 },
    ])
  })
})
