import { supabase } from '../../lib/supabaseClient'

// "production logs": one row per (entry_date, machine_id, product_id).
const TABLE = 'production logs'
const COLUMNS =
  'id, entry_date, machine_id, product_id, operator_id, shift_hours, lunch_min, produced_qty, rejected_qty, rejection_reason_id, downtime_min, downtime_reason_id, remarks, entered_by'

/** Every log for one date (YYYY-MM-DD). */
export async function listLogsForDate(entryDate) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('entry_date', entryDate)
  if (error) throw error
  return data
}

/** New row: entered_by = the signed-in user (set on insert only). */
export async function insertLog(payload, enteredBy) {
  const { data, error } = await supabase.from(TABLE).insert({ ...payload, entered_by: enteredBy }).select(COLUMNS).single()
  if (error) throw error
  return data
}

/** Saved row, by id -- so a product change edits the row instead of adding
 * a second one. entered_by is left as it was. */
export async function updateLog(id, payload) {
  const { data, error } = await supabase.from(TABLE).update(payload).eq('id', id).select(COLUMNS).single()
  if (error) throw error
  return data
}
