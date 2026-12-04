// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  emp: { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() },
  listAppUsers: vi.fn(),
  updateAppUser: vi.fn(),
  saveEmployeeAccess: vi.fn(),
}))
vi.mock('../../data/queries/employees', () => ({ employeesApi: q.emp }))
vi.mock('../../data/queries/appUsers', () => ({
  listAppUsers: q.listAppUsers,
  updateAppUser: q.updateAppUser,
  saveEmployeeAccess: q.saveEmployeeAccess,
  hasAppAccess: (u) => Boolean(u?.is_active),
}))
vi.mock('../../data/queries/currentUser', () => ({ getCurrentUserId: vi.fn().mockResolvedValue('me') }))
vi.mock('../../utils/dates', () => ({ todayISO: () => '2026-12-04' }))

import EmployeeMaster from './EmployeeMaster'

const USERS = [
  { id: 'me', email: 'me@x.in', full_name: 'Me', role: 'admin', is_active: true, access_until: null },
  { id: 'op', email: 'op@x.in', full_name: 'Ravi K', role: 'operator', is_active: true, access_until: null, employee_code: 'E7' },
  { id: 'new', email: 'new@x.in', full_name: 'Newbie', role: 'viewer', is_active: true, access_until: null },
]
const EMPLOYEES = [
  { id: 'e1', code: 'EMP-001', name: 'Me', app_user_id: 'me', is_active: true, status: 'Active' },
  { id: 'e2', code: 'EMP-002', name: 'Ravi', app_user_id: 'op', employee_type: 'Contract', is_active: true, status: 'Active' },
  { id: 'e3', code: 'EMP-003', name: 'Sita', app_user_id: null, is_active: true, status: 'Active' },
]

beforeEach(() => {
  q.emp.list.mockResolvedValue(EMPLOYEES)
  q.emp.create.mockImplementation(async (p) => ({ id: 'e9', ...p, status: 'Active' }))
  q.emp.update.mockImplementation(async (id, p) => ({ ...EMPLOYEES.find((e) => e.id === id), ...p }))
  q.emp.deactivate.mockResolvedValue()
  q.listAppUsers.mockResolvedValue(USERS)
  q.updateAppUser.mockResolvedValue({})
  q.saveEmployeeAccess.mockResolvedValue()
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const common = { pkField: 'id', canWrite: true, exportFilename: 'employee.csv' }
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
// The list shows 2 rows until expanded: search for the row, then open it.
async function openRow(code) {
  fireEvent.change((await screen.findAllByPlaceholderText(/^Search/)).at(-1), { target: { value: code } })
  fireEvent.click(await screen.findByText(code))
}
/** App Access loads after the row click (the login list is fetched). */
const loginLoaded = (id) => waitFor(() => expect(screen.getByLabelText('Login').value).toBe(id))

describe('EmployeeMaster', () => {
  it('lists the demo columns with the linked login', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    const row = (await screen.findByText('EMP-002')).closest('tr')
    expect(row.textContent).toContain('op@x.in')
    expect(row.textContent).toContain('Contract')
  })

  it('non-admin: no App Access section, no Unlinked logins panel', async () => {
    render(<EmployeeMaster common={{ ...common, canWrite: false }} role="viewer" />)
    await screen.findByText('EMP-001')
    expect(screen.queryByText('2. App Access')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Unlinked logins' })).toBeNull()
    expect(q.listAppUsers).not.toHaveBeenCalled()
  })

  it('links an unlinked login and saves role / active / access in one call', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    await openRow('EMP-003')
    await loginLoaded('')
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }))
    const login = screen.getByLabelText('Login')
    expect([...login.options].map((o) => o.textContent)).toEqual(['No login', 'new@x.in – Newbie']) // me / op are linked elsewhere
    fireEvent.change(login, { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('App Role'), { target: { value: 'stores' } })
    save()
    await waitFor(() => expect(q.saveEmployeeAccess).toHaveBeenCalledWith('e3', { appUserId: 'new', role: 'stores', isActive: true, accessUntil: '' }))
  })

  it('blocks changing your own role', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    await openRow('EMP-001')
    await loginLoaded('me')
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }))
    fireEvent.change(screen.getByLabelText('App Role'), { target: { value: 'viewer' } })
    save()
    expect(await screen.findByText(/can't change your own role/)).toBeTruthy()
    expect(q.saveEmployeeAccess).not.toHaveBeenCalled()
  })

  it('Contract with a login and no Access Until: Save anyway', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    await openRow('EMP-002')
    await loginLoaded('op')
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }))
    save()
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toMatch(/Contract staff with a login and no Access Until/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.saveEmployeeAccess).toHaveBeenCalledWith('e2', { appUserId: 'op', role: 'operator', isActive: true, accessUntil: '' }))
  })

  it('deactivating an employee with a login asks first; your own is refused', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    await openRow('EMP-002')
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toMatch(/also deactivates the login op@x.in/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(q.emp.deactivate).toHaveBeenCalledWith('e2', false))
    await openRow('EMP-001')
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText(/can't deactivate your own employee/)).toBeTruthy()
  })

  it('Unlinked logins: edit a login, or start a new employee from it', async () => {
    render(<EmployeeMaster common={common} role="admin" />)
    const panel = await screen.findByRole('region', { name: 'Unlinked logins' })
    await waitFor(() => expect(panel.textContent).toContain('new@x.in'))
    expect(panel.textContent).not.toContain('op@x.in')
    fireEvent.change(within(panel).getByLabelText('Role of new@x.in'), { target: { value: 'quality' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(q.updateAppUser).toHaveBeenCalledWith('new', { role: 'quality', is_active: true, access_until: null }))
    fireEvent.click(within(panel).getByRole('button', { name: 'New employee from this login' }))
    await waitFor(() => expect(screen.getByLabelText('Login').value).toBe('new'))
    expect(document.querySelector('[data-field="name"] input').value).toBe('Newbie')
  })
})
