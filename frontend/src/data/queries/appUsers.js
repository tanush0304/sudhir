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

/** Admin only (RLS): change role / is_active / access_until. Rows are never
 * created or deleted from the app. */
export async function updateAppUser(id, { role, is_active, access_until }) {
  const { data, error } = await supabase
    .from(TABLE)
    .update({ role, is_active, access_until })
    .eq('id', id)
    .select(COLUMNS)
    .single()
  if (error) throw error
  return data
}

// The Users form edits is_active through a Yes/No <select>, which works in
// the strings "true" / "false"; `status` is the list pill.
const forForm = (row) => ({ ...row, is_active: String(row.is_active), access_until: row.access_until ?? '', status: hasAppAccess(row) ? 'Active' : 'Inactive' })

export const appUsersApi = {
  list: async () => (await listAppUsers()).map(forForm),
  update: async (id, payload) => forForm(await updateAppUser(id, payload)),
}
