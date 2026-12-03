import { supabase } from '../../lib/supabaseClient'

// "manual operation logs" (sql/007_shifts_manual_ops.sql)
const TABLE = 'manual operation logs'
const COLUMNS =
  'id, entry_date, shift_id, employee_id, product_id, operation_id, step_no, qty_done, rejected_qty, rejection_reason_id, hours, remarks, entered_by, created_at'

/** Every manual-operation row for one date + shift, oldest first. */
export async function listManualOpsFor(entryDate, shiftId) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('entry_date', entryDate).eq('shift_id', shiftId).order('created_at')
  if (error) throw error
  return data
}

/** New row: entered_by = the signed-in user (set on insert only). */
export async function insertManualOp(payload, enteredBy) {
  const { data, error } = await supabase.from(TABLE).insert({ ...payload, entered_by: enteredBy }).select(COLUMNS).single()
  if (error) throw error
  return data
}

/** Saved row, by id; entered_by is left as it was. */
export async function updateManualOp(id, payload) {
  const { data, error } = await supabase.from(TABLE).update(payload).eq('id', id).select(COLUMNS).single()
  if (error) throw error
  return data
}
