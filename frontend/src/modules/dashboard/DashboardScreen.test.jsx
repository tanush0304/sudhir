// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const v = vi.hoisted(() => ({
  listReportRows: vi.fn(),
  listDcPending: vi.fn(),
  listLotAlerts: vi.fn(),
  listInvoicedByMonth: vi.fn(),
  listRmStock: vi.fn(),
}))
vi.mock('../../data/queries/views', () => v)
vi.mock('../../data/queries/customers', () => ({ customersApi: { list: vi.fn().mockResolvedValue([{ id: 'c1', code: 'C01', name: 'Acme' }]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud', customer_id: 'c1' }]) } }))
vi.mock('../../data/queries/machines', () => ({ machinesApi: { list: vi.fn().mockResolvedValue([{ id: 'm1', code: 'M01', name: 'CNC' }, { id: 'm2', code: 'M02', name: 'VMC' }]) } }))
vi.mock('../../data/queries/vendors', () => ({ vendorsApi: { list: vi.fn().mockResolvedValue([{ id: 'v1', name: 'Platers' }]) } }))
vi.mock('../../data/queries/jobWork', () => ({ listAllRouteSteps: vi.fn().mockResolvedValue([]) }))
vi.mock('../../data/queries/customerSchedules', () => ({ customerSchedulesApi: { list: vi.fn().mockResolvedValue([
  { id: 's1', customer_id: 'c1', product_id: 'p1', month: '2026-12-01', scheduled_qty: 500 },
  { id: 's2', customer_id: 'c1', product_id: 'p1', month: '2026-08-01', scheduled_qty: 100 },
]) } }))
vi.mock('../../utils/dates', () => ({ todayISO: () => '2026-12-04' }))

import DashboardScreen from './DashboardScreen'

beforeEach(() => {
  v.listReportRows.mockResolvedValue({
    internal: [
      { month: '2026-12-01', source: 'MACHINE', machine_id: 'm1', step_no: 1, taken_in: 1000, started: 1000, rejected: 10 },
      { month: '2026-12-01', source: 'MACHINE', machine_id: 'm2', step_no: 2, taken_in: 990, started: 0, rejected: 10 },
    ],
    fi: [{ month: '2026-12-01', inspected: 500, rejected: 5 }],
    vendor: [{ month: '2026-12-01', received: 98, vendor_rejected: 2 }],
    customer: [{ month: '2026-12-01', invoiced: 400, complained: 2 }],
    reasons: [{ source: 'PRODUCTION', machine_id: 'm1', reason: 'Burr', qty: 10 }, { source: 'PRODUCTION', machine_id: 'm2', reason: 'Dent', qty: 10 }],
    downtime: [{ machine_id: 'm1', downtime_min: 60 }, { machine_id: 'm2', downtime_min: 30 }],
  })
  v.listDcPending.mockResolvedValue([{ dispatch_id: 'd1', dc_no: 'DC-0007', dc_date: '2026-11-10', vendor_id: 'v1', product_id: 'p1', customer_id: 'c1', pending: 150, age_days: 24 }])
  v.listLotAlerts.mockResolvedValue([{ product_id: 'p1', customer_id: 'c1', lot_size: 1000, step_no: 2, operation: 'Plating', available: 1100 }])
  v.listInvoicedByMonth.mockResolvedValue([{ customer_id: 'c1', product_id: 'p1', month: '2026-12-01', qty: 400 }])
  v.listRmStock.mockResolvedValue([
    { raw_material_id: 'rm1', rm_code: 'EN8-D50', name: 'EN8 Round 50', uom: 'Kg', opening: 0, received: 100, issued: 80, balance: 20, min_stock: 50, below_min: true, is_active: true },
    { raw_material_id: 'rm2', rm_code: 'SS-H22', name: 'SS Hex 22', uom: 'Kg', opening: 0, received: 100, issued: 0, balance: 100, min_stock: 50, below_min: false, is_active: true },
  ])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const kpi = (id) => screen.getByTestId(id).textContent

describe('DashboardScreen', () => {
  it('defaults to this month and shows KPIs from the view rows', async () => {
    render(<DashboardScreen />)
    await waitFor(() => expect(kpi('kpi-internal-ppm')).toContain('20K')) // 20 / 1000 started = 20,000 (cards compact >= 10,000)
    expect(v.listReportRows).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-31', customerId: '', productId: '' })
    expect(kpi('kpi-fi-ppm')).toContain('10K')
    expect(kpi('kpi-vendor-ppm')).toContain('20K')
    expect(kpi('kpi-customer-ppm')).toContain('5,000')
    expect(kpi('kpi-downtime')).toContain('1 h 30 m')
    expect(screen.getByTestId('kpi-internal-ppm').getAttribute('title')).toMatch(/Machine: 10,050/)
  })

  it('presets reload the range; This FY = Apr–Mar', async () => {
    render(<DashboardScreen />)
    await waitFor(() => expect(v.listReportRows).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'This FY' }))
    await waitFor(() => expect(v.listReportRows).toHaveBeenLastCalledWith({ from: '2026-04-01', to: '2027-03-31', customerId: '', productId: '' }))
  })

  it('machine filter narrows internal / downtime without a reload', async () => {
    render(<DashboardScreen />)
    await waitFor(() => expect(kpi('kpi-downtime')).toContain('1 h 30 m'))
    const calls = v.listReportRows.mock.calls.length
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter by machine' }))
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: /M02/ }))
    await waitFor(() => expect(kpi('kpi-downtime')).toContain('0 h 30 m'))
    expect(kpi('kpi-internal-ppm')).toContain('—') // m2 started nothing
    expect(v.listReportRows.mock.calls.length).toBe(calls)
  })

  it('raw material below minimum: only RMs under min, with the shortfall', async () => {
    render(<DashboardScreen />)
    const low = (await screen.findByTestId('rm-low-stock')).textContent
    expect(low).toContain('EN8-D50')
    expect(low).toContain('30') // 50 min - 20 balance
    expect(low).not.toContain('SS-H22')
  })

  it('pending at vendor, lot alerts and PO status tables', async () => {
    render(<DashboardScreen />)
    const pending = await screen.findByTestId('pending-at-vendor')
    expect(pending.textContent).toContain('DC-0007')
    expect(pending.textContent).toContain('Platers')
    expect(pending.textContent).toContain('150')
    expect(screen.getByTestId('lot-alerts').textContent).toContain('1,100')
    const po = screen.getByTestId('po-status').textContent
    expect(po).toContain('500')
    expect(po).toContain('On track')
    expect(po).not.toContain('Aug') // outside this month
  })
})
