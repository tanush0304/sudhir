// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listInspections: vi.fn(),
  listInspectionRejections: vi.fn(),
  createInspection: vi.fn(),
}))
vi.mock('../../data/queries/finalInspection', () => q)
// p1: job-work (steps 1, 2); p2: in-house.
vi.mock('../../data/queries/jobWork', () => ({
  listAllRouteSteps: vi.fn().mockResolvedValue([{ product_id: 'p1', step_no: 1, step_type: 'JOBWORK', operation: 'Plating' }, { product_id: 'p1', step_no: 2, step_type: 'JOBWORK', operation: 'Passivation' }]),
  listDispatches: vi.fn().mockResolvedValue([
    { id: 'd1', dc_no: 'DC-0001', dc_date: '2026-11-20', vendor_id: 'v1', product_id: 'p1', step_no: 1, qty: 100 },
    { id: 'd2', dc_no: 'DC-0002', dc_date: '2026-11-25', vendor_id: 'v1', product_id: 'p1', step_no: 2, qty: 100 },
  ]),
  listReceipts: vi.fn().mockResolvedValue([
    { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-24', received_qty: 100, vendor_reject_qty: 0 },
    { id: 'r2', dispatch_id: 'd2', receipt_date: '2026-12-01', vendor_dc_no: 'V-77', received_qty: 90, vendor_reject_qty: 2 },
  ]),
}))
// sql/013 views for the fixtures: r2 (last step) 90 received - 30 inspected; p2 in-house 500 - 20.
vi.mock('../../data/queries/views', () => ({
  listFiReceiptAvailable: vi.fn().mockResolvedValue([{ receipt_id: 'r2', dispatch_id: 'd2', product_id: 'p1', step_no: 2, receipt_date: '2026-12-01', received: 90, inspected: 30, available: 60 }]),
  listFiInHouseAvailable: vi.fn().mockResolvedValue([{ product_id: 'p2', finished: 480, inspected: 0, available: 480 }]),
}))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud' }, { id: 'p2', part_no: 'PART-002', name: 'Pin' }]) } }))
vi.mock('../../data/queries/vendors', () => ({ vendorsApi: { list: vi.fn().mockResolvedValue([{ id: 'v1', name: 'Shine Platers' }]) } }))
vi.mock('../../data/queries/reasons', () => ({ reasonsApi: { list: vi.fn().mockResolvedValue([{ id: 'x1', reason_type: 'REJECTION', reason: 'Burr' }, { id: 'x2', reason_type: 'REJECTION', reason: 'Dent' }]) }, findOrCreateReason: vi.fn(async (name, type) => ({ id: 'new-reason', reason_type: type, reason: name, is_active: true })), withReason: (rows, r) => [...rows.filter((x) => x.id !== r.id), r] }))

import FinalInspectionScreen from './FinalInspectionScreen'
import * as reasonsQ from '../../data/queries/reasons'

beforeEach(() => {
  q.listInspections.mockResolvedValue([{ id: 'i1', inspection_date: '2026-12-02', product_id: 'p1', receipt_id: 'r2', inspected_qty: 30, ok_qty: 27, rejected_qty: 3 }])
  q.listInspectionRejections.mockResolvedValue([{ id: 'j1', inspection_id: 'i1', reason_id: 'x2', qty: 3 }])
  q.createInspection.mockResolvedValue('new-id')
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function pick(label, optionText) {
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(optionText) }))
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const ready = () => screen.findByRole('region', { name: 'Inspection summary' })

describe('FinalInspectionScreen', () => {
  it('admin adds a split reason (type REJECTION); quality picks existing only', async () => {
    render(<FinalInspectionScreen role="admin" />)
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Add new rejection reason 1' }))
    fireEvent.change(screen.getByLabelText('New Rejection reason 1'), { target: { value: 'Thread damage' } })
    fireEvent.keyDown(screen.getByLabelText('New Rejection reason 1'), { key: 'Enter' })
    await waitFor(() => expect(reasonsQ.findOrCreateReason).toHaveBeenCalledWith('Thread damage', 'REJECTION', expect.any(Array)))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Rejection reason 1' }).value).toBe('Thread damage'))
    cleanup()
    render(<FinalInspectionScreen role="quality" />)
    await ready()
    expect(screen.queryByRole('button', { name: 'Add new rejection reason 1' })).toBeNull()
  })

  it('job-work product: only last-step receipts with qty left; available = good received - inspected', async () => {
    render(<FinalInspectionScreen role="quality" />)
    await ready()
    await pick('Product', 'PART-001')
    fireEvent.click(screen.getByRole('combobox', { name: 'Inward receipt' }))
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([expect.stringMatching(/DC-0002 – 2026-12-01 – Shine Platers \(available 60\)/)])
  })

  it('saves a job-work inspection with its reason split; rejected fills in from inspected - ok', async () => {
    render(<FinalInspectionScreen role="quality" />)
    await ready()
    await pick('Product', 'PART-001')
    await pick('Inward receipt', 'DC-0002')
    type('Inspected qty', '50')
    type('OK qty', '48')
    expect(screen.getByLabelText('Rejected qty').value).toBe('2')
    await pick('Rejection reason 1', 'Burr')
    type('Rejection qty 1', '2')
    fireEvent.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(q.createInspection).toHaveBeenCalledTimes(1))
    expect(q.createInspection.mock.calls[0][0]).toMatchObject({
      p_log: { product_id: 'p1', receipt_id: 'r2', inspected_qty: 50, ok_qty: 48, rejected_qty: 2 },
      p_rejections: [{ reason_id: 'x1', qty: 2 }],
    })
  })

  it('blocks inspecting more than available', async () => {
    render(<FinalInspectionScreen role="quality" />)
    await ready()
    await pick('Product', 'PART-001')
    await pick('Inward receipt', 'DC-0002')
    type('Inspected qty', '61')
    type('OK qty', '61')
    fireEvent.click(screen.getByRole('button', { name: /Save/ }))
    expect(await screen.findByText(/Inspected \(61\) is more than available \(60\)/)).toBeTruthy()
    expect(q.createInspection).not.toHaveBeenCalled()
  })

  it('blocks when the reason split does not add up', async () => {
    render(<FinalInspectionScreen role="admin" />)
    await ready()
    await pick('Product', 'PART-001')
    await pick('Inward receipt', 'DC-0002')
    type('Inspected qty', '10')
    type('OK qty', '7')
    await pick('Rejection reason 1', 'Burr')
    type('Rejection qty 1', '1')
    fireEvent.click(screen.getByRole('button', { name: /Save/ }))
    expect(await screen.findByText(/Reason-wise split \(1\) must add up to Rejected \(3\)/)).toBeTruthy()
    expect(q.createInspection).not.toHaveBeenCalled()
  })

  it('in-house product: no receipt picker; available = produced - rejected - inspected', async () => {
    render(<FinalInspectionScreen role="quality" />)
    await ready()
    await pick('Product', 'PART-002')
    expect(screen.queryByRole('combobox', { name: 'Inward receipt' })).toBeNull()
    expect(screen.getByText('480')).toBeTruthy()
  })

  it('list + summary: source, FI PPM and top reasons', async () => {
    render(<FinalInspectionScreen role="viewer" />)
    const summary = await ready()
    expect(within(summary).getByText('1,00,000')).toBeTruthy() // 3 / 30 * 1e6
    expect(within(summary).getByText('Dent')).toBeTruthy()
    expect(screen.getByText(/DC DC-0002 \/ receipt 2026-12-01 \(V-77\)/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull()
  })
})
