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

// email: copy of auth.users.email (sql/016). Only the admin lists read it,
// so login (getMyAppUser) keeps working on the older columns.
const LIST_COLUMNS = `${COLUMNS}, email`

/** Every app user (admin only under RLS; others get just their own row). */
export async function listAppUsers() {
  const { data, error } = await supabase.from(TABLE).select(LIST_COLUMNS).order('full_name')
  if (error) throw error
  return data
}

/** Admin only (RLS): change role / is_active / access_until of a login that
 * no employee links to (Unlinked logins panel). Rows are never created or
 * deleted from the app. DB guards (sql/016): not your own login's role /
 * active / past access; never zero active admins. */
export async function updateAppUser(id, { role, is_active, access_until }) {
  const { data, error } = await supabase
    .from(TABLE)
    .update({ role, is_active, access_until })
    .eq('id', id)
    .select(LIST_COLUMNS)
    .single()
  if (error) throw error
  return data
}

/** Employee Master → App Access (sql/016 save_employee_access): link the
 * employee to a login (or unlink with appUserId null) and set that login's
 * role / active / access_until, in one transaction. */
export async function saveEmployeeAccess(employeeId, { appUserId, role, isActive, accessUntil }) {
  const { error } = await supabase.rpc('save_employee_access', {
    p_employee_id: employeeId,
    p_app_user_id: appUserId || null,
    p_role: role,
    p_is_active: isActive,
    p_access_until: accessUntil || null,
  })
  if (error) throw error
}
