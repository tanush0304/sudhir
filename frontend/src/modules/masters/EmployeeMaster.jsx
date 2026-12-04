import { useCallback, useEffect, useMemo, useState } from 'react'
import { ContactRound, KeyRound, UserX } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import { Field, SelectInput, TextInput, AutoFillBox } from '../../components/FormSection'
import Banner from '../../components/Banner'
import StatusPill from '../../components/StatusPill'
import { employeesApi } from '../../data/queries/employees'
import { listAppUsers, updateAppUser, saveEmployeeAccess, hasAppAccess } from '../../data/queries/appUsers'
import { getCurrentUserId } from '../../data/queries/currentUser'
import { YES_NO_OPTIONS } from '../../utils/numericFields'
import { dbErrorMessage } from '../../utils/dbErrors'
import { todayISO } from '../../utils/dates'
import {
  EMPLOYEE_TYPES,
  ROLE_OPTIONS,
  emptyAccess,
  accessFor,
  unlinkedUsers,
  userLabel,
  accessError,
  accessWarnings,
  deactivateCheck,
  loginEditError,
} from './employeeRules'

// Employee Master (sql/016): the demo's section, labels and list columns,
// plus "2. App Access" (admin only): link the employee to a login and set
// its role / active / access-until. Logins are never created here -- people
// sign up, then an admin links them (Unlinked logins panel).

const STATUS_COLUMN = { key: 'status', label: 'Status', type: 'status' }

export const EMPLOYEE_EMPTY = { code: '', name: '', department: '', designation: '', employee_type: '', joining_date: '', is_active: true }

export const EMPLOYEE_SECTION = {
  icon: ContactRound, title: '1. Employee Details', subtitle: 'Employee identity and role', width: 'full',
  fields: [
    { key: 'code', label: 'Employee ID', required: true, lockOnEdit: true },
    { key: 'name', label: 'Employee Name', required: true },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'employee_type', label: 'Employee Type', type: 'select', options: EMPLOYEE_TYPES },
    { key: 'joining_date', label: 'Joining Date', type: 'date' },
  ],
}

export const EMPLOYEE_LIST_COLUMNS = [
  { key: 'code', label: 'Employee ID' },
  { key: 'name', label: 'Employee Name' },
  { key: 'department', label: 'Department' },
  { key: 'designation', label: 'Designation' },
  { key: 'employee_type', label: 'Employee Type' },
  { key: 'login', label: 'Login' },
  STATUS_COLUMN,
]

