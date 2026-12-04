// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listManualOpsFor: vi.fn(),
  insertManualOp: vi.fn(),
  updateManualOp: vi.fn(),
}))
vi.mock('../../data/queries/manualOperationLogs', () => q)
vi.mock('../../data/queries/currentUser', () => ({ getCurrentUserId: vi.fn().mockResolvedValue('user-1') }))
// Route of PART-001: 1 Turning (MACHINE) -> 2 Deburring (MANUAL) -> 3 Marking (MANUAL).
vi.mock('../../data/queries/jobWork', () => ({
  listAllRouteSteps: vi.fn().mockResolvedValue([
    { id: 'rs1', product_id: 'p1', step_no: 1, step_type: 'MACHINE', operation: 'Turning' },
    { id: 'rs2', product_id: 'p1', step_no: 2, step_type: 'MANUAL', operation: 'Deburring' },
    { id: 'rs3', product_id: 'p1', step_no: 3, step_type: 'MANUAL', operation: 'Marking' },
  ]),
  listProductionForStock: vi.fn().mockResolvedValue([{ id: 'pl', product_id: 'p1', step_no: 1, produced_qty: 1000, rejected_qty: 0 }]),
  listManualForStock: vi.fn().mockResolvedValue([]),
  listDispatches: vi.fn().mockResolvedValue([]),
  listReceipts: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../data/queries/shifts', () => ({ shiftsApi: { list: vi.fn().mockResolvedValue([
  { id: 's1', name: 'Day', start_time: '08:00:00', regular_hours: 8 },
  { id: 's2', name: 'Night', start_time: '20:00:00', regular_hours: 8 },
]) } }))
vi.mock('../../data/queries/employees', () => ({ employeesApi: { list: vi.fn().mockResolvedValue([{ id: 'e1', code: 'E01', name: 'Ravi' }]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud' }]) } }))
vi.mock('../../data/queries/operations', () => ({ operationsApi: { list: vi.fn().mockResolvedValue([{ id: 'o1', name: 'Deburring' }, { id: 'o2', name: 'Marking' }]) } }))
vi.mock('../../data/queries/reasons', () => ({ reasonsApi: { list: vi.fn().mockResolvedValue([{ id: 'r1', reason_type: 'REJECTION', reason: 'Burr' }]) }, findOrCreateReason: vi.fn(async (name, type) => ({ id: 'new-reason', reason_type: type, reason: name, is_active: true })), withReason: (rows, r) => [...rows.filter((x) => x.id !== r.id), r] }))

import ManualOperationsScreen from './ManualOperationsScreen'
import * as jw from '../../data/queries/jobWork'
import * as reasonsQ from '../../data/queries/reasons'

beforeEach(() => {
  q.listManualOpsFor.mockResolvedValue([])
  q.insertManualOp.mockImplementation(async (payload) => ({ id: 'new-1', ...payload }))
  q.updateManualOp.mockImplementation(async (id, payload) => ({ id, ...payload }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function pick(label, optionText, index = 0) {
  fireEvent.click(screen.getAllByRole('combobox', { name: label })[index])
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: new RegExp(optionText) }))
}

const ready = () => waitFor(() => expect(screen.getAllByLabelText('Qty done').length).toBeGreaterThan(0))

describe('ManualOperationsScreen', () => {
  it('admin adds a rejection reason from the row (type REJECTION); operator cannot', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await ready()
    fireEvent.click(screen.getAllByRole('button', { name: 'Add new rejection reason' })[0])
    fireEvent.change(screen.getByLabelText('New Rejection reason'), { target: { value: 'Chip' } })
    fireEvent.keyDown(screen.getByLabelText('New Rejection reason'), { key: 'Enter' })
    await waitFor(() => expect(reasonsQ.findOrCreateReason).toHaveBeenCalledWith('Chip', 'REJECTION', expect.any(Array)))
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Rejection reason' })[0].value).toBe('Chip'))
    cleanup()
    render(<ManualOperationsScreen role="operator" />)
    await ready()
    expect(screen.queryByRole('button', { name: 'Add new rejection reason' })).toBeNull()
  })

  it('fills the part name, saves the row for date + shift with entered_by', async () => {
    render(<ManualOperationsScreen role="operator" />)
    await ready()
    expect(q.listManualOpsFor).toHaveBeenCalledWith(expect.any(String), 's1')
    await pick('Employee', 'Ravi')
    await pick('Part No', 'PART-001')
    expect(screen.getByTestId('part-name').textContent).toBe('Stud')
    await pick('Operation', 'Deburring')
    fireEvent.change(screen.getByLabelText('Qty done'), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.insertManualOp).toHaveBeenCalledTimes(1))
    expect(q.insertManualOp.mock.calls[0][0]).toMatchObject({ shift_id: 's1', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', step_no: 2, qty_done: 250 })
    expect(q.insertManualOp.mock.calls[0][1]).toBe('user-1')
    expect(await screen.findByText(/1 row\(s\) saved/)).toBeTruthy()
  })

  it('skips empty rows and blocks a rejected row without a reason', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await ready()
    fireEvent.click(screen.getByRole('button', { name: /Add row/ }))
    expect(screen.getAllByLabelText('Qty done')).toHaveLength(2)
    await pick('Employee', 'Ravi')
    await pick('Part No', 'PART-001')
    await pick('Operation', 'Marking')
    fireEvent.change(screen.getAllByLabelText('Rejected')[0], { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    expect(await screen.findByText(/Rejection reason is required/)).toBeTruthy()
    expect(screen.getAllByText(/^✕ /)).toHaveLength(1) // the empty second row is not checked
    expect(q.insertManualOp).not.toHaveBeenCalled()
  })

  it('loads saved rows for editing, updates by id and shows the summary', async () => {
    q.listManualOpsFor.mockResolvedValue([
      { id: 'a', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', qty_done: 100, rejected_qty: 2, rejection_reason_id: 'r1', hours: 4 },
      { id: 'b', employee_id: 'e1', product_id: 'p1', operation_id: 'o2', qty_done: 40, rejected_qty: 0, hours: null },
    ])
    render(<ManualOperationsScreen role="data_entry" />)
    await waitFor(() => expect(screen.getAllByLabelText('Qty done')[0].value).toBe('100'))
    const summary = screen.getByRole('region', { name: 'Day summary' })
    expect(within(summary).getByText('140')).toBeTruthy()
    expect(within(summary).getByText('Deburring')).toBeTruthy()
    fireEvent.change(screen.getAllByLabelText('Qty done')[1], { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.updateManualOp).toHaveBeenCalledTimes(2))
    expect(q.updateManualOp).toHaveBeenCalledWith('b', expect.objectContaining({ qty_done: 45 }))
    expect(q.insertManualOp).not.toHaveBeenCalled()
  })

  it('step follows the operation; qty above available at the step warns', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await ready()
    await pick('Employee', 'Ravi')
    await pick('Part No', 'PART-001')
    await pick('Operation', 'Marking')
    expect(screen.getByLabelText('Step').value).toBe('3')
    fireEvent.change(screen.getByLabelText('Qty done'), { target: { value: '10' } }) // nothing deburred yet
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Qty done at step 3 \(10\) is more than available at that step \(0\)/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(q.insertManualOp).toHaveBeenCalledWith(expect.objectContaining({ step_no: 3 }), 'user-1'))
  })

  it('switching shift reloads that shift', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await ready()
    fireEvent.change(screen.getByLabelText('Shift'), { target: { value: 's2' } })
    await waitFor(() => expect(q.listManualOpsFor).toHaveBeenLastCalledWith(expect.any(String), 's2'))
  })

  it('is read-only without write access', async () => {
    render(<ManualOperationsScreen role="viewer" />)
    await ready()
    expect(screen.queryByRole('button', { name: /Save all/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Add row/ })).toBeNull()
    expect(screen.getByLabelText('Qty done').disabled).toBe(true)
  })

  it('shows Loading for a new date and ignores a stale (older) response', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await waitFor(() => expect(screen.getAllByLabelText('Qty done').length).toBeGreaterThan(0))
    let resolveA
    let resolveB
    q.listManualOpsFor.mockImplementationOnce(() => new Promise((r) => { resolveA = r }))
    q.listManualOpsFor.mockImplementationOnce(() => new Promise((r) => { resolveB = r }))
    fireEvent.change(screen.getByLabelText('Entry date'), { target: { value: '2020-01-01' } })
    // old rows are gone at once; no summary, Save disabled
    expect(screen.getByText('Loading...')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Day summary' })).toBeNull()
    expect(screen.getByRole('button', { name: /Save all/ }).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Entry date'), { target: { value: '2020-01-02' } })
    resolveB([{ id: 'b', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', qty_done: 222, rejected_qty: 0 }])
    await waitFor(() => expect(screen.getAllByLabelText('Qty done')[0].value).toBe('222'))
    expect(screen.getByRole('region', { name: 'Day summary' }).textContent).toContain('2020-01-02')
    resolveA([{ id: 'a', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', qty_done: 999, rejected_qty: 0 }]) // the 01-01 answer arrives late: dropped
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getAllByLabelText('Qty done')[0].value).toBe('222')
    expect(screen.queryByText('Loading...')).toBeNull()
  })

  it('edit saved row above available: warns, available excludes its own saved qty', async () => {
    // 1000 out of step 1; this grid's saved 800 at step 2 is also in the stock list
    const saved = { id: 'a', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', step_no: 2, qty_done: 800, rejected_qty: 0 }
    jw.listManualForStock.mockResolvedValueOnce([saved])
    q.listManualOpsFor.mockResolvedValue([saved])
    render(<ManualOperationsScreen role="admin" />)
    await waitFor(() => expect(screen.getByLabelText('Qty done').value).toBe('800'))
    fireEvent.change(screen.getByLabelText('Qty done'), { target: { value: '1200' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Qty done at step 2 \(1200\) is more than available at that step \(1000\)/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Go back' }))
    expect(q.updateManualOp).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Qty done'), { target: { value: '950' } }) // fits once its own 800 is left out
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    await waitFor(() => expect(q.updateManualOp).toHaveBeenCalledWith('a', expect.objectContaining({ qty_done: 950, step_no: 2 })))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a just-saved row keeps its step, so editing it again is checked (not blocked)', async () => {
    render(<ManualOperationsScreen role="admin" />)
    await ready()
    await pick('Employee', 'Ravi')
    await pick('Part No', 'PART-001')
    await pick('Operation', 'Deburring')
    fireEvent.change(screen.getByLabelText('Qty done'), { target: { value: '800' } })
    fireEvent.click(screen.getByRole('button', { name: /Save all/ }))
    expect(await screen.findByText(/1 row\(s\) saved/)).toBeTruthy()
    expect(screen.getByLabelText('Step', { exact: true }).value).toBe('2')
  })
})
