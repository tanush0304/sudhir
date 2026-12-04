// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listDispatches: vi.fn(),
  listReceipts: vi.fn(),
  listAllRouteSteps: vi.fn(),
  insertDispatch: vi.fn(),
  updateDispatch: vi.fn(),
  insertReceipt: vi.fn(),
  updateReceipt: vi.fn(),
}))
vi.mock('../../data/queries/jobWork', () => q)
// sql/013 views, matching the fixtures below: step 1 = pre-route 1300 good - 200 sent.
const views = vi.hoisted(() => ({
  listStageStock: vi.fn(),
  listDcPending: vi.fn(),
  listLotAlerts: vi.fn(),
  listFirstProduction: vi.fn(),
}))
vi.mock('../../data/queries/views', () => views)
vi.mock('../../data/queries/currentUser', () => ({ getCurrentUserId: vi.fn().mockResolvedValue('user-1') }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([
  { id: 'p1', part_no: 'PART-001', name: 'Stud', lot_size: 1000, is_active: true },
  { id: 'p2', part_no: 'PART-003', name: 'Hollow bolt', lot_size: null, is_active: true },
]) } }))
vi.mock('../../data/queries/vendors', () => ({ vendorsApi: { list: vi.fn().mockResolvedValue([{ id: 'v1', name: 'Plating Works', is_active: true }]) } }))
vi.mock('../../utils/exportUtils', () => ({ exportToCsv: vi.fn(), exportToPdf: vi.fn() }))

import JobWorkModule from './JobWorkModule'
import { exportToCsv } from '../../utils/exportUtils'

