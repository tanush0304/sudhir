// Pure rules for Quality → Final Inspection (sql/001_init.sql):
//   "final inspection logs"       inspection_date, product_id, receipt_id
//                                 (null for in-house), inspected / ok / rejected
//   "final inspection rejections" reason-wise split of rejected_qty
//
// Where inspected pieces come from:
//   * job-work product: an inward receipt ("job order receipt") of the
//     product's LAST job-work step; available = received_qty (good back,
//     see jobWorkRules.goodReturned) - already inspected from that receipt.
//   * in-house product (no job-work steps): available = Σ produced - Σ
//     machine rejected ("production logs") - already inspected in-house.
// sql/008_final_inspection.sql enforces the same limits in the database.

import { goodReturned } from '../jobWork/jobWorkRules'

const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}
const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const isWhole = (v) => !blank(v) && Number.isInteger(Number(v)) && Number(v) >= 0

/** Last job-work step_no per product: Map<productId, stepNo>. No entry = in-house. */
export function lastStepByProduct(steps) {
  const last = new Map()
  for (const s of steps) last.set(s.product_id, Math.max(last.get(s.product_id) ?? 0, n(s.step_no)))
  return last
}

/** Inspected qty per receipt id (job-work) and per product (in-house rows),
 * optionally leaving one inspection out. */
export function inspectedTotals(inspections, excludeId = null) {
  const byReceipt = new Map()
  const inHouseByProduct = new Map()
  for (const i of inspections) {
    if (excludeId && i.id === excludeId) continue
    if (i.receipt_id) byReceipt.set(i.receipt_id, (byReceipt.get(i.receipt_id) ?? 0) + n(i.inspected_qty))
    else inHouseByProduct.set(i.product_id, (inHouseByProduct.get(i.product_id) ?? 0) + n(i.inspected_qty))
  }
  return { byReceipt, inHouseByProduct }
}

/** Receipts of the product's last step that still have uninspected qty,
 * newest first: [{ receipt, dispatch, available }]. */
export function receiptSources({ productId, lastStep, receipts, dispatchesById, inspectedByReceipt }) {
  if (!productId || !lastStep) return []
  return receipts
    .map((receipt) => ({ receipt, dispatch: dispatchesById.get(receipt.dispatch_id) }))
    .filter(({ dispatch }) => dispatch && dispatch.product_id === productId && n(dispatch.step_no) === lastStep)
    .map((s) => ({ ...s, available: Math.max(0, goodReturned(s.receipt) - (inspectedByReceipt.get(s.receipt.id) ?? 0)) }))
    .filter((s) => s.available > 0)
    .sort((a, b) => String(b.receipt.receipt_date).localeCompare(String(a.receipt.receipt_date)))
}

/** In-house available: net production (produced - machine rejected) - already inspected (never < 0). */
export function inHouseAvailable(productId, netProduction, inHouseInspected) {
  return Math.max(0, (netProduction.get(productId) ?? 0) - (inHouseInspected.get(productId) ?? 0))
}

/** Rejected = inspected - ok, as a string for the input ('' when it can't be worked out). */
export function autoRejected(inspected, ok) {
  if (!isWhole(inspected) || !isWhole(ok)) return ''
  const r = Number(inspected) - Number(ok)
  return r >= 0 ? String(r) : ''
}

/** Ok = inspected - rejected (same idea, when rejected is the one typed). */
export function autoOk(inspected, rejected) {
  return autoRejected(inspected, rejected)
}

/** Split rows that have anything typed in. */
export const filledSplits = (splits) => splits.filter((s) => !blank(s.reason_id) || !blank(s.qty))

/**
 * Blocking checks before save. Returns [{ field, message }].
 * ctx: { isJobWork, receipt (picked receipt row or null), available (number|null) }
 */
