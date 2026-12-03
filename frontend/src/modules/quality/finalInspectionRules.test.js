import { describe, expect, it } from 'vitest'
import {
  lastStepByProduct,
  inspectedTotals,
  receiptSources,
  inHouseAvailable,
  autoRejected,
  autoOk,
  checkInspection,
  toInspectionPayload,
  fiPpm,
  inspectionSummary,
} from './finalInspectionRules'

const steps = [
  { product_id: 'p1', step_no: 1 },
  { product_id: 'p1', step_no: 2 },
]
const dispatchesById = new Map([
  ['d1', { id: 'd1', product_id: 'p1', step_no: 1, dc_no: 'DC-1' }],
  ['d2', { id: 'd2', product_id: 'p1', step_no: 2, dc_no: 'DC-2' }],
])
const receipts = [
  { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-12-01', received_qty: 100 }, // step 1: not inspectable
  { id: 'r2', dispatch_id: 'd2', receipt_date: '2026-12-02', received_qty: 80, vendor_reject_qty: 5 },
  { id: 'r3', dispatch_id: 'd2', receipt_date: '2026-12-03', received_qty: 50 },
]
const form = (over = {}) => ({ product_id: 'p1', inspection_date: '2026-12-03', receipt_id: 'r2', inspected_qty: '50', ok_qty: '48', rejected_qty: '2', remarks: '', splits: [{ reason_id: 'x', qty: '2' }], ...over })
const ctx = { isJobWork: true, receipt: receipts[1], available: 60 }

describe('sources and availability', () => {
  it('last step per product; none = in-house', () => {
    const last = lastStepByProduct(steps)
    expect(last.get('p1')).toBe(2)
    expect(last.get('p9')).toBeUndefined()
  })
  it('inspected totals split by receipt / in-house, with exclusion', () => {
    const t = inspectedTotals([
      { id: 'a', receipt_id: 'r2', product_id: 'p1', inspected_qty: 20 },
      { id: 'b', receipt_id: 'r2', product_id: 'p1', inspected_qty: 10 },
      { id: 'c', receipt_id: null, product_id: 'p5', inspected_qty: 7 },
    ], 'b')
    expect(t.byReceipt.get('r2')).toBe(20)
    expect(t.inHouseByProduct.get('p5')).toBe(7)
  })
  it('receipts of the last step only, with uninspected qty, newest first', () => {
    const src = receiptSources({ productId: 'p1', lastStep: 2, receipts, dispatchesById, inspectedByReceipt: new Map([['r3', 50], ['r2', 20]]) })
    expect(src.map((s) => [s.receipt.id, s.available])).toEqual([['r2', 60]]) // good received 80 (rejects excluded) - 20
  })
  it('newest first when several are open', () => {
    const src = receiptSources({ productId: 'p1', lastStep: 2, receipts, dispatchesById, inspectedByReceipt: new Map() })
    expect(src.map((s) => s.receipt.id)).toEqual(['r3', 'r2'])
  })
  it('in-house available = net production - inspected, never below 0', () => {
    expect(inHouseAvailable('p5', new Map([['p5', 500]]), new Map([['p5', 120]]))).toBe(380)
    expect(inHouseAvailable('p5', new Map([['p5', 100]]), new Map([['p5', 120]]))).toBe(0)
    expect(inHouseAvailable('p6', new Map(), new Map())).toBe(0)
  })
})

describe('ok / rejected auto-fill', () => {
  it('rejected = inspected - ok; ok = inspected - rejected', () => {
    expect(autoRejected('50', '48')).toBe('2')
    expect(autoOk('50', '5')).toBe('45')
    expect(autoRejected('50', '60')).toBe('')
    expect(autoRejected('', '5')).toBe('')
  })
})

describe('checkInspection', () => {
  const fields = (f, c = ctx) => checkInspection(f, c).map((e) => e.message)
  it('a valid job-work inspection has no errors', () => {
    expect(checkInspection(form(), ctx)).toEqual([])
  })
  it('job-work product needs a receipt', () => {
    expect(fields(form({ receipt_id: '' }), { isJobWork: true, receipt: null, available: null })).toContain('Pick the inward receipt being inspected.')
  })
  it('inspected more than available is blocked', () => {
    expect(fields(form({ inspected_qty: '61', ok_qty: '59' }))).toContain('Inspected (61) is more than available (60).')
  })
  it('ok + rejected must equal inspected', () => {
    expect(fields(form({ ok_qty: '40' }))).toContain('OK + Rejected (42) must equal Inspected (50).')
  })
  it('reason split must add up to rejected', () => {
    expect(fields(form({ splits: [{ reason_id: 'x', qty: '1' }] }))).toContain('Reason-wise split (1) must add up to Rejected (2).')
    expect(fields(form({ rejected_qty: '0', ok_qty: '50', splits: [] }))).toEqual([])
  })
  it('split rows need a reason and qty > 0; no duplicate reasons', () => {
    expect(fields(form({ splits: [{ reason_id: '', qty: '2' }] }))).toContain('Rejection row 1: pick a reason.')
    expect(fields(form({ rejected_qty: '2', splits: [{ reason_id: 'x', qty: '1' }, { reason_id: 'x', qty: '1' }] }))).toContain('The same reason is listed twice -- combine the rows.')
  })
  it('date before the receipt date is blocked', () => {
    expect(fields(form({ inspection_date: '2026-12-01' }))).toContain("Inspection Date can't be before the receipt date (2026-12-02).")
  })
  it('in-house: no receipt needed, limited by available', () => {
    const c = { isJobWork: false, receipt: null, available: 30 }
    expect(fields(form({ receipt_id: '', inspected_qty: '30', ok_qty: '28' }), c)).toEqual([])
    expect(fields(form({ receipt_id: '', inspected_qty: '31', ok_qty: '29' }), c)).toContain('Inspected (31) is more than available (30).')
  })
  it('whole numbers and inspected > 0', () => {
    expect(fields(form({ inspected_qty: '1.5' }))).toContain('Inspected qty must be a whole number, 0 or more.')
    expect(fields(form({ inspected_qty: '0', ok_qty: '0', rejected_qty: '0', splits: [] }))).toContain('Inspected qty must be more than 0.')
  })
})

describe('payload and summary', () => {
  it('payload: numbers typed, empty split rows dropped, blank remarks -> null', () => {
    expect(toInspectionPayload(form({ splits: [{ reason_id: 'x', qty: '2' }, { reason_id: '', qty: '' }] }))).toEqual({
      p_log: { inspection_date: '2026-12-03', product_id: 'p1', receipt_id: 'r2', inspected_qty: 50, ok_qty: 48, rejected_qty: 2, remarks: null },
      p_rejections: [{ reason_id: 'x', qty: 2 }],
    })
    expect(toInspectionPayload(form({ receipt_id: '' })).p_log.receipt_id).toBeNull()
  })
  it('FI PPM', () => {
    expect(fiPpm(2, 1000)).toBe(2000)
    expect(fiPpm(0, 0)).toBeNull()
  })
  it('summary totals + top reasons only for the given rows', () => {
    const rows = [
      { id: 'a', inspected_qty: 100, ok_qty: 95, rejected_qty: 5 },
      { id: 'b', inspected_qty: 100, ok_qty: 99, rejected_qty: 1 },
    ]
    const rej = [
      { inspection_id: 'a', reason_id: 'burr', qty: 3 },
      { inspection_id: 'a', reason_id: 'dent', qty: 2 },
      { inspection_id: 'b', reason_id: 'dent', qty: 1 },
      { inspection_id: 'zzz', reason_id: 'rust', qty: 50 },
    ]
    const s = inspectionSummary(rows, rej, (id) => id.toUpperCase())
    expect(s).toMatchObject({ inspected: 200, ok: 194, rejected: 6, ppm: 30000 })
    expect(s.topReasons).toEqual([{ reason_id: 'burr', name: 'BURR', qty: 3 }, { reason_id: 'dent', name: 'DENT', qty: 3 }])
  })
})
