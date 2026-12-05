import clientLogo from '../assets/client-logo.png'
// Roles stored in "app users".role (see sql/001_init.sql).
export const ROLES = ['admin', 'data_entry', 'stores', 'quality', 'accounts', 'operator', 'viewer']

// Sidebar / Main Menu modules, in the demo app's order and naming.
// `writeRoles` mirrors the insert/update RLS policies in sql/002_rls.sql (and
// 005 / 006 / 007 for the masters and logs added later). Every active user (including `viewer`) can open
// every page; anyone not in `writeRoles` sees it read-only. A sub-item with
// `roles` is hidden from everyone else (User Management: admin only).
// Clicking a module opens its landing tiles; a module with a single screen
// opens that screen directly.
export const NAV_ITEMS = [
  {
    key: 'masters',
    label: 'Masters',
    writeRoles: ['admin'],
    subItems: [
      { key: 'employee', label: 'Employee Master', description: 'Manage operator names and codes.' },
      { key: 'shift', label: 'Shift Master', description: 'Shifts, timings and regular hours.' },
      { key: 'customer', label: 'Customer Master', description: 'Manage customer details and GST information.' },
      { key: 'supplier', label: 'Supplier Master', description: 'Raw-material suppliers: contact, tax and bank details.' },
      { key: 'vendor', label: 'Vendor Master', description: 'Job-work vendors, the job work they do, tax and bank details.' },
      { key: 'job-work', label: 'Job Work Master', description: 'Job-work processes (plating, heat treatment...) for route steps.' },
      { key: 'machine', label: 'Machine Master', description: 'Machines, model details, operations and default product.' },
      { key: 'raw-material', label: 'Raw Material Master', description: 'Raw materials: size, type, colour code, UoM, stock levels and suppliers.' },
      { key: 'product', label: 'Product Master', description: 'Manage parts, customer, lot size and route.' },
      { key: 'cycle-time', label: 'Cycle Time Master', description: 'Cycle time per product and machine.' },
    ],
  },
  {
    key: 'customer-order',
    label: 'Customer Orders',
    writeRoles: ['admin', 'accounts'],
    subItems: [
      { key: 'schedule', label: 'Customer PO / Schedule', description: 'Monthly scheduled quantities per customer and part.' },
      { key: 'po-summary', label: 'PO Summary', description: 'Scheduled vs dispatched and balance, by month.' },
    ],
  },
  {
    key: 'production',
    label: 'Production',
    writeRoles: ['admin', 'data_entry', 'operator'],
    subItems: [
      { key: 'production-data-entry', label: 'Production Data Entry', description: 'Machine-wise production entries per date and shift.' },
      { key: 'manual-operations', label: 'Manual Operations', description: 'Employee-wise manual work per date and shift.' },
    ],
  },
  {
    key: 'job-order',
    label: 'Jobwork',
    writeRoles: ['admin', 'stores'],
    subItems: [
      { key: 'dispatch', label: 'Despatch', description: 'Outward DCs: send parts to job-work vendors.' },
      { key: 'receipt', label: 'Receipt', description: 'Inward DCs: receive parts back from vendors.' },
    ],
  },
  {
    key: 'quality',
    label: 'Quality',
    writeRoles: ['admin', 'quality'],
    subItems: [
      { key: 'inspection', label: 'Final Inspection', description: 'Final inspection results and rejections.' },
      { key: 'complaint', label: 'Customer Complaint', description: 'Customer complaints against invoices.' },
    ],
  },
  {
    key: 'stores',
    label: 'Stores',
    writeRoles: ['admin', 'accounts', 'stores'],
    // A sub-item's own writeRoles override the module's (sql/015: RM receipts /
    // issues are admin + stores; accounts writes only FG Despatch).
    subItems: [
      { key: 'rm-receipt', label: 'Raw Material Receipt', description: 'GRN: raw material received from suppliers.', writeRoles: ['admin', 'stores'] },
      { key: 'rm-issue', label: 'Raw Material Issue', description: 'Raw material issued to production.', writeRoles: ['admin', 'stores'] },
      { key: 'fg-despatch', label: 'Finished Goods Despatch', description: 'Invoices and finished goods despatch.' },
    ],
  },
  {
    key: 'dashboard',
    label: 'Reports & Dashboard',
    writeRoles: [],
    subItems: [
      { key: 'dashboard', label: 'Dashboard', description: 'Production, inspection and despatch at a glance.' },
      { key: 'rm-reorder', label: 'RM Re-order Report', description: 'Raw materials below their minimum stock quantity.' },
      { key: 'approved-parties', label: 'Approved Supplier & Vendor List', description: 'IATF approval list: scope, basis, certification and expiry.' },
    ],
  },
]

/** A module's display label from NAV_ITEMS. */
export function moduleLabel(topKey) {
  return NAV_ITEMS.find((n) => n.key === topKey)?.label ?? ''
}

/** A sub-screen's display label from NAV_ITEMS. */
export function subItemLabel(topKey, subKey) {
  return NAV_ITEMS.find((n) => n.key === topKey)?.subItems?.find((s) => s.key === subKey)?.label ?? ''
}

/** True when `role` may create/edit records in the module -- or, with
 * `subKey`, on that sub-screen (its own writeRoles win over the module's). */
export function canWrite(moduleKey, role, subKey) {
  const module = NAV_ITEMS.find((item) => item.key === moduleKey)
  const sub = subKey ? module?.subItems?.find((s) => s.key === subKey) : null
  return Boolean((sub?.writeRoles ?? module?.writeRoles)?.includes(role))
}

/** Header re-order bell (raw materials below minimum): admin + stores. */
export const REORDER_ALERT_ROLES = ['admin', 'stores']
export const canSeeReorderAlerts = (role) => REORDER_ALERT_ROLES.includes(role)

/** Header bell, certificate section (suppliers / vendors expired or expiring
 * within 30 days, sql/018): admin + stores + quality. */
export const CERT_ALERT_ROLES = ['admin', 'stores', 'quality']
export const canSeeCertAlerts = (role) => CERT_ALERT_ROLES.includes(role)

/** The client (shown in the app bar, right end; demo's client-logo slot).
 * Change here only. */
export const CLIENT = { name: 'Sudhir Enterprises', logo: clientLogo }

/** Client document numbers printed on controlled lists. Change here only. */
export const DOC_NUMBERS = {
  approvedParties: { title: 'List of Approved Supplier & Vendors', docNo: 'SE/L/PUR/01', revNo: '00', date: '13/06/2023' },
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
  'On track': 'bg-blue-100 text-blue-800',
  Behind: 'bg-red-100 text-red-800',
  'Below minimum': 'bg-red-100 text-red-800',
  OK: 'bg-green-100 text-green-800',
  'No minimum': 'bg-gray-100 text-gray-600',
}

/** Sub-screens of a module that `role` may open, in menu order. */
export function visibleSubItems(moduleKey, role) {
  return (NAV_ITEMS.find((n) => n.key === moduleKey)?.subItems ?? []).filter((s) => canSeeSubItem(s, role))
}
