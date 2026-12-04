// Stock figures from the sql/013 views, in the shapes the screens' rules
// already use. The views count EVERY saved row; when a saved row is being
// edited its own qty must not count against itself, so it is added back here.

const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}
const add = (map, k, q) => map.set(k, (map.get(k) ?? 0) + q)

export const stepKey = (productId, stepNo) => `${productId}|${n(stepNo)}`

/** v_stage_stock rows -> Map<"product|step", row>. */
export function stageStockMap(rows = []) {
  return new Map(rows.map((r) => [stepKey(r.product_id, r.step_no), r]))
}

/**
 * Available to send on a JOBWORK step (v_stage_stock.available). null = no
 * limit / step not on the route. `editing`: the saved DC being edited -- its
 * saved qty was counted as taken in at its own product + step, so it is
 * added back there.
 */
export function availableAtStepFromView(stockMap, productId, stepNo, editing = null) {
  const row = stockMap.get(stepKey(productId, stepNo))
  if (!row || row.available === null || row.available === undefined) return null
  const back = editing && editing.product_id === productId && n(editing.step_no) === n(stepNo) ? n(editing.qty) : 0
  return n(row.available) + back
}

/** v_dc_pending rows -> Map<dispatchId, { received, rejected }> (receiptTotals shape). */
export function dcTotalsFromView(rows = []) {
  return new Map(rows.map((r) => [r.dispatch_id, { received: n(r.received), rejected: n(r.vendor_rejected) }]))
}

/** Totals for one DC with a saved receipt (the one being edited) left out. */
export function withoutReceipt(totals, receipt) {
  if (!receipt) return totals
  const t = totals.get(receipt.dispatch_id)
  if (!t) return totals
  const out = new Map(totals)
  out.set(receipt.dispatch_id, { received: t.received - n(receipt.received_qty), rejected: t.rejected - n(receipt.vendor_reject_qty) })
  return out
}

/** v_lot_alerts rows -> [{ product, step, available }] (lotAlerts shape). */
export function lotAlertsFromView(rows = [], productsById = new Map()) {
  return rows
    .map((r) => ({ product: productsById.get(r.product_id), step: { step_no: r.step_no, operation: r.operation }, available: n(r.available) }))
    .filter((a) => a.product)
}

/** v_product_first_production rows -> Map<productId, 'YYYY-MM-DD'>. */
export function firstProductionMap(rows = []) {
  return new Map(rows.map((r) => [r.product_id, String(r.first_entry_date)]))
}

/**
 * Final inspection sources from v_fi_receipt_available: receipts of the
 * product's last JOBWORK step with qty left, newest first:
 * [{ receipt, dispatch, available }] (receiptSources shape).
 */
export function fiReceiptSources(rows = [], productId, receiptsById = new Map(), dispatchesById = new Map()) {
  if (!productId) return []
  return rows
    .filter((r) => r.product_id === productId && n(r.available) > 0)
    .map((r) => ({
      receipt: receiptsById.get(r.receipt_id) ?? { id: r.receipt_id, dispatch_id: r.dispatch_id, receipt_date: r.receipt_date },
      dispatch: dispatchesById.get(r.dispatch_id),
      available: n(r.available),
    }))
    .filter((s) => s.dispatch)
    .sort((a, b) => String(b.receipt.receipt_date).localeCompare(String(a.receipt.receipt_date)))
}

/** v_fi_inhouse_available rows -> Map<productId, available>. */
export function fiInHouseMap(rows = []) {
  return new Map(rows.map((r) => [r.product_id, n(r.available)]))
}

/**
 * FG stock from v_fg_available + v_fg_receipt_available in the
 * invoiceRules shapes: fi = { byProduct, byReceipt, firstFiByReceipt } (FI OK),
 * inv = { byProduct, byReceipt } (already invoiced).
 */
export function fgTotalsFromViews(productRows = [], receiptRows = []) {
  const fi = { byProduct: new Map(), byReceipt: new Map(), firstFiByReceipt: new Map() }
  const inv = { byProduct: new Map(), byReceipt: new Map() }
  for (const r of productRows) {
    add(fi.byProduct, r.product_id, n(r.fi_ok))
    add(inv.byProduct, r.product_id, n(r.invoiced))
  }
  for (const r of receiptRows) {
    add(fi.byReceipt, r.receipt_id, n(r.fi_ok))
    add(inv.byReceipt, r.receipt_id, n(r.invoiced))
    if (r.first_fi_date) fi.firstFiByReceipt.set(r.receipt_id, String(r.first_fi_date))
  }
  return { fi, inv }
}
