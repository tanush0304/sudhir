import { supabase } from '../../lib/supabaseClient'
import { fetchAll } from './jobWork'

// Read-only views from sql/013_views.sql. Every read pages through ALL rows
// (fetchAll; PostgREST returns at most ~1000 per request), ordered by the
// view's unique key so pages never skip or repeat a row. Never sum a single
// page.

/** Unique key per view (paging order). */
export const VIEW_KEYS = {
  v_stage_stock: ['product_id', 'step_no'],
  v_product_first_production: ['product_id'],
  v_fi_receipt_available: ['receipt_id'],
  v_fi_inhouse_available: ['product_id'],
  v_fg_available: ['product_id'],
  v_fg_receipt_available: ['receipt_id'],
  v_dc_pending: ['dispatch_id'],
  v_lot_alerts: ['product_id'],
  v_internal_quality: ['day', 'source', 'product_id', 'machine_id', 'step_no'],
  v_fi_quality: ['day', 'product_id'],
  v_vendor_quality: ['day', 'vendor_id', 'product_id'],
  v_customer_quality: ['day', 'customer_id', 'product_id'],
  v_rejection_reasons: ['day', 'source', 'reason_id', 'product_id', 'machine_id'],
  v_downtime: ['day', 'machine_id', 'reason_id', 'shift_id', 'product_id'],
  v_invoiced_by_month: ['customer_id', 'product_id', 'month'],
  v_rm_stock: ['raw_material_id'], // sql/015
}

/**
 * All rows of a view. filters: { eq: { col: value }, gte: { col: value },
 * lte: { col: value }, gt: { col: value } } -- empty values are skipped.
 */
export function readView(view, filters = {}) {
  const order = VIEW_KEYS[view]
  if (!order) throw new Error(`Unknown view ${view}`)
  const has = (v) => v !== undefined && v !== null && v !== ''
  return fetchAll(() => {
    let q = supabase.from(view).select('*')
    for (const op of ['eq', 'gte', 'lte', 'gt']) {
      for (const [col, v] of Object.entries(filters[op] ?? {})) if (has(v)) q = q[op](col, v)
    }
    for (const col of order) q = q.order(col, { ascending: true, nullsFirst: true })
    return q
  })
}

// Stock (all time)
export const listStageStock = () => readView('v_stage_stock')
export const listFirstProduction = () => readView('v_product_first_production')
export const listFiReceiptAvailable = () => readView('v_fi_receipt_available')
export const listFiInHouseAvailable = () => readView('v_fi_inhouse_available')
export const listFgAvailable = () => readView('v_fg_available')
export const listFgReceiptAvailable = () => readView('v_fg_receipt_available')
export const listDcPending = (filters) => readView('v_dc_pending', filters)
export const listLotAlerts = () => readView('v_lot_alerts')
export const listInvoicedByMonth = (filters) => readView('v_invoiced_by_month', filters)
/** Per raw material: opening, received, issued, balance, below_min (sql/015). */
export const listRmStock = () => readView('v_rm_stock')

/** Day-grain report rows for the dashboard: date range + customer + product
 * filtered in the query (the machine filter is applied by dashboardRules). */
export function listReportRows({ from, to, customerId, productId }) {
  const f = { gte: { day: from }, lte: { day: to }, eq: { customer_id: customerId, product_id: productId } }
  return Promise.all([
    readView('v_internal_quality', f),
    readView('v_fi_quality', f),
    readView('v_vendor_quality', f),
    readView('v_customer_quality', f),
    readView('v_rejection_reasons', f),
    readView('v_downtime', f),
  ]).then(([internal, fi, vendor, customer, reasons, downtime]) => ({ internal, fi, vendor, customer, reasons, downtime }))
}
