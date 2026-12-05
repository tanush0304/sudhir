// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listLogsForShift: vi.fn(),
  insertLog: vi.fn(),
  updateLog: vi.fn(),
}))
vi.mock('../../data/queries/productionLogs', () => q)
vi.mock('../../data/queries/currentUser', () => ({ getCurrentUserId: vi.fn().mockResolvedValue('user-1') }))
vi.mock('../../data/queries/machines', () => ({ machinesApi: { list: vi.fn().mockResolvedValue([
  { id: 'm1', code: 'CNC-03', default_product_id: 'p1', is_active: true },
  { id: 'm2', code: 'CNC-06', default_product_id: 'p1', is_active: true },
]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud' }, { id: 'p2', part_no: 'PART-002', name: 'Pin' }]) } }))
// Cycle time only for PART-001 on CNC-03 (m1); none on CNC-06 (m2).
vi.mock('../../data/queries/cycleTimes', () => ({
  cycleTimesApi: { list: vi.fn().mockResolvedValue([{ id: 'c1', product_id: 'p1', machine_id: 'm1', cycle_time_min: 0.75, is_active: true }]) },
}))
// Route of PART-001: 1 Turning (default CNC-03) -> 2 Milling (default CNC-06).
vi.mock('../../data/queries/jobWork', () => ({
  listAllRouteSteps: vi.fn().mockResolvedValue([
    { id: 'rs1', product_id: 'p1', step_no: 1, step_type: 'MACHINE', operation: 'Turning', default_machine_id: 'm1' },
    { id: 'rs2', product_id: 'p1', step_no: 2, step_type: 'MACHINE', operation: 'Milling', default_machine_id: 'm2' },
  ]),
  // 100,000 good pieces out of step 1 so far (other dates)
  listProductionForStock: vi.fn().mockResolvedValue([{ id: 'old', product_id: 'p1', step_no: 1, produced_qty: 100000, rejected_qty: 0 }]),
  listManualForStock: vi.fn().mockResolvedValue([]),
  listDispatches: vi.fn().mockResolvedValue([]),
  listReceipts: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../data/queries/shifts', () => ({ shiftsApi: { list: vi.fn().mockResolvedValue([
  { id: 's2', name: 'Night', start_time: '20:00:00', regular_hours: 10 },
  { id: 's1', name: 'Day', start_time: '08:00:00', regular_hours: 8 },
]) } }))
vi.mock('../../data/queries/employees', () => ({ employeesApi: { list: vi.fn().mockResolvedValue([{ id: 'e1', code: 'E01', name: 'Ravi' }]) } }))
vi.mock('../../data/queries/reasons', () => ({ reasonsApi: { list: vi.fn().mockResolvedValue([{ id: 'r1', reason_type: 'DOWNTIME', reason: 'Breakdown' }]) }, findOrCreateReason: vi.fn(async (name, type) => ({ id: 'new-reason', reason_type: type, reason: name, is_active: true })), withReason: (rows, r) => [...rows.filter((x) => x.id !== r.id), r] }))

import ProductionLogScreen from './ProductionLogScreen'
import * as jw from '../../data/queries/jobWork'
import * as reasonsQ from '../../data/queries/reasons'

beforeEach(() => {
  q.listLogsForShift.mockResolvedValue([])
  q.insertLog.mockImplementation(async (payload) => ({ id: `new-${payload.machine_id}`, ...payload }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const producedInputs = () => screen.getAllByLabelText('Produced')

describe('ProductionLogScreen', () => {
  it('admin adds a downtime reason from the row (type DOWNTIME) and it is picked', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs().length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByRole('button', { name: 'Add new downtime reason' })[0])
    fireEvent.change(screen.getByLabelText('New Downtime reason'), { target: { value: ' Tool  change ' } })
    fireEvent.keyDown(screen.getByLabelText('New Downtime reason'), { key: 'Enter' })
    await waitFor(() => expect(reasonsQ.findOrCreateReason).toHaveBeenCalledWith('Tool change', 'DOWNTIME', expect.any(Array)))
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Downtime reason' })[0].value).toBe('Tool change'))
  })

  it('only admin sees + Add new on reasons', async () => {
    render(<ProductionLogScreen role="data_entry" />)
    await waitFor(() => expect(producedInputs().length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: 'Add new rejection reason' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add new downtime reason' })).toBeNull()
  })

  it('saves only filled rows, with entered_by on insert', async () => {
    render(<ProductionLogScreen role="data_entry" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(producedInputs()[0], { target: { value: '400' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledTimes(1))
    expect(q.insertLog.mock.calls[0][0]).toMatchObject({ shift_id: 's1', machine_id: 'm1', product_id: 'p1', step_no: 1, produced_qty: 400, shift_hours: 8 })
    expect(q.listLogsForShift).toHaveBeenCalledWith(expect.any(String), 's1', { includeUnassigned: true })
    expect(q.insertLog.mock.calls[0][1]).toBe('user-1')
    expect(await screen.findByText(/1 row\(s\) saved/)).toBeTruthy()
    // the other machine is listed as missing
    expect(within(screen.getByRole('region', { name: 'Missing entries' })).getByText(/CNC-06/)).toBeTruthy()
  })

  it('blocks save and marks the row when a reason is missing', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(screen.getAllByLabelText('Downtime min')[0], { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    expect(await screen.findByText(/Downtime reason is required/)).toBeTruthy()
    expect(q.insertLog).not.toHaveBeenCalled()
  })

  it('asks to confirm warnings before saving', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(producedInputs()[0], { target: { value: '5000' } }) // capacity at 45 s = 640
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/more than capacity \(640\)/)).toBeTruthy()
    expect(q.insertLog).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledTimes(1))
  })

  it('no capacity warning on a machine without a cycle time for the product', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(producedInputs()[1], { target: { value: '5000' } }) // CNC-06: no cycle time
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a per-row failure from the DB', async () => {
    q.insertLog.mockRejectedValueOnce({ code: '23505', message: 'duplicate key value violates unique constraint "x"', details: 'Key (entry_date, shift_id, machine_id, product_id)=(2026-12-02, s1, m1, p1) already exists.' })
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(producedInputs()[0], { target: { value: '10' } })
    fireEvent.change(producedInputs()[1], { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    expect(await screen.findByText(/1 row\(s\) saved, 1 failed/)).toBeTruthy()
    expect(screen.getAllByRole('alert').some((el) => /already has a row for this product on this date and shift/.test(el.textContent))).toBe(true)
  })

  it('loads saved entries and updates them by id', async () => {
    q.listLogsForShift.mockResolvedValue([{ id: 'l1', machine_id: 'm1', product_id: 'p1', shift_hours: 8, lunch_min: 30, produced_qty: 100, rejected_qty: 0, downtime_min: 0 }])
    q.updateLog.mockImplementation(async (id, payload) => ({ id, ...payload }))
    render(<ProductionLogScreen role="operator" />)
    await waitFor(() => expect(producedInputs()[0].value).toBe('100'))
    fireEvent.change(producedInputs()[0], { target: { value: '120' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.updateLog).toHaveBeenCalledWith('l1', expect.objectContaining({ produced_qty: 120 })))
    expect(q.insertLog).not.toHaveBeenCalled()
  })

  it('Add product adds a changeover row for the same machine', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: /Add product/ })[0])
    expect(producedInputs()).toHaveLength(3)
    expect(screen.getByText(/changeover/)).toBeTruthy()
  })

  it('switching shift reloads that shift with its regular hours', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    expect(screen.getByLabelText('Shift').value).toBe('s1')
    fireEvent.change(screen.getByLabelText('Shift'), { target: { value: 's2' } })
    await waitFor(() => expect(q.listLogsForShift).toHaveBeenLastCalledWith(expect.any(String), 's2', { includeUnassigned: false }))
    await waitFor(() => expect(screen.getAllByLabelText('Shift hours')[0].value).toBe('10'))
  })

  it('same operator on two machines: warning, Save anyway saves both', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    for (const i of [0, 1]) {
      fireEvent.click(screen.getAllByRole('combobox', { name: 'Operator' })[i])
      fireEvent.click(await screen.findByRole('option', { name: /Ravi/ }))
      fireEvent.change(producedInputs()[i], { target: { value: '10' } })
    }
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Ravi is already on CNC-06 this shift/)).toBeTruthy()
    expect(within(dialog).getByText(/Ravi is already on CNC-03 this shift/)).toBeTruthy()
    expect(q.insertLog).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledTimes(2))
  })

  it('same operator on a changeover row of the same machine: no warning', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: /Add product/ })[0])
    const pickOp = async (i) => {
      fireEvent.click(screen.getAllByRole('combobox', { name: 'Operator' })[i])
      fireEvent.click(await screen.findByRole('option', { name: /Ravi/ }))
    }
    await pickOp(0)
    await pickOp(1)
    fireEvent.click(screen.getAllByRole('combobox', { name: 'Product' })[1])
    fireEvent.click(await screen.findByRole('option', { name: /PART-002/ }))
    fireEvent.change(producedInputs()[0], { target: { value: '10' } })
    fireEvent.change(producedInputs()[1], { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    // PART-002 isn't CNC-03's default product, so that warning shows -- but no operator warning
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/differs from the machine's default/)).toBeTruthy()
    expect(within(dialog).queryByText(/is already on/)).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledTimes(2))
  })

  it('step is pre-filled from the route (machine default) and warns above available at that step', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    expect(screen.getAllByLabelText('Step').map((el) => el.value)).toEqual(['1', '2'])
    fireEvent.change(screen.getAllByLabelText('Shift hours')[1], { target: { value: '24' } })
    fireEvent.change(producedInputs()[1], { target: { value: '100001' } }) // step 2 on CNC-06: available 100,000
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Produced at step 2 \(100001\) is more than available at that step \(100000\)/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.insertLog).toHaveBeenCalledWith(expect.objectContaining({ machine_id: 'm2', step_no: 2 }), 'user-1'))
  })

  it('step must be one of the product machine steps', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    fireEvent.change(screen.getAllByLabelText('Step')[0], { target: { value: '' } })
    fireEvent.change(producedInputs()[0], { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    expect(await screen.findByText(/Step is required/)).toBeTruthy()
    expect(q.insertLog).not.toHaveBeenCalled()
  })

  it('is read-only without write access', async () => {
    render(<ProductionLogScreen role="viewer" />)
    await waitFor(() => expect(producedInputs()).toHaveLength(2))
    expect(screen.queryByRole('button', { name: /Save all/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Add product/ })).toBeNull()
    expect(producedInputs()[0].disabled).toBe(true)
  })

  it('shows Loading for a new date and ignores a stale (older) response', async () => {
    render(<ProductionLogScreen role="admin" />)
    await waitFor(() => expect(producedInputs().length).toBeGreaterThan(0))
    let resolveA
    let resolveB
    q.listLogsForShift.mockImplementationOnce(() => new Promise((r) => { resolveA = r }))
    q.listLogsForShift.mockImplementationOnce(() => new Promise((r) => { resolveB = r }))
    fireEvent.change(screen.getByLabelText('Entry date'), { target: { value: '2020-01-01' } })
    // old rows are gone at once; no summary, Save disabled
    expect(screen.getByText('Loading...')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Day summary' })).toBeNull()
    expect(screen.getByRole('button', { name: /Save all/ }).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Entry date'), { target: { value: '2020-01-02' } })
    resolveB([{ id: 'b', machine_id: 'm1', product_id: 'p1', shift_hours: 8, produced_qty: 222, rejected_qty: 0, downtime_min: 0 }])
    await waitFor(() => expect(producedInputs()[0].value).toBe('222'))
    expect(screen.getByRole('region', { name: 'Day summary' }).textContent).toContain('2020-01-02')
    resolveA([{ id: 'a', machine_id: 'm1', product_id: 'p1', shift_hours: 8, produced_qty: 999, rejected_qty: 0, downtime_min: 0 }]) // the 01-01 answer arrives late: dropped
    await new Promise((r) => setTimeout(r, 20))
    expect(producedInputs()[0].value).toBe('222')
    expect(screen.queryByText('Loading...')).toBeNull()
  })

  it('edit saved row above available: warns, available excludes its own saved qty', async () => {
    // 100,000 out of step 1; a saved 50,000 at step 2 on CNC-06 (this grid)
    const saved = { id: 'l2', machine_id: 'm2', product_id: 'p1', step_no: 2, shift_hours: 8, produced_qty: 50000, rejected_qty: 0, downtime_min: 0 }
    jw.listProductionForStock.mockResolvedValueOnce([{ id: 'old', product_id: 'p1', step_no: 1, produced_qty: 100000, rejected_qty: 0 }, saved])
    q.listLogsForShift.mockResolvedValue([saved])
    q.updateLog.mockImplementation(async (id, payload) => ({ id, ...payload }))
    render(<ProductionLogScreen role="admin" />)
    const row = () => screen.getAllByLabelText('Produced').find((i) => i.value !== '')
    await waitFor(() => expect(row().value).toBe('50000'))
    // 90,000 fits: available is 100,000, not 100,000 - 50,000
    fireEvent.change(row(), { target: { value: '90000' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.updateLog).toHaveBeenCalledWith('l2', expect.objectContaining({ produced_qty: 90000, step_no: 2 })))
    expect(screen.queryByRole('dialog')).toBeNull()
    // saved row keeps its step, and a later edit above available still warns
    expect(screen.getAllByLabelText('Step', { exact: true })[1].value).toBe('2')
    fireEvent.change(row(), { target: { value: '100001' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Produced at step 2 \(100001\) is more than available at that step \(100000\)/)).toBeTruthy()
  })
})
