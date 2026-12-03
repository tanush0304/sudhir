// Roles stored in "app users".role (see sql/001_init.sql).
export const ROLES = ['admin', 'data_entry', 'stores', 'quality', 'accounts', 'operator', 'viewer']

// Sidebar / Main Menu modules. `writeRoles` mirrors the insert/update RLS
// policies in sql/002_rls.sql. Every active user (including `viewer`) can open
// every page; anyone not in `writeRoles` sees it read-only.
export const NAV_ITEMS = [
  { key: 'dashboard', label: 'Dashboard', writeRoles: [] },
  {
    key: 'masters',
    label: 'Masters',
    writeRoles: ['admin'],
    subItems: [
      { key: 'customers', label: 'Customers', description: 'Customer codes, names and GST details.' },
      { key: 'vendors', label: 'Vendors', description: 'Job-work vendors and their processes.' },
      { key: 'products', label: 'Products', description: 'Parts, cycle time, lot size and job-work steps.' },
      { key: 'machines', label: 'Machines', description: 'Machines and their default product.' },
      { key: 'reasons', label: 'Reasons', description: 'Rejection and downtime reasons.' },
      { key: 'employees', label: 'Employees', description: 'Operators (names only, no login).' },
      // Admin only: role / active / access-until of signed-up users.
      { key: 'users', label: 'Users', description: 'Roles and access for app users.', roles: ['admin'] },
    ],
  },
  { key: 'production-log', label: 'Production Log', writeRoles: ['admin', 'data_entry', 'operator'] },
  { key: 'job-work', label: 'Job Work', writeRoles: ['admin', 'stores'] },
  { key: 'final-inspection', label: 'Final Inspection', writeRoles: ['admin', 'quality'] },
  { key: 'invoices', label: 'Invoices', writeRoles: ['admin', 'accounts', 'stores'] },
  { key: 'complaints', label: 'Complaints', writeRoles: ['admin', 'quality'] },
]

/** A module's display label from NAV_ITEMS. */
export function moduleLabel(topKey) {
  return NAV_ITEMS.find((n) => n.key === topKey)?.label ?? ''
}

/** A sub-screen's display label from NAV_ITEMS (none yet; kept for later). */
export function subItemLabel(topKey, subKey) {
  return NAV_ITEMS.find((n) => n.key === topKey)?.subItems?.find((s) => s.key === subKey)?.label ?? ''
}

/** True when `role` may create/edit records in the module. */
export function canWrite(moduleKey, role) {
  return Boolean(NAV_ITEMS.find((item) => item.key === moduleKey)?.writeRoles?.includes(role))
}

/** No module is hidden by role: all pages are readable by every active user. */
export function isModuleRestricted() {
  return false
}

/** A sub-screen is visible to `role` unless it lists `roles` without it. */
export function canSeeSubItem(subItem, role) {
  return !subItem.roles || subItem.roles.includes(role)
}

export const STATUS_COLORS = {
  Pending: 'bg-amber-100 text-amber-800',
  Completed: 'bg-green-100 text-green-800',
  Received: 'bg-blue-100 text-blue-800',
  // Jobwork DC / stage (031): Sent -> Partially Received -> Received | Closed Short
  Sent: 'bg-amber-100 text-amber-800',
  'Partially Received': 'bg-sky-100 text-sky-800',
  'Closed Short': 'bg-slate-200 text-slate-700',
  'Not Sent': 'bg-gray-100 text-gray-600',
  Overdue: 'bg-red-100 text-red-800',
  Active: 'bg-green-100 text-green-800',
  Inactive: 'bg-gray-100 text-gray-600',
  Planned: 'bg-amber-100 text-amber-800',
  Accepted: 'bg-green-100 text-green-800',
  'Not Accepted': 'bg-red-100 text-red-800',
  'Not Completed': 'bg-red-100 text-red-800',
  Open: 'bg-blue-100 text-blue-800',
  Ordered: 'bg-green-100 text-green-800',
  Superseded: 'bg-gray-100 text-gray-600',
  'Under Investigation': 'bg-amber-100 text-amber-800',
  'Action Pending': 'bg-orange-100 text-orange-800',
  Resolved: 'bg-teal-100 text-teal-800',
  Closed: 'bg-gray-100 text-gray-700',
  Approved: 'bg-green-100 text-green-800',
  Rejected: 'bg-red-100 text-red-800',
  OPEN: 'bg-blue-100 text-blue-800',
  CLOSED: 'bg-gray-100 text-gray-700',
  'No entry': 'bg-gray-100 text-gray-600',
}
