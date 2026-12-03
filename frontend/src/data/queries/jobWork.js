import { supabase } from '../../lib/supabaseClient'

const DISPATCH = 'job order dispatch'
const RECEIPT = 'job order receipt'
const ROUTE = 'product route steps'
const MANUAL = 'manual operation logs'
const LOGS = 'production logs'

const DISPATCH_COLS = 'id, dc_no, dc_date, vendor_id, product_id, step_no, qty, prod_from, prod_to, remarks, created_by, created_at'
const RECEIPT_COLS = 'id, dispatch_id, vendor_dc_no, receipt_date, received_qty, vendor_reject_qty, remarks, created_by, created_at'

const PAGE = 1000

/** Every row of a query, page by page (PostgREST caps one response at ~1000 rows). */
export async function fetchAll(build) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

export const listDispatches = () => fetchAll(() => supabase.from(DISPATCH).select(DISPATCH_COLS).order('dc_date', { ascending: false }).order('dc_no', { ascending: false }))

export const listReceipts = () => fetchAll(() => supabase.from(RECEIPT).select(RECEIPT_COLS).order('receipt_date', { ascending: false }).order('id'))

/** Every product's route steps (sql/009); stock rules: route/stageStock.js. */
export const listAllRouteSteps = () =>
  fetchAll(() => supabase.from(ROUTE).select('id, product_id, step_no, step_type, operation, default_machine_id, default_vendor_id, is_active').order('product_id').order('step_no'))

/** Only the columns the stock rules need (all dates). */
export const listProductionForStock = () => fetchAll(() => supabase.from(LOGS).select('id, product_id, step_no, entry_date, produced_qty, rejected_qty').order('id'))

/** Manual operation logs, stock columns only (all dates). */
export const listManualForStock = () => fetchAll(() => supabase.from(MANUAL).select('id, product_id, step_no, qty_done, rejected_qty').order('id'))

export async function insertDispatch(payload, createdBy) {
  const { data, error } = await supabase.from(DISPATCH).insert({ ...payload, created_by: createdBy }).select(DISPATCH_COLS).single()
  if (error) throw error
  return data
}

/** created_by is left as it was. */
export async function updateDispatch(id, payload) {
  const { data, error } = await supabase.from(DISPATCH).update(payload).eq('id', id).select(DISPATCH_COLS).single()
  if (error) throw error
  return data
}

export async function insertReceipt(payload, createdBy) {
  const { data, error } = await supabase.from(RECEIPT).insert({ ...payload, created_by: createdBy }).select(RECEIPT_COLS).single()
  if (error) throw error
  return data
}

export async function updateReceipt(id, payload) {
  const { data, error } = await supabase.from(RECEIPT).update(payload).eq('id', id).select(RECEIPT_COLS).single()
  if (error) throw error
  return data
}
