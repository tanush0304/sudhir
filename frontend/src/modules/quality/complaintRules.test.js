import { describe, it, expect } from 'vitest'
import {
  attachmentPath,
  attachmentName,
  attachmentType,
  blankComplaint,
  findInvoice,
  invoiceLines,
  checkComplaint,
  toComplaintPayload,
  traceLine,
  spanOf,
  logsInRanges,
  complaintRows,
  filterComplaints,
  customerPpm,
} from './complaintRules'

const headers = [
  { id: 'h1', invoice_no: 'INV-1', invoice_date: '2026-11-20', customer_id: 'c1' },
  { id: 'h2', invoice_no: 'INV-2', invoice_date: '2026-11-25', customer_id: 'c2' },
]
const items = [
  { id: 'i1', invoice_id: 'h1', product_id: 'p1', qty: 100, prod_from: null, prod_to: null },
  { id: 'i2', invoice_id: 'h1', product_id: 'p2', qty: 50, prod_from: '2026-11-01', prod_to: '2026-11-05' },
  { id: 'i3', invoice_id: 'h2', product_id: 'p3', qty: 200 },
]
const complaints = [
  { id: 'k1', invoice_item_id: 'i1', complaint_date: '2026-11-22', rejected_qty: 30, status: 'OPEN', reason: 'Burr' },
  { id: 'k2', invoice_item_id: 'i3', complaint_date: '2026-11-28', rejected_qty: 10, status: 'CLOSED', reason: 'Dent' },
]
const headersById = new Map(headers.map((h) => [h.id, h]))
const itemsById = new Map(items.map((i) => [i.id, i]))

describe('findInvoice / invoiceLines', () => {
  it('finds by trimmed, case-insensitive number', () => {
    expect(findInvoice(headers, '  inv-1 ')?.id).toBe('h1')
    expect(findInvoice(headers, 'INV-9')).toBeNull()
    expect(findInvoice(headers, '')).toBeNull()
  })
  it('lines carry qty already in complaints and left (edited complaint not counted)', () => {
    const lines = invoiceLines(items, 'h1', complaints)
    expect(lines.map((l) => [l.id, l.complained, l.left])).toEqual([['i1', 30, 70], ['i2', 0, 50]])
    expect(invoiceLines(items, 'h1', complaints, 'k1')[0].left).toBe(100)
  })
})

