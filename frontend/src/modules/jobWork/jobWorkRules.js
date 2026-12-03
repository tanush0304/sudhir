// Pure stock / pending rules for Job Work DCs (sql/001_init.sql):
//   "job order dispatch"  outward DC: product, step_no, vendor, qty, prod range
//   "job order receipt"   inward DC: many per dispatch (partial returns)
//   "product job work steps"  no rows = fully in-house product
//
// Receipt quantities are disjoint: received_qty = good pieces back from the
// vendor, vendor_reject_qty = pieces the vendor rejected. So a DC's pending
// qty = sent - received - vendor rejects, and what moves on to the next step
// is received_qty only (goodReturned below -- the one place to change if
// received_qty is ever meant to include the rejects).

const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/** Good pieces a receipt brings back (available for the next step / dispatch). */
export const goodReturned = (receipt) => n(receipt.received_qty)

/** Sum of receipts per dispatch id: Map<dispatchId, { received, rejected }>. */
export function receiptTotals(receipts, excludeReceiptId = null) {
  const totals = new Map()
  for (const r of receipts) {
    if (excludeReceiptId && r.id === excludeReceiptId) continue
    const t = totals.get(r.dispatch_id) ?? { received: 0, rejected: 0 }
    t.received += goodReturned(r)
    t.rejected += n(r.vendor_reject_qty)
    totals.set(r.dispatch_id, t)
  }
  return totals
}

/** Qty still at the vendor for a DC: sent - received - vendor rejects (never < 0). */
export function pendingQty(dispatch, totals) {
  const t = totals.get(dispatch.id) ?? { received: 0, rejected: 0 }
  return Math.max(0, n(dispatch.qty) - t.received - t.rejected)
}

/** Net good production per product from "production logs": produced - rejected. */
export function productionTotals(logs) {
  const totals = new Map()
  for (const l of logs) totals.set(l.product_id, (totals.get(l.product_id) ?? 0) + n(l.produced_qty) - n(l.rejected_qty))
  return totals
}

/** First production date per product (YYYY-MM-DD). */
export function firstProductionDates(logs) {
  const first = new Map()
  for (const l of logs) {
    const d = first.get(l.product_id)
    if (!d || l.entry_date < d) first.set(l.product_id, l.entry_date)
  }
  return first
}

const sameStep = (d, productId, stepNo) => d.product_id === productId && n(d.step_no) === n(stepNo)

/**
 * Qty available to send for a product + step.
 *   step 1:   net production (produced - rejected) - already sent on step 1
 *   step N>1: good received back from step N-1 - already sent on step N
 * excludeDispatchId: the DC being edited (its own qty doesn't count as sent).
 */
export function availableToSend({ productId, stepNo, prodTotals, dispatches, receipts, excludeDispatchId = null }) {
  const step = n(stepNo)
  const sent = dispatches
    .filter((d) => d.id !== excludeDispatchId && sameStep(d, productId, step))
    .reduce((s, d) => s + n(d.qty), 0)
  let inflow
  if (step <= 1) {
    inflow = prodTotals.get(productId) ?? 0
  } else {
    const prevIds = new Set(dispatches.filter((d) => sameStep(d, productId, step - 1)).map((d) => d.id))
    inflow = receipts.filter((r) => prevIds.has(r.dispatch_id)).reduce((s, r) => s + goodReturned(r), 0)
  }
  return inflow - sent
}

/** Products whose step-1 available qty has reached their lot size (job-work send alert). */
export function lotAlerts({ products, stepsByProduct, prodTotals, dispatches, receipts }) {
  return products
    .filter((p) => p.is_active !== false && n(p.lot_size) > 0 && (stepsByProduct.get(p.id)?.length ?? 0) > 0)
    .map((p) => ({ product: p, available: availableToSend({ productId: p.id, stepNo: 1, prodTotals, dispatches, receipts }) }))
    .filter((a) => a.available >= n(a.product.lot_size))
}

/** YYYY-MM-DD + days (calendar dates, no time-zone drift). */
export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

/** Whole days from `fromIso` to `toIso`. */
export function daysBetween(fromIso, toIso) {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)
  return Math.round(ms / 86400000)
}

/**
 * Suggested production range for a new DC:
 *   prod_from = day after the previous DC's prod_to (same product + step),
 *               else the product's first production date
 *   prod_to   = dc_date
 * "Previous" = the latest prod_to among the other DCs of that product + step.
 */
export function suggestProdRange({ productId, stepNo, dcDate, dispatches, firstProdDates, excludeDispatchId = null }) {
  const lastTo = dispatches
    .filter((d) => d.id !== excludeDispatchId && sameStep(d, productId, stepNo) && d.prod_to)
    .reduce((max, d) => (!max || d.prod_to > max ? d.prod_to : max), null)
  const prodFrom = lastTo ? addDays(lastTo, 1) : (firstProdDates.get(productId) ?? '')
  return { prod_from: prodFrom, prod_to: dcDate ?? '' }
}

