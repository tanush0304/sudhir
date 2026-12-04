import { supabase } from '../../lib/supabaseClient'
import { fetchAll } from './jobWork'

// "invoice headers" / "invoice items" / "invoice item sources" (sql/001_init.sql).
// Saving goes through create_invoice() (sql/011_invoice_save.sql): header,
// lines and sources in one transaction, with the FI-OK guards.
const HEADERS = 'invoice headers'
const ITEMS = 'invoice items'
const SOURCES = 'invoice item sources'

export const listInvoiceHeaders = () =>
  fetchAll(() => supabase.from(HEADERS).select('id, invoice_no, invoice_date, customer_id, remarks, created_by, created_at').order('invoice_date', { ascending: false }).order('invoice_no', { ascending: false }))

export const listInvoiceItems = () => fetchAll(() => supabase.from(ITEMS).select('id, invoice_id, product_id, qty, prod_from, prod_to').order('id'))

export const listInvoiceSources = () => fetchAll(() => supabase.from(SOURCES).select('id, invoice_item_id, receipt_id, qty').order('id'))

/** Saves one invoice; returns its id. created_by = signed-in user (set by the function). */
export async function createInvoice({ p_header, p_lines }) {
  const { data, error } = await supabase.rpc('create_invoice', { p_header, p_lines })
  if (error) throw error
  return data
}
