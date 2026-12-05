import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, canSeeReorderAlerts, canWrite, visibleSubItems, subItemLabel } from '../utils/constants'
import { landingTiles } from './moduleLandings'
import { SCREENS } from './ModuleScreen'
import { MODULE_THEME } from '../theme/moduleTheme'

const subs = (key) => NAV_ITEMS.find((n) => n.key === key).subItems.map((s) => s.label)

describe('navigation (demo order and naming)', () => {
  it('modules in demo order', () => {
    expect(NAV_ITEMS.map((n) => n.label)).toEqual(['Masters', 'Customer Orders', 'Production', 'Jobwork', 'Quality', 'Stores', 'Reports & Dashboard'])
  })
  it('sub-screens', () => {
    expect(subs('masters')).toEqual(['Employee Master', 'Shift Master', 'Customer Master', 'Supplier Master', 'Vendor Master', 'Job Work Master', 'Machine Master', 'Raw Material Master', 'Product Master', 'Cycle Time Master'])
    expect(subs('customer-order')).toEqual(['Customer PO / Schedule', 'PO Summary'])
    expect(subs('production')).toEqual(['Production Data Entry', 'Manual Operations'])
    expect(subs('job-order')).toEqual(['Despatch', 'Receipt'])
    expect(subs('quality')).toEqual(['Final Inspection', 'Customer Complaint'])
    expect(subs('stores')).toEqual(['Raw Material Receipt', 'Raw Material Issue', 'Finished Goods Despatch'])
    expect(subs('dashboard')).toEqual(['Dashboard', 'RM Re-order Report', 'Approved Supplier & Vendor List'])
  })
  it('every module has a colour and every landing tile an icon', () => {
    for (const m of NAV_ITEMS) {
      expect(MODULE_THEME[m.key]).toBeTruthy()
      for (const t of landingTiles(m.key, 'admin')) expect(t.icon, `${m.key}/${t.key}`).toBeTruthy()
    }
  })
  it('built screens are wired; the rest stay placeholders', () => {
    expect(Object.keys(SCREENS.masters)).toHaveLength(10)
    expect(SCREENS.masters.users).toBeUndefined()
    expect(SCREENS.masters.reasons).toBeUndefined()
    expect(SCREENS.masters['raw-material']).toBeTruthy()
    expect(SCREENS.masters['cycle-time']).toBeTruthy()
    expect(SCREENS.masters.shift && SCREENS.masters.machine).toBeTruthy()
    expect(SCREENS.masters.operations).toBeUndefined()
    expect(Object.keys(SCREENS.production)).toEqual(['production-data-entry', 'manual-operations'])
    expect(Object.keys(SCREENS['customer-order'])).toEqual(['schedule', 'po-summary'])
    expect(Object.keys(SCREENS['job-order'])).toEqual(['dispatch', 'receipt'])
    expect(Object.keys(SCREENS.quality)).toEqual(['inspection', 'complaint'])
    expect(Object.keys(SCREENS.stores)).toEqual(['rm-receipt', 'rm-issue', 'fg-despatch'])
    expect(Object.keys(SCREENS.dashboard)).toEqual(['dashboard', 'rm-reorder', 'approved-parties'])
    expect(subItemLabel('job-order', 'dispatch')).toBe('Despatch')
  })
})

describe('roles', () => {
  const writers = (key) => ['admin', 'data_entry', 'stores', 'quality', 'accounts', 'operator', 'viewer'].filter((r) => canWrite(key, r))
  it('write access per module', () => {
    expect(writers('masters')).toEqual(['admin'])
    expect(writers('customer-order')).toEqual(['admin', 'accounts'])
    expect(writers('production')).toEqual(['admin', 'data_entry', 'operator'])
    expect(writers('job-order')).toEqual(['admin', 'stores'])
    expect(writers('quality')).toEqual(['admin', 'quality'])
    expect(writers('stores')).toEqual(['admin', 'stores', 'accounts'])
    expect(writers('dashboard')).toEqual([])
  })
  it('a sub-screen\'s own writeRoles win: RM receipt / issue = admin, stores; FG Despatch keeps the module\'s', () => {
    const subWriters = (sub) => ['admin', 'data_entry', 'stores', 'quality', 'accounts', 'operator', 'viewer'].filter((r) => canWrite('stores', r, sub))
    expect(subWriters('rm-receipt')).toEqual(['admin', 'stores'])
    expect(subWriters('rm-issue')).toEqual(['admin', 'stores'])
    expect(subWriters('fg-despatch')).toEqual(['admin', 'stores', 'accounts'])
    expect(canWrite('masters', 'stores', 'raw-material')).toBe(false)
    expect(canWrite('masters', 'admin', 'raw-material')).toBe(true)
  })
  it('re-order bell: admin + stores only; the report is read-only for all', () => {
    expect(['admin', 'data_entry', 'stores', 'quality', 'accounts', 'operator', 'viewer'].filter(canSeeReorderAlerts)).toEqual(['admin', 'stores'])
    expect(canWrite('dashboard', 'admin', 'rm-reorder')).toBe(false)
  })
  it('old module keys no longer grant anything', () => {
    expect(canWrite('production-log', 'admin')).toBe(false)
    expect(canWrite('job-work', 'admin')).toBe(false)
  })
  it('viewer sees every screen (User Management is gone: App Access is in Employee Master)', () => {
    expect(visibleSubItems('masters', 'admin').map((s) => s.key)).not.toContain('users')
    for (const m of NAV_ITEMS) expect(visibleSubItems(m.key, 'viewer')).toHaveLength(m.subItems.length)
  })
})