/** Next DC number: the latest number with its trailing digits + 1, same width
 * ("DC-0041" -> "DC-0042"); "" when there is nothing to go on. */
export function nextDcNo(existing) {
  const nums = existing
    .map((no) => /^(.*?)(\d+)$/.exec(String(no ?? '').trim()))
    .filter(Boolean)
    .map(([, prefix, digits]) => ({ prefix, digits, value: Number(digits) }))
  if (nums.length === 0) return ''
  const top = nums.reduce((a, b) => (b.value > a.value ? b : a))
  return `${top.prefix}${String(top.value + 1).padStart(top.digits.length, '0')}`
}

const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const isWhole = (v, min) => !blank(v) && Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= 2147483647

/**
 * Outward DC checks. Returns { errors: [{ field, message }], warnings: [message] }.
 * ctx: { steps (this product's steps), available, minQty (already returned, when editing), dcNos (other DCs' numbers) }
 */
export function checkDispatch(form, { steps = [], available = null, minQty = 0, dcNos = [] } = {}) {
  const errors = []
  const err = (field, message) => errors.push({ field, message })
  const dcNo = String(form.dc_no ?? '').trim()
  if (!dcNo) err('dc_no', 'DC No is required.')
  else if (dcNos.some((x) => String(x).trim().toLowerCase() === dcNo.toLowerCase())) err('dc_no', `DC No ${dcNo} already exists.`)
  if (blank(form.dc_date)) err('dc_date', 'DC Date is required.')
  if (blank(form.product_id)) err('product_id', 'Product is required.')
  else if (steps.length === 0) err('product_id', 'This product has no job-work steps.')
  if (blank(form.step_no)) err('step_no', 'Step is required.')
  else if (steps.length && !steps.some((s) => n(s.step_no) === n(form.step_no))) err('step_no', 'Pick one of this product’s steps.')
  if (blank(form.vendor_id)) err('vendor_id', 'Vendor is required.')
  if (!isWhole(form.qty, 1)) err('qty', 'Qty must be a whole number greater than 0.')
  else if (n(form.qty) < minQty) err('qty', `Qty can't be less than ${minQty} -- that much has already come back on this DC.`)
  if (!blank(form.prod_from) && !blank(form.prod_to) && form.prod_to < form.prod_from) err('prod_to', 'Prod To must be on or after Prod From.')
  const warnings = []
  if (available !== null && isWhole(form.qty, 1) && n(form.qty) > available) {
    warnings.push(`Qty ${n(form.qty)} is more than available to send (${available}).`)
  }
  return { errors, warnings }
}

/**
 * Inward DC checks (blocking). dispatch: the outward DC; pending: its pending
 * qty NOT counting this receipt (when editing). Returns [{ field, message }].
 */
export function checkReceipt(form, { dispatch, pending }) {
  const errors = []
  const err = (field, message) => errors.push({ field, message })
  if (!dispatch) {
    err('dispatch_id', 'Pick an outward DC.')
    return errors
  }
  if (blank(form.receipt_date)) err('receipt_date', 'Receipt Date is required.')
  else if (form.receipt_date < dispatch.dc_date) err('receipt_date', `Receipt Date can't be before the DC date (${dispatch.dc_date}).`)
  const recOk = isWhole(form.received_qty === '' ? '0' : form.received_qty, 0)
  const rejOk = isWhole(form.vendor_reject_qty === '' ? '0' : form.vendor_reject_qty, 0)
  if (!recOk) err('received_qty', 'Received Qty must be a whole number, 0 or more.')
  if (!rejOk) err('vendor_reject_qty', 'Vendor Rejects must be a whole number, 0 or more.')
  if (recOk && rejOk) {
    const total = n(form.received_qty) + n(form.vendor_reject_qty)
    if (total === 0) err('received_qty', 'Enter the received qty and/or vendor rejects.')
    else if (total > pending) err('received_qty', `Received + rejects (${total}) is more than pending at the vendor (${pending}).`)
  }
  return errors
}

/** Client-side list filter: text search over `searchKeys`, product, vendor, date range on `dateKey`. */
export function filterRows(rows, { search = '', productId = '', vendorId = '', from = '', to = '' }, { searchKeys, dateKey }) {
  const q = search.trim().toLowerCase()
  return rows.filter((r) => {
    if (productId && r.product_id !== productId) return false
    if (vendorId && r.vendor_id !== vendorId) return false
    if (from && r[dateKey] < from) return false
    if (to && r[dateKey] > to) return false
    if (q && !searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(q))) return false
    return true
  })
}
