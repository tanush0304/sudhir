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

// Stand-in for the Production Log screen: crashes on demand (error boundary test).
const crash = vi.hoisted(() => ({ on: false }))
vi.mock('./modules/productionLog/ProductionLogScreen', () => ({
  default: function FakeProductionLog() {
    if (crash.on) throw new Error('boom: grid failed')
    return <h2>Fake production log</h2>
  },
}))

import App from './App'

const SESSION = { user: { id: 'u1', email: 'someone@example.com' } }
const USER = { id: 'u1', full_name: 'Test Admin', employee_code: 'E1', role: 'admin', is_active: true, access_until: null }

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

describe('App shell', () => {
  it('signs in to the Main Menu, then opens a module page beside the sidebar', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Dashboard' }))

    // Sidebar: Home + all seven modules, Dashboard current; user name + role at the bottom.
    const nav = sidebar()
    for (const label of ['Dashboard', 'Masters', 'Production Log', 'Job Work', 'Final Inspection', 'Invoices', 'Complaints']) {
      expect(within(nav).getByRole('button', { name: `Open ${label}` })).toBeTruthy()
    }
    expect(within(nav).getByRole('button', { name: 'Open Dashboard' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Test Admin')).toBeTruthy()

    // Module page: the Dashboard placeholder title.
    expect(screen.getAllByText('Dashboard').length).toBeGreaterThan(1)

    // Sidebar navigation swaps the page.
    fireEvent.click(within(nav).getByRole('button', { name: 'Open Production Log' }))
    expect(await screen.findByText('Fake production log')).toBeTruthy()
  })

  it('a crashing screen shows a readable error, and the sidebar still works', async () => {
    crash.on = true
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Production Log' }))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Production Log could not be shown')).toBeTruthy()
    expect(within(alert).getByText('boom: grid failed')).toBeTruthy()

    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Open Invoices' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText('Invoices').length).toBeGreaterThan(1)
  })

  it('an inactive user gets "No access" and is signed out', async () => {
    getMyAppUser.mockResolvedValue({ ...USER, is_active: false })
    render(<App />)
    expect(await screen.findByText('No access — contact admin')).toBeTruthy()
    expect(auth.signOut).toHaveBeenCalled()
  })
})
