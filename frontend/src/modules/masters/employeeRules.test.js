import { describe, it, expect } from 'vitest'
import { accessFor, unlinkedUsers, accessError, accessWarnings, deactivateCheck, loginEditError, isEffectiveAdmin } from './employeeRules'

const today = '2026-12-04'
const users = [
  { id: 'me', email: 'me@x.in', full_name: 'Me', role: 'admin', is_active: true, access_until: null },
  { id: 'a2', email: 'a2@x.in', full_name: 'Admin Two', role: 'admin', is_active: true, access_until: null },
  { id: 'op', email: 'op@x.in', full_name: 'Op', role: 'operator', is_active: true, access_until: '2026-12-31' },
  { id: 'new', email: 'new@x.in', full_name: 'New', role: 'viewer', is_active: true, access_until: null },
]
const ctx = { users, meId: 'me', today }
const access = (p) => ({ app_user_id: 'op', linked_id: 'op', role: 'operator', is_active: 'true', access_until: '2026-12-31', ...p })

describe('accessFor / unlinkedUsers', () => {
  it('loads the linked login as form strings', () => {
    expect(accessFor({ app_user_id: 'op' }, users)).toEqual({ app_user_id: 'op', role: 'operator', is_active: 'true', access_until: '2026-12-31', linked_id: 'op' })
    expect(accessFor({ app_user_id: null }, users).app_user_id).toBe('')
  })
  it('unlinked = no employee links them (+ the one on this form)', () => {
    const employees = [{ id: 'e1', app_user_id: 'me' }, { id: 'e2', app_user_id: 'op' }]
    expect(unlinkedUsers(users, employees, null).map((u) => u.id)).toEqual(['a2', 'new'])
    expect(unlinkedUsers(users, employees, 'op').map((u) => u.id)).toEqual(['a2', 'op', 'new'])
  })
})

describe('isEffectiveAdmin', () => {
  it('admin, active, access not past', () => {
    expect(isEffectiveAdmin(users[0], today)).toBe(true)
    expect(isEffectiveAdmin({ ...users[0], access_until: '2026-12-03' }, today)).toBe(false)
    expect(isEffectiveAdmin({ ...users[0], is_active: 'false' }, today)).toBe(false)
  })
})

describe('accessError: self-lockout', () => {
  const mine = (p) => access({ app_user_id: 'me', linked_id: 'me', role: 'admin', is_active: 'true', access_until: '', ...p })
  it('own role / active / past access / unlink are refused', () => {
    expect(accessError(mine({ role: 'viewer' }), ctx).error).toMatch(/own role/)
    expect(accessError(mine({ is_active: 'false' }), ctx).error).toMatch(/deactivate your own login/)
    expect(accessError(mine({ access_until: '2026-12-01' }), ctx).error).toMatch(/own Access Until in the past/)
    expect(accessError(mine({ app_user_id: '' }), ctx).error).toMatch(/unlink your own login/)
    expect(accessError(mine({ app_user_id: 'new' }), ctx).error).toMatch(/unlink your own login/)
  })
  it('own login unchanged (or a future access date) is fine', () => {
    expect(accessError(mine({}), ctx)).toBeNull()
    expect(accessError(mine({ access_until: '2027-03-31' }), ctx)).toBeNull()
  })
})

describe('accessError: last admin', () => {
  const solo = { users: users.filter((u) => u.id !== 'me'), meId: 'me', today }
  const a2 = (p) => access({ app_user_id: 'a2', linked_id: 'a2', role: 'admin', is_active: 'true', access_until: '', ...p })
  it('demote / deactivate / past access of the only admin is refused', () => {
    expect(accessError(a2({ role: 'viewer' }), solo).error).toMatch(/no active admin/)
    expect(accessError(a2({ is_active: 'false' }), solo).error).toMatch(/no active admin/)
    expect(accessError(a2({ access_until: '2026-12-01' }), solo).error).toMatch(/no active admin/)
  })
  it('fine while another admin stays active', () => {
    expect(accessError(a2({ role: 'viewer' }), ctx)).toBeNull()
  })
  it('the unlinked-logins editor runs the same checks', () => {
    expect(loginEditError(users[1], { role: 'viewer', is_active: true, access_until: '' }, solo).error).toMatch(/no active admin/)
    expect(loginEditError(users[0], { role: 'admin', is_active: false, access_until: '' }, ctx).error).toMatch(/deactivate your own login/)
  })
})

describe('accessWarnings', () => {
  it('Contract / Apprentice with an active login and no Access Until', () => {
    expect(accessWarnings({ employee_type: 'Contract' }, access({ access_until: '' }))).toHaveLength(1)
    expect(accessWarnings({ employee_type: 'Apprentice' }, access({ access_until: '' }))).toHaveLength(1)
    expect(accessWarnings({ employee_type: 'Contract' }, access({}))).toEqual([])
    expect(accessWarnings({ employee_type: 'Permanent' }, access({ access_until: '' }))).toEqual([])
    expect(accessWarnings({ employee_type: 'Contract' }, access({ app_user_id: '', access_until: '' }))).toEqual([])
  })
})

describe('deactivateCheck', () => {
  it('no login: nothing to ask', () => expect(deactivateCheck({ app_user_id: null }, ctx)).toBeNull())
  it('login: confirm text names the login', () => expect(deactivateCheck({ app_user_id: 'op' }, ctx).confirm).toMatch(/op@x.in/))
  it('own employee / last admin: refused', () => {
    expect(deactivateCheck({ app_user_id: 'me' }, ctx).error).toMatch(/your own employee/)
    expect(deactivateCheck({ app_user_id: 'a2' }, { users: users.filter((u) => u.id !== 'me'), meId: 'me', today }).error).toMatch(/no active admin/)
  })
})
