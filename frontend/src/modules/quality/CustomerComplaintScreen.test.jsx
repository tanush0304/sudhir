// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listComplaints: vi.fn(),
  insertComplaint: vi.fn(),
  updateComplaint: vi.fn(),
  uploadComplaintAttachment: vi.fn(),
  attachmentUrl: vi.fn(),
  listProductionInRange: vi.fn(),
}))
vi.mock('../../data/queries/customerComplaints', () => q)
vi.mock('../../data/queries/currentUser', () => ({ getCurrentUserId: vi.fn().mockResolvedValue('user-1') }))
// p1: job-work (last step JOBWORK), p2: in-house.
vi.mock('../../data/queries/jobWork', () => ({
  listAllRouteSteps: vi.fn().mockResolvedValue([
    { product_id: 'p1', step_no: 1, step_type: 'MACHINE' },
    { product_id: 'p1', step_no: 2, step_type: 'JOBWORK' },
  ]),
  listDispatches: vi.fn().mockResolvedValue([{ id: 'd1', dc_no: 'DC-0001', dc_date: '2026-11-04', vendor_id: 'v1', product_id: 'p1', step_no: 2, prod_from: '2026-11-01', prod_to: '2026-11-03' }]),
  listReceipts: vi.fn().mockResolvedValue([{ id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-10', vendor_dc_no: 'VD-9' }]),
}))
vi.mock('../../data/queries/invoices', () => ({
  listInvoiceHeaders: vi.fn().mockResolvedValue([{ id: 'h1', invoice_no: 'INV-1', invoice_date: '2026-11-20', customer_id: 'c1' }]),
  listInvoiceItems: vi.fn().mockResolvedValue([
    { id: 'i1', invoice_id: 'h1', product_id: 'p1', qty: 100, prod_from: null, prod_to: null },
    { id: 'i2', invoice_id: 'h1', product_id: 'p2', qty: 50, prod_from: '2026-11-05', prod_to: '2026-11-06' },
  ]),
  listInvoiceSources: vi.fn().mockResolvedValue([{ id: 's1', invoice_item_id: 'i1', receipt_id: 'r1', qty: 100 }]),
}))
vi.mock('../../data/queries/customers', () => ({ customersApi: { list: vi.fn().mockResolvedValue([{ id: 'c1', code: 'C01', name: 'Acme' }]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([
  { id: 'p1', part_no: 'PART-001', name: 'Stud', customer_id: 'c1' },
  { id: 'p2', part_no: 'PART-002', name: 'Pin', customer_id: 'c1' },
]) } }))
vi.mock('../../data/queries/vendors', () => ({ vendorsApi: { list: vi.fn().mockResolvedValue([{ id: 'v1', name: 'Platers' }]) } }))
vi.mock('../../data/queries/machines', () => ({ machinesApi: { list: vi.fn().mockResolvedValue([{ id: 'm1', code: 'M01', name: 'CNC' }]) } }))
vi.mock('../../data/queries/shifts', () => ({ shiftsApi: { list: vi.fn().mockResolvedValue([{ id: 'sh1', name: 'Day' }]) } }))
vi.mock('../../data/queries/reasons', () => ({ reasonsApi: { list: vi.fn().mockResolvedValue([{ id: 'x', reason_type: 'REJECTION', reason: 'Burr' }]) } }))

import CustomerComplaintScreen from './CustomerComplaintScreen'

beforeEach(() => {
  q.listComplaints.mockResolvedValue([{ id: 'k1', invoice_item_id: 'i1', complaint_date: '2026-11-22', rejected_qty: 30, status: 'OPEN', reason: 'Burr', attachment_url: null }])
  q.insertComplaint.mockResolvedValue({ id: 'k-new' })
  q.updateComplaint.mockResolvedValue({ id: 'k-new' })
  q.uploadComplaintAttachment.mockResolvedValue()
  q.listProductionInRange.mockResolvedValue([
    { id: 'pl1', product_id: 'p1', entry_date: '2026-11-02', shift_id: 'sh1', machine_id: 'm1', step_no: 1, produced_qty: 400, rejected_qty: 4 },
  ])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const ready = () => screen.findByRole('cell', { name: 'INV-1' })

describe('CustomerComplaintScreen', () => {
  it('lists complaints with customer PPM over invoiced qty', async () => {
    render(<CustomerComplaintScreen role="quality" />)
    const row = (await ready()).closest('tr')
    expect(row.textContent).toContain('PART-001')
    expect(row.textContent).toContain('30')
    expect(screen.getByTestId('customer-ppm').textContent).toBe('2,00,000') // 30 / 150
  })

  it('invoice no shows the lines; job-work line traces receipt → DC → production logs', async () => {
    render(<CustomerComplaintScreen role="quality" />)
    await ready()
    type('Invoice No', 'inv-1')
    expect(screen.getByLabelText('Invoice date').value).toBe('2026-11-20')
    expect(screen.getByLabelText('Invoice customer').value).toContain('Acme')
    expect(screen.getByTestId('left-1').textContent).toBe('70')
    fireEvent.click(screen.getByLabelText('Pick line 1'))
    const panel = screen.getByLabelText('Traceability')
    expect(panel.textContent).toContain('DC-0001')
    expect(panel.textContent).toContain('Platers')
    expect(panel.textContent).toContain('2026-11-01 to 2026-11-03')
    await waitFor(() => expect(within(screen.getByTestId('trace-logs')).getByText('M01 – CNC')).toBeTruthy())
    expect(q.listProductionInRange).toHaveBeenCalledWith('p1', '2026-11-01', '2026-11-03')
  })

  it('blocks qty above what is left on the line', async () => {
    render(<CustomerComplaintScreen role="quality" />)
    await ready()
    type('Invoice No', 'INV-1')
    fireEvent.click(screen.getByLabelText('Pick line 1'))
    type('Complaint date', '2026-11-25')
    type('Rejected qty', '71')
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    expect(await screen.findByText(/more than is left on this line/)).toBeTruthy()
    expect(q.insertComplaint).not.toHaveBeenCalled()
  })

  it('saves an in-house line complaint and uploads the attachment', async () => {
    render(<CustomerComplaintScreen role="quality" />)
    await ready()
    type('Invoice No', 'INV-1')
    fireEvent.click(screen.getByLabelText('Pick line 2'))
    expect(screen.getByLabelText('Traceability').textContent).toContain('2026-11-05 to 2026-11-06')
    type('Complaint date', '2026-11-25')
    type('Rejected qty', '5')
    type('Reason', 'Burr')
    const file = new File(['x'], 'mail.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('Attachment file'), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await screen.findByText('Complaint on invoice INV-1 saved.')
    expect(q.insertComplaint).toHaveBeenCalledWith({ invoice_item_id: 'i2', complaint_date: '2026-11-25', rejected_qty: 5, reason: 'Burr', status: 'OPEN', remarks: null }, 'user-1')
    expect(q.uploadComplaintAttachment).toHaveBeenCalledWith(expect.stringMatching(/^k-new\/\d+-mail\.pdf$/), file, 'application/pdf')
    expect(q.updateComplaint).toHaveBeenCalledWith('k-new', { attachment_url: expect.stringMatching(/^k-new\//) })
  })

  it('viewer: read-only, no Save', async () => {
    render(<CustomerComplaintScreen role="viewer" />)
    await ready()
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull()
    expect(screen.getByLabelText('Invoice No').disabled).toBe(true)
  })
})