beforeEach(() => {
  q.listAllRouteSteps.mockResolvedValue([{ id: 's1', product_id: 'p1', step_no: 1, step_type: 'JOBWORK', operation: 'Plating', default_vendor_id: 'v1' }])
  views.listStageStock.mockResolvedValue([{ product_id: 'p1', step_no: 1, step_type: 'JOBWORK', operation: 'Plating', pos: 1, is_last: true, taken_in: 200, good_out: 50, inflow: 1300, available: 1100 }])
  views.listDcPending.mockResolvedValue([{ dispatch_id: 'd1', dc_no: 'DC-0007', qty: 200, received: 50, vendor_rejected: 0, pending: 150 }])
  views.listLotAlerts.mockResolvedValue([{ product_id: 'p1', lot_size: 1000, step_no: 1, operation: 'Plating', available: 1100 }])
  views.listFirstProduction.mockResolvedValue([{ product_id: 'p1', first_entry_date: '2026-11-01' }])
  q.listDispatches.mockResolvedValue([{ id: 'd1', dc_no: 'DC-0007', dc_date: '2026-11-10', product_id: 'p1', step_no: 1, vendor_id: 'v1', qty: 200, prod_from: '2026-11-01', prod_to: '2026-11-09' }])
  q.listReceipts.mockResolvedValue([{ id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-12', received_qty: 50, vendor_reject_qty: 0 }])
  q.insertDispatch.mockImplementation(async (p) => ({ id: 'd2', ...p }))
  q.insertReceipt.mockImplementation(async (p) => ({ id: 'r2', ...p }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const field = (label) => screen.getAllByText(label).map((el) => el.closest('label')?.querySelector('input')).find(Boolean)
async function pick(label, optionText) {
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(optionText) }))
}

describe('Jobwork > Despatch', () => {
  it('shows the lot alert and fills a DC from it (step, vendor, range, next DC no, available)', async () => {
    render(<JobWorkModule role="stores" />)
    const alerts = await screen.findByRole('region', { name: 'Lot alerts' })
    // available step 1 = 1300 - 200 sent = 1100 >= lot 1000
    expect(within(alerts).getByText(/available 1,100/)).toBeTruthy()
    fireEvent.click(within(alerts).getByRole('button', { name: 'Prepare DC' }))
    expect(field('DC No').value).toBe('DC-0008')
    expect(field('Prod From').value).toBe('2026-11-10')
    expect(screen.getByText('1,100')).toBeTruthy()
    fireEvent.change(field('Qty'), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(q.insertDispatch).toHaveBeenCalledTimes(1))
    expect(q.insertDispatch.mock.calls[0][0]).toMatchObject({ dc_no: 'DC-0008', product_id: 'p1', step_no: 1, vendor_id: 'v1', qty: 500, prod_from: '2026-11-10' })
    expect(q.insertDispatch.mock.calls[0][1]).toBe('user-1')
  })

  it('warns (and waits) when qty is more than available', async () => {
    render(<JobWorkModule role="admin" />)
    fireEvent.click(within(await screen.findByRole('region', { name: 'Lot alerts' })).getByRole('button', { name: 'Prepare DC' }))
    fireEvent.change(field('Qty'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/more than available to send \(1100\)/)).toBeTruthy()
    expect(q.insertDispatch).not.toHaveBeenCalled()
  })

  it('exports the filtered list to Excel', async () => {
    render(<JobWorkModule role="viewer" />)
    await screen.findByRole('region', { name: 'Lot alerts' })
    fireEvent.click(screen.getByRole('button', { name: /Print/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Excel/ }))
    expect(exportToCsv).toHaveBeenCalledWith(expect.any(Array), [expect.objectContaining({ dc_no: 'DC-0007', pending: 150, status: 'Partially Received' })], 'outward_dcs.csv')
  })

  it('is read-only without write access', async () => {
    render(<JobWorkModule role="quality" />)
    await screen.findByRole('region', { name: 'Lot alerts' })
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Prepare DC' })).toBeNull()
    expect(field('DC No').disabled).toBe(true)
  })
})

describe('Jobwork > Receipt', () => {
  it('lists the open DC as pending and blocks over-receipt', async () => {
    render(<JobWorkModule role="stores" screen="receipt" />)
    expect(await screen.findByText('Pending at vendor (1)')).toBeTruthy()
    await pick('Outward DC', 'DC-0007')
    fireEvent.change(field('Receipt Date'), { target: { value: '2026-11-15' } })
    fireEvent.change(field('Received Qty (good)'), { target: { value: '151' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText(/more than pending at the vendor \(150\)/)).toBeTruthy()
    expect(q.insertReceipt).not.toHaveBeenCalled()
  })

  it('saves a partial receipt with created_by', async () => {
    render(<JobWorkModule role="stores" screen="receipt" />)
    await screen.findByText('Pending at vendor (1)')
    await pick('Outward DC', 'DC-0007')
    fireEvent.change(field('Receipt Date'), { target: { value: '2026-11-15' } })
    fireEvent.change(field('Received Qty (good)'), { target: { value: '100' } })
    fireEvent.change(field('Vendor Rejects'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(q.insertReceipt).toHaveBeenCalledWith(expect.objectContaining({ dispatch_id: 'd1', received_qty: 100, vendor_reject_qty: 5 }), 'user-1'))
  })

  it('blocked save, then valid save: the form stays editable and is checked again', async () => {
    render(<JobWorkModule role="stores" screen="receipt" />)
    await screen.findByText('Pending at vendor (1)')
    await pick('Outward DC', 'DC-0007')
    fireEvent.change(field('Received Qty (good)'), { target: { value: '150' } })
    fireEvent.change(field('Vendor Rejects'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('Received + rejects (160) is more than pending at the vendor (150).')).toBeTruthy()
    expect(q.insertReceipt).not.toHaveBeenCalled()
    expect(field('Received Qty (good)').disabled).toBe(false)

    // a browser sends 'input' events (not 'change') while typing
    fireEvent.input(field('Received Qty (good)'), { target: { value: '140' } })
    expect(field('Received Qty (good)').value).toBe('140')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(q.insertReceipt).toHaveBeenCalledWith(expect.objectContaining({ dispatch_id: 'd1', received_qty: 140, vendor_reject_qty: 10 }), 'user-1'))
    expect(await screen.findByText('Receipt against DC DC-0007 saved.')).toBeTruthy()
    expect(screen.queryByText(/more than pending at the vendor/)).toBeNull()
  })
})

describe('Jobwork screens', () => {
  it('Despatch and Receipt are separate screens with their own titles', async () => {
    render(<JobWorkModule role="stores" screen="receipt" />)
    expect(await screen.findByText('Pending at vendor (1)')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Lot alerts' })).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
  })
})
