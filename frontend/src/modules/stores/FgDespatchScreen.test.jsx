// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listInvoiceHeaders: vi.fn(),
  listInvoiceItems: vi.fn(),
  listInvoiceSources: vi.fn(),
  createInvoice: vi.fn(),
}))
vi.mock('../../data/queries/invoices', () => q)
// p1: job-work (last step JOBWORK), p2: in-house; both of customer c1. p3 is c2's.
vi.mock('../../data/queries/jobWork', () => ({
  listAllRouteSteps: vi.fn().mockResolvedValue([
    { product_id: 'p1', step_no: 1, step_type: 'MACHINE', operation: 'Turning' },
    { product_id: 'p1', step_no: 2, step_type: 'JOBWORK', operation: 'Plating' },
  ]),
  listDispatches: vi.fn().mockResolvedValue([
    { id: 'd1', dc_no: 'DC-0001', product_id: 'p1', step_no: 2 },
    { id: 'd2', dc_no: 'DC-0002', product_id: 'p1', step_no: 2 },
  ]),
  listReceipts: vi.fn().mockResolvedValue([
    { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-01' },
    { id: 'r2', dispatch_id: 'd2', receipt_date: '2026-11-05' },
  ]),
}))
// FI: r1 50 OK (2026-11-02), r2 100 OK (2026-11-06); p2 in-house 30 + 40 OK.
// Invoiced (INV-1 below): 20 of p1 from r1, 10 of p2. The sql/013 views say the same.
vi.mock('../../data/queries/finalInspection', () => ({
  listInHouseInspections: vi.fn().mockResolvedValue([
    { id: 'f3', product_id: 'p2', receipt_id: null, inspection_date: '2026-11-01', ok_qty: 30 },
    { id: 'f4', product_id: 'p2', receipt_id: null, inspection_date: '2026-11-08', ok_qty: 40 },
  ]),
}))
vi.mock('../../data/queries/views', () => ({
  listFgAvailable: vi.fn().mockResolvedValue([
    { product_id: 'p1', fi_ok: 150, invoiced: 20, available: 130 },
    { product_id: 'p2', fi_ok: 70, invoiced: 10, available: 60 },
  ]),
  listFgReceiptAvailable: vi.fn().mockResolvedValue([
    { receipt_id: 'r1', dispatch_id: 'd1', product_id: 'p1', receipt_date: '2026-11-01', first_fi_date: '2026-11-02', fi_ok: 50, invoiced: 20, available: 30 },
    { receipt_id: 'r2', dispatch_id: 'd2', product_id: 'p1', receipt_date: '2026-11-05', first_fi_date: '2026-11-06', fi_ok: 100, invoiced: 0, available: 100 },
  ]),
}))
vi.mock('../../data/queries/customers', () => ({ customersApi: { list: vi.fn().mockResolvedValue([{ id: 'c1', code: 'C01', name: 'Acme' }, { id: 'c2', code: 'C02', name: 'Beta' }]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([
  { id: 'p1', part_no: 'PART-001', name: 'Stud', customer_id: 'c1' },
  { id: 'p2', part_no: 'PART-002', name: 'Pin', customer_id: 'c1' },
  { id: 'p3', part_no: 'PART-003', name: 'Bolt', customer_id: 'c2' },
]) } }))

import FgDespatchScreen from './FgDespatchScreen'

beforeEach(() => {
  // INV-1: 20 of p1 from r1 (so r1 has 30 left), 10 of p2.
  q.listInvoiceHeaders.mockResolvedValue([{ id: 'h1', invoice_no: 'INV-1', invoice_date: '2026-11-20', customer_id: 'c1', remarks: 'first' }])
  q.listInvoiceItems.mockResolvedValue([
    { id: 'i1', invoice_id: 'h1', product_id: 'p1', qty: 20, prod_from: null, prod_to: null },
    { id: 'i2', invoice_id: 'h1', product_id: 'p2', qty: 10, prod_from: '2026-11-01', prod_to: '2026-11-01' },
  ])
  q.listInvoiceSources.mockResolvedValue([{ id: 's1', invoice_item_id: 'i1', receipt_id: 'r1', qty: 20 }])
  q.createInvoice.mockResolvedValue('new-id')
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function pick(label, optionText) {
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: new RegExp(optionText) }))
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const ready = () => screen.findByText('INV-1')

describe('FgDespatchScreen', () => {
  it('lists invoices with line count and total qty', async () => {
    render(<FgDespatchScreen role="stores" />)
    const row = (await ready()).closest('tr')
    expect(row.textContent).toContain('2') // lines
    expect(row.textContent).toContain('30') // total qty
  })

  it('only the customer’s products; job-work line pre-fills FIFO receipts and saves', async () => {
    render(<FgDespatchScreen role="stores" />)
    await ready()
    type('Invoice No', 'INV-2')
    await pick('Customer', 'Acme')
    fireEvent.click(screen.getByRole('combobox', { name: 'Line 1 product' }))
    const names = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
    expect(names).toEqual([expect.stringMatching(/PART-001/), expect.stringMatching(/PART-002/)])
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /PART-001/ }))
    expect(screen.getByTestId('available-1').textContent).toBe('130')
    type('Line 1 qty', '60')
    // r1 passed FI first (11-02): its 30 left go first, then 30 from r2
    expect(screen.getByRole('combobox', { name: 'Line 1 receipt 1' }).value).toMatch(/DC-0001/)
    expect(screen.getByLabelText('Line 1 receipt 1 qty').value).toBe('30')
    expect(screen.getByRole('combobox', { name: 'Line 1 receipt 2' }).value).toMatch(/DC-0002/)
    expect(screen.getByLabelText('Line 1 receipt 2 qty').value).toBe('30')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(q.createInvoice).toHaveBeenCalledTimes(1))
    expect(q.createInvoice.mock.calls[0][0]).toEqual({
      p_header: { invoice_no: 'INV-2', invoice_date: expect.any(String), customer_id: 'c1', remarks: null },
      p_lines: [{ product_id: 'p1', qty: 60, prod_from: null, prod_to: null, sources: [{ receipt_id: 'r1', qty: 30 }, { receipt_id: 'r2', qty: 30 }] }],
    })
    expect(await screen.findByText('Invoice INV-2 saved.')).toBeTruthy()
  })

  it('in-house line pre-fills the production range from un-invoiced FI dates', async () => {
    render(<FgDespatchScreen role="stores" />)
    await ready()
    await pick('Customer', 'Acme')
    await pick('Line 1 product', 'PART-002')
    type('Line 1 qty', '25') // 10 invoiced from 11-01: 20 left there, then 5 from 11-08
    expect(screen.getByLabelText('Line 1 production from').value).toBe('2026-11-01')
    expect(screen.getByLabelText('Line 1 production to').value).toBe('2026-11-08')
    type('Line 1 production to', '2026-11-09') // editable
    expect(screen.getByLabelText('Line 1 production to').value).toBe('2026-11-09')
  })

  it('blocks qty above available and receipt qty that doesn’t add up', async () => {
    render(<FgDespatchScreen role="stores" />)
    await ready()
    type('Invoice No', 'INV-3')
    await pick('Customer', 'Acme')
    await pick('Line 1 product', 'PART-002')
    type('Line 1 qty', '61')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('Line 1: qty (61) is more than available (60: FI OK - already invoiced).')).toBeTruthy()

    await pick('Line 1 product', 'PART-001')
    type('Line 1 qty', '40')
    type('Line 1 receipt 1 qty', '20')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('Line 1: receipt qty (30) must add up to the line qty (40).')).toBeTruthy()
    expect(q.createInvoice).not.toHaveBeenCalled()
  })

  it('duplicate invoice no is blocked', async () => {
    render(<FgDespatchScreen role="stores" />)
    await ready()
    type('Invoice No', 'inv-1')
    await pick('Customer', 'Acme')
    await pick('Line 1 product', 'PART-002')
    type('Line 1 qty', '1')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    expect(await screen.findByText('Invoice No inv-1 already exists.')).toBeTruthy()
  })

  it('clicking a saved invoice opens it read-only with its traceability', async () => {
    render(<FgDespatchScreen role="stores" />)
    fireEvent.click(await ready())
    expect(await screen.findByText(/Saved invoice \(view only\)/)).toBeTruthy()
    expect(screen.getByLabelText('Invoice No').value).toBe('INV-1')
    expect(screen.getByLabelText('Invoice No').disabled).toBe(true)
    expect(screen.getByLabelText('Line 1 qty').value).toBe('20')
    expect(screen.getByRole('combobox', { name: 'Line 1 receipt 1' }).value).toMatch(/DC-0001/)
    expect(screen.getByLabelText('Line 2 production from').value).toBe('2026-11-01')
    expect(screen.queryByRole('button', { name: /Add line/ })).toBeNull()
  })

  it('read-only without stores write access', async () => {
    render(<FgDespatchScreen role="quality" />)
    await ready()
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull()
    expect(screen.getByLabelText('Invoice No').disabled).toBe(true)
  })
})