describe('checkComplaint', () => {
  const lines = invoiceLines(items, 'h1', complaints)
  const ctx = { invoice: headers[0], lines, today: '2026-12-04' }
  const ok = { ...blankComplaint('2026-12-01'), invoice_no: 'INV-1', invoice_item_id: 'i1', rejected_qty: '20' }
  const fields = (f, c = ctx) => checkComplaint(f, c).map((e) => e.field)

  it('valid form passes', () => expect(checkComplaint(ok, ctx)).toEqual([]))
  it('invoice no required / must exist', () => {
    expect(fields({ ...ok, invoice_no: '' }, { ...ctx, invoice: null })).toContain('invoice_no')
    expect(checkComplaint({ ...ok, invoice_no: 'X' }, { ...ctx, invoice: null })[0].message).toMatch(/not found/)
  })
  it('line must be picked', () => expect(fields({ ...ok, invoice_item_id: '' })).toEqual(['invoice_item_id']))
  it('date >= invoice date and not in the future', () => {
    expect(fields({ ...ok, complaint_date: '2026-11-19' })).toEqual(['complaint_date'])
    expect(fields({ ...ok, complaint_date: '2026-11-20' })).toEqual([])
    expect(fields({ ...ok, complaint_date: '2026-12-05' })).toEqual(['complaint_date'])
  })
  it('qty > 0, whole, and within what is left on the line', () => {
    expect(fields({ ...ok, rejected_qty: '0' })).toEqual(['rejected_qty'])
    expect(fields({ ...ok, rejected_qty: '1.5' })).toEqual(['rejected_qty'])
    expect(fields({ ...ok, rejected_qty: '70' })).toEqual([])
    expect(checkComplaint({ ...ok, rejected_qty: '71' }, ctx)[0].message).toMatch(/70 of 100; 30 already/)
  })
  it('status OPEN / CLOSED only', () => expect(fields({ ...ok, status: 'X' })).toEqual(['status']))
  it('attachment type and size', () => {
    expect(fields({ ...ok, file: { name: 'a.pdf', type: 'application/pdf', size: 100 } })).toEqual([])
    expect(fields({ ...ok, file: { name: 'mail.msg', type: '', size: 100 } })).toEqual([])
    expect(fields({ ...ok, file: { name: 'x.exe', type: 'application/x-msdownload', size: 100 } })).toEqual(['attachment'])
    expect(fields({ ...ok, file: { name: 'a.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 } })).toEqual(['attachment'])
  })
})

describe('payload and attachment helpers', () => {
  it('payload trims text and numbers qty', () => {
    expect(toComplaintPayload({ invoice_item_id: 'i1', complaint_date: '2026-12-01', rejected_qty: '5', reason: ' Burr ', status: 'OPEN', remarks: '' })).toEqual({
      invoice_item_id: 'i1', complaint_date: '2026-12-01', rejected_qty: 5, reason: 'Burr', status: 'OPEN', remarks: null,
    })
  })
  it('safe storage path and display name', () => {
    const p = attachmentPath('k1', 'Customer mail (1).pdf', 123)
    expect(p).toBe('k1/123-Customer_mail_1_.pdf')
    expect(attachmentName(p)).toBe('Customer_mail_1_.pdf')
    expect(attachmentName('')).toBe('')
  })
  it('content type falls back to the extension', () => {
    expect(attachmentType({ name: 'x.EML', type: '' })).toBe('message/rfc822')
    expect(attachmentType({ name: 'x.pdf', type: 'application/pdf' })).toBe('application/pdf')
  })
})

describe('traceLine', () => {
  const ctx = {
    isJobWork: (pid) => pid === 'p1',
    sources: [
      { id: 's1', invoice_item_id: 'i1', receipt_id: 'r2', qty: 60 },
      { id: 's2', invoice_item_id: 'i1', receipt_id: 'r1', qty: 40 },
    ],
    receipts: [
      { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-10', vendor_dc_no: 'V-1' },
      { id: 'r2', dispatch_id: 'd2', receipt_date: '2026-11-12' },
    ],
    dispatchesById: new Map([
      ['d1', { id: 'd1', dc_no: 'DC-1', dc_date: '2026-11-03', vendor_id: 'v1', step_no: 2, prod_from: '2026-11-01', prod_to: '2026-11-03' }],
      ['d2', { id: 'd2', dc_no: 'DC-2', dc_date: '2026-11-06', vendor_id: 'v1', step_no: 2, prod_from: null, prod_to: '2026-11-06' }],
    ]),
    vendorsById: new Map([['v1', { id: 'v1', name: 'Platers' }]]),
  }
  it('job-work: receipts → DCs, oldest receipt first; open ranges are not traced', () => {
    const t = traceLine(items[0], ctx)
    expect(t.kind).toBe('JOBWORK')
    expect(t.receipts.map((r) => [r.dc_no, r.vendor, r.qty])).toEqual([['DC-1', 'Platers', 40], ['DC-2', 'Platers', 60]])
    expect(t.ranges).toEqual([{ from: '2026-11-01', to: '2026-11-03' }])
  })
  it('in-house: the line’s own range', () => {
    const t = traceLine(items[1], ctx)
    expect(t.kind).toBe('INHOUSE')
    expect(t.ranges).toEqual([{ from: '2026-11-01', to: '2026-11-05' }])
    expect(traceLine({ ...items[1], prod_from: null }, ctx).ranges).toEqual([])
  })
  it('span and logs inside the ranges only, for the product', () => {
    const ranges = [{ from: '2026-11-01', to: '2026-11-02' }, { from: '2026-11-05', to: '2026-11-06' }]
    expect(spanOf(ranges)).toEqual({ from: '2026-11-01', to: '2026-11-06' })
    expect(spanOf([])).toBeNull()
    const logs = [
      { id: 'a', product_id: 'p1', entry_date: '2026-11-05' },
      { id: 'b', product_id: 'p1', entry_date: '2026-11-03' },
      { id: 'c', product_id: 'p1', entry_date: '2026-11-01' },
      { id: 'd', product_id: 'p9', entry_date: '2026-11-01' },
    ]
    expect(logsInRanges(logs, 'p1', ranges).map((l) => l.id)).toEqual(['c', 'a'])
  })
})

describe('list, filters and customer PPM', () => {
  const rows = complaintRows(complaints, { itemsById, headersById, customerLabel: (id) => `C-${id}`, productLabel: (id) => `P-${id}` })
  it('joins invoice, customer and product', () => {
    expect(rows[0]).toMatchObject({ invoice_no: 'INV-1', customer_id: 'c1', customer_label: 'C-c1', product_id: 'p1', product_label: 'P-p1' })
  })
  it('filters by customer, product, status, dates and search', () => {
    const ids = (f) => filterComplaints(rows, f).map((r) => r.id)
    expect(ids({ customerId: 'c2' })).toEqual(['k2'])
    expect(ids({ productId: 'p1' })).toEqual(['k1'])
    expect(ids({ status: 'CLOSED' })).toEqual(['k2'])
    expect(ids({ from: '2026-11-23' })).toEqual(['k2'])
    expect(ids({ to: '2026-11-22' })).toEqual(['k1'])
    expect(ids({ search: 'burr' })).toEqual(['k1'])
  })
  it('PPM = complaint qty / invoiced qty × 1e6 over customer + product + dates', () => {
    expect(customerPpm(rows, items, headersById, {})).toEqual({ complained: 40, invoiced: 350, ppm: 114286 })
    expect(customerPpm(rows, items, headersById, { customerId: 'c1' })).toEqual({ complained: 30, invoiced: 150, ppm: 200000 })
    expect(customerPpm(rows, items, headersById, { customerId: 'c1', productId: 'p2' })).toEqual({ complained: 0, invoiced: 50, ppm: 0 })
    expect(customerPpm(rows, items, headersById, { from: '2026-12-01' })).toEqual({ complained: 0, invoiced: 0, ppm: null })
  })
})
