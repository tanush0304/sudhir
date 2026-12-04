// Employee Master → App Access rules (sql/016_employee_master.sql). The DB
// enforces the same guards; these give the message before anything is sent.
//   - self-lockout: you can't change your own role, deactivate your own login,
//     set your own Access Until in the past, unlink your own login, or
//     deactivate your own employee;
//   - last admin: no change may leave zero active admins;
//   - Contract / Apprentice with a login and no Access Until: warning.

import { ROLES } from '../../utils/constants'

export const EMPLOYEE_TYPES = ['Permanent', 'Contract', 'Apprentice']
export const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: r.replace('_', ' ') }))

/** App Access state on the form (strings, as the inputs hold them). */
export const emptyAccess = () => ({ app_user_id: '', role: 'viewer', is_active: 'true', access_until: '', linked_id: '' })

/** Access state for an employee from its linked login (linked_id = the link as loaded). */
export function accessFor(employee, users) {
  const u = users.find((x) => x.id === employee?.app_user_id)
  if (!u) return emptyAccess()
  return { app_user_id: u.id, role: u.role, is_active: String(u.is_active), access_until: u.access_until ?? '', linked_id: u.id }
}

const toBool = (v) => v === true || v === 'true'

/** Same test as is_active_user() + role admin (sql/002). */
export function isEffectiveAdmin(u, today) {
  return u.role === 'admin' && toBool(u.is_active) && (!u.access_until || u.access_until >= today)
}

/** Users after `patch` (id -> partial row) is applied. */
const applied = (users, patch) => users.map((u) => (patch[u.id] ? { ...u, ...patch[u.id] } : u))

/** Logins no employee links to, plus `keepId` (the one linked to this form). */
export function unlinkedUsers(users, employees, keepId) {
  const linked = new Set(employees.map((e) => e.app_user_id).filter(Boolean))
  return users.filter((u) => !linked.has(u.id) || u.id === keepId)
}

export const userLabel = (u) => [u.email, u.full_name].filter(Boolean).join(' – ') || u.id

/**
 * Checks of the App Access section on Save -> { error, field } | null.
 * ctx: { users, meId, today }.
 */
export function accessError(access, { users, meId, today }) {
  const linked = access.linked_id || ''
  const target = access.app_user_id || ''
  if (linked && linked === meId && target !== linked) return { error: "You can't unlink your own login -- ask another admin.", field: 'app_access' }
  if (!target) return null
  const me = target === meId
  const before = users.find((u) => u.id === target)
  if (!before) return { error: 'That login no longer exists -- reload the page.', field: 'app_access' }
  if (!ROLES.includes(access.role)) return { error: 'Pick an app role.', field: 'app_access' }
  if (access.access_until && !/^\d{4}-\d{2}-\d{2}$/.test(access.access_until)) return { error: 'Access Until must be a date.', field: 'app_access' }
  if (me) {
    if (access.role !== before.role) return { error: "You can't change your own role -- ask another admin.", field: 'app_access' }
    if (before.is_active && !toBool(access.is_active)) return { error: "You can't deactivate your own login -- ask another admin.", field: 'app_access' }
    if (access.access_until && access.access_until !== (before.access_until ?? '') && access.access_until < today) {
      return { error: "You can't set your own Access Until in the past -- ask another admin.", field: 'app_access' }
    }
  }
  const after = applied(users, { [target]: { role: access.role, is_active: toBool(access.is_active), access_until: access.access_until || null } })
  if (isEffectiveAdmin(before, today) && !after.some((u) => isEffectiveAdmin(u, today))) {
    return { error: 'This would leave no active admin. Make another user admin first.', field: 'app_access' }
  }
  return null
}

/** Warnings on Save ("Save anyway"). */
export function accessWarnings(employee, access) {
  if (access.app_user_id && ['Contract', 'Apprentice'].includes(employee.employee_type) && !access.access_until && toBool(access.is_active)) {
    return [`${employee.employee_type} staff with a login and no Access Until keep access with no end date.`]
  }
  return []
}

/** Before Deactivate of an employee -> { error } | { confirm } | null. */
export function deactivateCheck(employee, { users, meId, today }) {
  const u = users.find((x) => x.id === employee.app_user_id)
  if (!u) return null
  if (u.id === meId) return { error: "You can't deactivate your own employee: it would deactivate your login. Ask another admin." }
  if (u.is_active && isEffectiveAdmin(u, today) && !applied(users, { [u.id]: { is_active: false } }).some((x) => isEffectiveAdmin(x, today))) {
    return { error: 'This would leave no active admin. Make another user admin first.' }
  }
  return u.is_active ? { confirm: `This also deactivates the login ${userLabel(u)}. Reactivating the employee later does not turn the login back on.` } : null
}

/** Unlinked logins panel: same checks for a direct edit of a login. */
export function loginEditError(user, patch, ctx) {
  return accessError({ app_user_id: user.id, linked_id: user.id, role: patch.role, is_active: String(patch.is_active), access_until: patch.access_until ?? '' }, ctx)
}
