import { supabase } from '../../lib/supabaseClient'

const DISPATCH = 'job order dispatch'
const RECEIPT = 'job order receipt'
const STEPS = 'product job work steps'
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

export const listAllJobWorkSteps = () => fetchAll(() => supabase.from(STEPS).select('id, product_id, step_no, process, default_vendor_id').order('product_id').order('step_no'))

/** Only the columns the stock rules need: net production per product and first production date. */
export const listProductionForJobWork = () => fetchAll(() => supabase.from(LOGS).select('product_id, entry_date, produced_qty, rejected_qty').order('id'))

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
