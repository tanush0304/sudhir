import { supabase } from '../../lib/supabaseClient'
import { formatLocalISODate } from '../../utils/dates'

// "app users" rows are created only by the signup trigger (sql/002_rls.sql);
// the app never inserts them. Columns: id (= auth user id), full_name,
// employee_code, role, is_active, access_until.
const TABLE = 'app users'
const COLUMNS = 'id, full_name, employee_code, role, is_active, access_until'

/** The signed-in user's own "app users" row, or null if none exists. */
export async function getMyAppUser(userId) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('id', userId).maybeSingle()
  if (error) throw error
  return data
}

/** True when the row exists, is active, and access_until (if set) is today or later.
 * Mirrors is_active_user() in sql/002_rls.sql. */
export function hasAppAccess(appUser, today = formatLocalISODate(new Date())) {
  if (!appUser || !appUser.is_active) return false
  return !appUser.access_until || appUser.access_until >= today
}

/** Every app user (admin only under RLS; others get just their own row). */
export async function listAppUsers() {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).order('full_name')
  if (error) throw error
  return data
}
