import { supabase } from '../../lib/supabaseClient'
import { fetchAll } from './jobWork'

// "rm receipts" (GRN) and "rm issues" (sql/015_raw_materials.sql). Create +
// view only; the DB trigger keeps every RM's balance >= 0 (issue > stock is
// refused with the stock in the message).
const RECEIPTS = 'rm receipts'
const ISSUES = 'rm issues'
const RECEIPT_COLS = 'id, grn_no, grn_date, supplier_id, supplier_doc_no, raw_material_id, qty, heat_no, received_by, remarks, created_by, created_at'
const ISSUE_COLS = 'id, issue_no, issue_date, raw_material_id, qty, product_id, machine_id, issued_by, remarks, created_by, created_at'

export const listRmReceipts = () =>
  fetchAll(() => supabase.from(RECEIPTS).select(RECEIPT_COLS).order('grn_date', { ascending: false }).order('grn_no', { ascending: false }).order('id'))

export const listRmIssues = () =>
  fetchAll(() => supabase.from(ISSUES).select(ISSUE_COLS).order('issue_date', { ascending: false }).order('issue_no', { ascending: false }).order('id'))

export async function createRmReceipt(payload) {
  const { data, error } = await supabase.from(RECEIPTS).insert(payload).select(RECEIPT_COLS).single()
  if (error) throw error
  return data
}

export async function createRmIssue(payload) {
  const { data, error } = await supabase.from(ISSUES).insert(payload).select(ISSUE_COLS).single()
  if (error) throw error
  return data
}
