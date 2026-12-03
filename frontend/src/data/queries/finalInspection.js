import { supabase } from '../../lib/supabaseClient'
import { fetchAll } from './jobWork'

// "final inspection logs" + "final inspection rejections" (sql/001_init.sql);
// saving goes through create_final_inspection() (sql/008_final_inspection.sql)
// so the inspection and its reason split are saved together or not at all.
const LOGS = 'final inspection logs'
const REJECTIONS = 'final inspection rejections'
const LOG_COLS = 'id, inspection_date, product_id, receipt_id, inspected_qty, ok_qty, rejected_qty, inspected_by, remarks, created_at'

export const listInspections = () =>
  fetchAll(() => supabase.from(LOGS).select(LOG_COLS).order('inspection_date', { ascending: false }).order('created_at', { ascending: false }))

export const listInspectionRejections = () => fetchAll(() => supabase.from(REJECTIONS).select('id, inspection_id, reason_id, qty').order('id'))

/** Saves one inspection + its split; returns the new inspection id.
 * inspected_by is set to the signed-in user by the database function. */
export async function createInspection({ p_log, p_rejections }) {
  const { data, error } = await supabase.rpc('create_final_inspection', { p_log, p_rejections })
  if (error) throw error
  return data
}