export function checkInspection(form, { isJobWork, receipt, available }) {
  const errors = []
  const err = (field, message) => errors.push({ field, message })
  if (blank(form.product_id)) {
    err('product_id', 'Pick a product.')
    return errors
  }
  if (blank(form.inspection_date)) err('inspection_date', 'Inspection Date is required.')
  if (isJobWork && !receipt) err('receipt_id', 'Pick the inward receipt being inspected.')
  if (receipt && !blank(form.inspection_date) && form.inspection_date < receipt.receipt_date) {
    err('inspection_date', `Inspection Date can't be before the receipt date (${receipt.receipt_date}).`)
  }

  const fields = [['inspected_qty', 'Inspected'], ['ok_qty', 'OK'], ['rejected_qty', 'Rejected']]
  const bad = fields.filter(([k]) => !isWhole(form[k] === '' && k === 'rejected_qty' ? '0' : form[k]))
  for (const [k, label] of bad) err(k, `${label} qty must be a whole number, 0 or more.`)
  if (bad.length) return errors

  const inspected = n(form.inspected_qty)
  const ok = n(form.ok_qty)
  const rejected = n(form.rejected_qty)
  if (inspected === 0) err('inspected_qty', 'Inspected qty must be more than 0.')
  else if (available !== null && available !== undefined && inspected > available) err('inspected_qty', `Inspected (${inspected}) is more than available (${available}).`)
  if (ok + rejected !== inspected) err('ok_qty', `OK + Rejected (${ok + rejected}) must equal Inspected (${inspected}).`)

  const splits = filledSplits(form.splits ?? [])
  splits.forEach((s, i) => {
    if (blank(s.reason_id)) err('splits', `Rejection row ${i + 1}: pick a reason.`)
    if (!isWhole(s.qty) || Number(s.qty) === 0) err('splits', `Rejection row ${i + 1}: qty must be a whole number above 0.`)
  })
  const reasons = splits.map((s) => s.reason_id).filter(Boolean)
  if (new Set(reasons).size !== reasons.length) err('splits', 'The same reason is listed twice -- combine the rows.')
  const splitTotal = splits.reduce((sum, s) => sum + n(s.qty), 0)
  if (splitTotal !== rejected) err('splits', `Reason-wise split (${splitTotal}) must add up to Rejected (${rejected}).`)
  return errors
}

/** RPC arguments for create_final_inspection (sql/008). */
export function toInspectionPayload(form) {
  return {
    p_log: {
      inspection_date: form.inspection_date,
      product_id: form.product_id,
      receipt_id: form.receipt_id || null,
      inspected_qty: n(form.inspected_qty),
      ok_qty: n(form.ok_qty),
      rejected_qty: n(form.rejected_qty),
      remarks: (form.remarks ?? '').trim() || null,
    },
    p_rejections: filledSplits(form.splits ?? []).map((s) => ({ reason_id: s.reason_id, qty: n(s.qty) })),
  }
}

/** FI PPM = rejected / inspected × 1,000,000 (null when nothing inspected). */
export function fiPpm(rejected, inspected) {
  return n(inspected) > 0 ? Math.round((n(rejected) / n(inspected)) * 1_000_000) : null
}

/** Totals + top rejection reasons for a set of inspections.
 * rejections: "final inspection rejections" rows; only those of `rows` count. */
export function inspectionSummary(rows, rejections, reasonName = (id) => id, top = 5) {
  const inspected = rows.reduce((s, r) => s + n(r.inspected_qty), 0)
  const ok = rows.reduce((s, r) => s + n(r.ok_qty), 0)
  const rejected = rows.reduce((s, r) => s + n(r.rejected_qty), 0)
  const ids = new Set(rows.map((r) => r.id))
  const byReason = new Map()
  for (const x of rejections) {
    if (!ids.has(x.inspection_id)) continue
    byReason.set(x.reason_id, (byReason.get(x.reason_id) ?? 0) + n(x.qty))
  }
  const topReasons = [...byReason.entries()]
    .map(([reason_id, qty]) => ({ reason_id, name: reasonName(reason_id), qty }))
    .sort((a, b) => b.qty - a.qty || String(a.name).localeCompare(String(b.name)))
    .slice(0, top)
  return { inspected, ok, rejected, ppm: fiPpm(rejected, inspected), topReasons }
}
