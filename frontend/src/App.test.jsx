// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  signOut: vi.fn().mockResolvedValue({}),
}))
vi.mock('./lib/supabaseClient', () => ({ supabase: { auth } }))

const getMyAppUser = vi.hoisted(() => vi.fn())
vi.mock('./data/queries/appUsers', async (importActual) => ({ ...(await importActual()), getMyAppUser }))

// Stand-in for Production Data Entry: crashes on demand (error boundary test).
const crash = vi.hoisted(() => ({ on: false }))
vi.mock('./modules/productionLog/ProductionLogScreen', () => ({
  default: function FakeProductionLog() {
    if (crash.on) throw new Error('boom: grid failed')
    return <h2>Fake production data entry</h2>
  },
}))

import App from './App'

const SESSION = { user: { id: 'u1', email: 'someone@example.com' } }
const USER = { id: 'u1', full_name: 'Test Admin', employee_code: 'E1', role: 'admin', is_active: true, access_until: null }
vi.mock('./modules/quality/FinalInspectionScreen', () => ({ default: () => <h2>Fake final inspection</h2> }))

const MODULES = ['Masters', 'Customer Orders', 'Production', 'Jobwork', 'Quality', 'Stores', 'Reports & Dashboard']

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: SESSION } })
  getMyAppUser.mockResolvedValue(USER)
  crash.on = false
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const sidebar = () => screen.getByRole('navigation', { name: 'Application modules' })
const tileNames = () => screen.getAllByRole('button', { name: /^Open / }).filter((b) => !sidebar().contains(b)).map((b) => b.getAttribute('aria-label'))

describe('App shell', () => {
  it('Main Menu tiles follow the demo order', async () => {
    render(<App />)
    await screen.findByRole('button', { name: 'Open Masters' })
    expect(screen.getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label'))).toEqual(MODULES.map((m) => `Open ${m}`))
  })

  it('Masters opens a landing page beside the sidebar, with User Management for admin', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Masters' }))
    const nav = sidebar()
    expect(within(nav).getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Open Home', ...MODULES.map((m) => `Open ${m}`)])
    expect(within(nav).getByRole('button', { name: 'Open Masters' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Test Admin')).toBeTruthy()
    expect(tileNames()).toEqual([
      'Open Employee Master', 'Open Shift Master', 'Open Customer Master', 'Open Supplier Master', 'Open Vendor Master', 'Open Job Work Master',
      'Open Machine Master', 'Open Raw Material Master', 'Open Product Master', 'Open Cycle Time Master', 'Open Reasons Master', 'Open User Management',
    ])
  })

  it('Production lands on its tiles; Production Data Entry opens from there', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Production' }))
    expect(tileNames()).toEqual(['Open Production Data Entry', 'Open Manual Operations'])
    fireEvent.click(screen.getByRole('button', { name: 'Open Production Data Entry' }))
    expect(await screen.findByText('Fake production data entry')).toBeTruthy()
  })

  it('Jobwork lands on Despatch / Receipt tiles; Quality opens Final Inspection; Stores lands on RM Receipt / RM Issue / FG Despatch tiles', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Jobwork' }))
    expect(tileNames()).toEqual(['Open Despatch', 'Open Receipt'])
    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Open Quality' }))
    expect(tileNames()).toEqual(['Open Final Inspection', 'Open Customer Complaint'])
    fireEvent.click(screen.getByRole('button', { name: 'Open Final Inspection' }))
    expect(await screen.findByText('Fake final inspection')).toBeTruthy()
    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Open Stores' }))
    expect(tileNames()).toEqual(['Open Raw Material Receipt', 'Open Raw Material Issue', 'Open Finished Goods Despatch'])
  })

  it('User Management is hidden from non-admins', async () => {
    getMyAppUser.mockResolvedValue({ ...USER, role: 'stores' })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Masters' }))
    expect(tileNames()).not.toContain('Open User Management')
    expect(tileNames()).toHaveLength(11)
  })

  it('a crashing screen shows a readable error, and the sidebar still works', async () => {
    crash.on = true
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Production' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open Production Data Entry' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Production Data Entry could not be shown')).toBeTruthy()
    expect(within(alert).getByText('boom: grid failed')).toBeTruthy()
    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Open Reports & Dashboard' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText('Dashboard').length).toBeGreaterThan(0)
  })

  it('an inactive user gets "No access" and is signed out', async () => {
    getMyAppUser.mockResolvedValue({ ...USER, is_active: false })
    render(<App />)
    expect(await screen.findByText('No access — contact admin')).toBeTruthy()
    expect(auth.signOut).toHaveBeenCalled()
  })
})
