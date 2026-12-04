import { supabase } from '../../lib/supabaseClient'
import { fetchAll } from './jobWork'

// "customer complaints" (sql/001_init.sql; guard + Storage bucket in
// sql/012_complaints.sql). attachment_url holds the object path in the
// private bucket "complaint-attachments"; it is opened with a signed URL.
const TABLE = 'customer complaints'
const COLS = 'id, invoice_item_id, complaint_date, rejected_qty, reason, attachment_url, status, remarks, created_by, created_at'
export const COMPLAINT_BUCKET = 'complaint-attachments'

export const listComplaints = () =>
  fetchAll(() => supabase.from(TABLE).select(COLS).order('complaint_date', { ascending: false }).order('created_at', { ascending: false }))

export async function insertComplaint(payload, createdBy) {
  const { data, error } = await supabase.from(TABLE).insert({ ...payload, created_by: createdBy }).select(COLS).single()
  if (error) throw error
  return data
}

/** created_by is left as it was. */
export async function updateComplaint(id, payload) {
  const { data, error } = await supabase.from(TABLE).update(payload).eq('id', id).select(COLS).single()
  if (error) throw error
  return data
}

export async function uploadComplaintAttachment(path, file, contentType) {
  const { error } = await supabase.storage.from(COMPLAINT_BUCKET).upload(path, file, { contentType: contentType || undefined, upsert: false })
  if (error) throw error
}

/** Link valid for 5 minutes. */
export async function attachmentUrl(path) {
  const { data, error } = await supabase.storage.from(COMPLAINT_BUCKET).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}

/** Production logs of one product between two dates (traceability panel). */
export const listProductionInRange = (productId, from, to) =>
  fetchAll(() =>
    supabase
      .from('production logs')
      .select('id, entry_date, shift_id, machine_id, product_id, step_no, produced_qty, rejected_qty')
      .eq('product_id', productId)
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date')
      .order('id')
  )