/** "2. App Access" body: login picker + the linked login's role / active / access-until. */
function AccessFields({ access, setAccess, readOnly, options, users }) {
  const set = (key) => (e) => setAccess({ ...access, [key]: e.target.value })
  const linked = users.find((u) => u.id === access.app_user_id)
  const pickLogin = (e) => {
    const u = users.find((x) => x.id === e.target.value)
    // Picking another login shows that login's current settings.
    setAccess(u ? { ...access, app_user_id: u.id, role: u.role, is_active: String(u.is_active), access_until: u.access_until ?? '' } : { ...access, app_user_id: '' })
  }
  return (
    <div data-field="app_access" className="contents">
      <Field label="Login" width="long">
        {/* Plain select: SelectInput adds its own blank "Select..." option, and blank here means "No login". */}
        <select aria-label="Login" value={access.app_user_id} onChange={pickLogin} disabled={readOnly} className="input-dropdown w-full rounded border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30">
          <option value="">No login</option>
          {options.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
        </select>
      </Field>
      {linked && (
        <>
          <Field label="Email"><AutoFillBox value={linked.email} /></Field>
          <Field label="App Role" required>
            <SelectInput aria-label="App Role" value={access.role} onChange={set('role')} disabled={readOnly} options={ROLE_OPTIONS} />
          </Field>
          <Field label="Login Active" required>
            <SelectInput aria-label="Login Active" value={access.is_active} onChange={set('is_active')} disabled={readOnly} options={YES_NO_OPTIONS} />
          </Field>
          <Field label="Access Until">
            <TextInput aria-label="Access Until" type="date" value={access.access_until} onChange={set('access_until')} disabled={readOnly} />
          </Field>
        </>
      )}
      <p className="basis-full text-[11px] text-slate-500">
        Logins are not created here: the person signs up in the app first (they start as viewer), then pick their login above. App Role decides what they can change; Designation does not.
      </p>
    </div>
  )
}

/** Admin: logins no employee links to -- edit their access, or start an employee from one. */
function UnlinkedLogins({ users, employees, ctx, onSaved, onNewEmployee }) {
  const rows = unlinkedUsers(users, employees, null)
  const [drafts, setDrafts] = useState({})
  const [error, setError] = useState(null)
  const draft = (u) => drafts[u.id] ?? { role: u.role, is_active: String(u.is_active), access_until: u.access_until ?? '' }
  const edit = (u, patch) => setDrafts((d) => ({ ...d, [u.id]: { ...draft(u), ...patch } }))
  async function save(u) {
    const d = draft(u)
    const check = loginEditError(u, d, ctx)
    if (check) return setError(check.error)
    setError(null)
    try {
      await updateAppUser(u.id, { role: d.role, is_active: d.is_active === 'true', access_until: d.access_until || null })
      setDrafts((all) => ({ ...all, [u.id]: undefined }))
      await onSaved()
    } catch (e) {
      setError(dbErrorMessage(e))
    }
  }
  const SEL = 'rounded border border-slate-300 px-1.5 py-1 text-xs'
  return (
    <section aria-label="Unlinked logins" className="overflow-hidden rounded-md border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-brandsky px-4 py-2">
        <UserX size={14} className="text-brandnavy" />
        <h2 className="text-sm font-semibold text-brandnavy">Unlinked logins</h2>
        <span className="text-xs text-slate-500">Signed-up logins with no employee. Link one from App Access, or start a new employee from it.</span>
      </div>
      <div className="p-2"><Banner tone="error" message={error} onClose={() => setError(null)} /></div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-600">
              <th className="px-3 py-1">Email</th><th className="px-3 py-1">Sign-up name</th><th className="px-3 py-1">App Role</th>
              <th className="px-3 py-1">Active</th><th className="px-3 py-1">Access Until</th><th className="px-3 py-1">Access</th><th className="px-3 py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const d = draft(u)
              return (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="px-3 py-1">{u.email ?? '—'}</td>
                  <td className="px-3 py-1">{u.full_name}</td>
                  <td className="px-3 py-1"><select aria-label={`Role of ${u.email ?? u.full_name}`} className={SEL} value={d.role} onChange={(e) => edit(u, { role: e.target.value })}>{ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></td>
                  <td className="px-3 py-1"><select aria-label={`Active of ${u.email ?? u.full_name}`} className={SEL} value={d.is_active} onChange={(e) => edit(u, { is_active: e.target.value })}>{YES_NO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></td>
                  <td className="px-3 py-1"><input aria-label={`Access until of ${u.email ?? u.full_name}`} type="date" className={SEL} value={d.access_until} onChange={(e) => edit(u, { access_until: e.target.value })} /></td>
                  <td className="px-3 py-1"><StatusPill status={hasAppAccess(u) ? 'Active' : 'Inactive'} /></td>
                  <td className="whitespace-nowrap px-3 py-1">
                    {drafts[u.id] && <button type="button" onClick={() => save(u)} className="mr-2 rounded bg-brandblue px-2 py-0.5 text-white">Save</button>}
                    <button type="button" onClick={() => onNewEmployee(u)} className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50">New employee from this login</button>
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-2 text-slate-400">Every login is linked to an employee.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function EmployeeMaster({ common, role }) {
  const isAdmin = role === 'admin'
  const [users, setUsers] = useState([])
  const [employees, setEmployees] = useState([])
  const [meId, setMeId] = useState(null)
  // "New employee from this login": remount the form pre-filled.
  const [prefill, setPrefill] = useState(null)

  const reload = useCallback(async () => {
    const [u, e] = await Promise.all([isAdmin ? listAppUsers() : Promise.resolve([]), employeesApi.list()])
    setUsers(u)
    setEmployees(e)
    return u
  }, [isAdmin])

  useEffect(() => {
    reload().catch(() => {})
    getCurrentUserId().then(setMeId).catch(() => {})
  }, [reload])

  const ctx = useMemo(() => ({ users, meId, today: todayISO() }), [users, meId])

  const api = useMemo(() => {
    const emailOf = (list, id) => list.find((u) => u.id === id)?.email ?? ''
    return {
      ...employeesApi,
      list: async () => {
        const [rows, u] = await Promise.all([employeesApi.list(), isAdmin ? listAppUsers() : Promise.resolve([])])
        setUsers(u)
        setEmployees(rows)
        return rows.map((r) => ({ ...r, login: r.app_user_id ? emailOf(u, r.app_user_id) || 'Linked' : '' }))
      },
    }
  }, [isAdmin])

  const loadExtra = useCallback(async (row) => accessFor(row, isAdmin ? await listAppUsers() : []), [isAdmin])
  const saveExtra = useCallback(
    async (saved, access) => {
      if (!isAdmin || !access) return
      if (!access.app_user_id && !access.linked_id) return
      await saveEmployeeAccess(saved.id, { appUserId: access.app_user_id, role: access.role, isActive: access.is_active === 'true', accessUntil: access.access_until })
      setPrefill(null)
    },
    [isAdmin]
  )

  const sections = [
    EMPLOYEE_SECTION,
    ...(isAdmin
      ? [
          {
            icon: KeyRound, title: '2. App Access', subtitle: 'Login, app role and access end date (admin only)', width: 'full',
            render: ({ extra, setExtra, readOnly, form }) => (
              <AccessFields access={extra ?? emptyAccess()} setAccess={setExtra} readOnly={readOnly} users={users} options={unlinkedUsers(users, employees, extra?.linked_id || (form.id ? employees.find((e) => e.id === form.id)?.app_user_id : null))} />
            ),
          },
        ]
      : []),
  ]

  return (
    <MasterFormScreen
      {...common}
      key={prefill?.key ?? 'employees'}
      title="Employee Master"
      subtitle="Manage Employee Information  |  Shop Floor Workforce"
      recordType="employee"
      codeField="code"
      nameField="name"
      emptyForm={EMPLOYEE_EMPTY}
      initialForm={prefill?.form}
      sections={sections}
      emptyExtra={emptyAccess()}
      initialExtra={prefill?.access}
      loadExtra={loadExtra}
      saveExtra={saveExtra}
      validateExtra={isAdmin ? (cleaned, { extra }) => accessError(extra ?? emptyAccess(), ctx) : undefined}
      saveWarnings={isAdmin ? (cleaned, { extra }) => accessWarnings(cleaned, extra ?? emptyAccess()) : undefined}
      beforeDeactivate={isAdmin ? (form) => deactivateCheck(form, ctx) : undefined}
      listColumns={EMPLOYEE_LIST_COLUMNS}
      searchFields={['code', 'name', 'department', 'designation', 'employee_type', 'login', 'status']}
      api={api}
      renderAfterSections={() =>
        isAdmin ? (
          <UnlinkedLogins
            users={users}
            employees={employees}
            ctx={ctx}
            onSaved={reload}
            onNewEmployee={(u) =>
              setPrefill({
                key: `prefill-${u.id}-${Date.now()}`,
                form: { ...EMPLOYEE_EMPTY, name: u.full_name ?? '', code: u.employee_code ?? '' },
                access: { ...emptyAccess(), app_user_id: u.id, role: u.role, is_active: String(u.is_active), access_until: u.access_until ?? '' },
              })
            }
          />
        ) : null
      }
    />
  )
}
