// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const q = vi.hoisted(() => ({
  listRmReceipts: vi.fn(),
  listRmIssues: vi.fn(),
  createRmReceipt: vi.fn(),
  createRmIssue: vi.fn(),
}))
vi.mock('../../data/queries/rmMovements', () => q)
vi.mock('../../data/queries/rawMaterials', () => ({ listRawMaterials: vi.fn().mockResolvedValue([
  { id: 'rm1', rm_code: 'EN8-D50', name: 'EN8 Round 50', uom: 'Kg', rm_type: 'Round', colour_code: 'Blue', is_active: true },
  { id: 'rm2', rm_code: 'OLD-1', name: 'Old bar', uom: 'Kg', is_active: false },
]) }))
vi.mock('../../data/queries/views', () => ({ listRmStock: vi.fn().mockResolvedValue([
  { raw_material_id: 'rm1', rm_code: 'EN8-D50', name: 'EN8 Round 50', uom: 'Kg', opening: 10, received: 40, issued: 20, balance: 30, min_stock: 50, below_min: true, is_active: true },
  { raw_material_id: 'rm2', rm_code: 'OLD-1', name: 'Old bar', uom: 'Kg', opening: 0, received: 0, issued: 0, balance: 0, min_stock: null, below_min: false, is_active: false },
]) }))
vi.mock('../../data/queries/suppliers', () => ({ suppliersApi: { list: vi.fn().mockResolvedValue([{ id: 's1', code: 'SUP-1', name: 'Steel Co', is_active: true }]) } }))
vi.mock('../../data/queries/employees', () => ({ employeesApi: { list: vi.fn().mockResolvedValue([{ id: 'e1', code: 'E1', name: 'Ravi', is_active: true }]) } }))
vi.mock('../../data/queries/products', () => ({ productsApi: { list: vi.fn().mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud', is_active: true }]) } }))
vi.mock('../../data/queries/machines', () => ({ machinesApi: { list: vi.fn().mockResolvedValue([{ id: 'm1', code: 'CNC-06', name: 'CNC', is_active: true }]) } }))
vi.mock('../../utils/dates', () => ({ todayISO: () => '2026-12-04' }))

import RmMovementScreen from './RmMovementScreen'

beforeEach(() => {
  q.listRmReceipts.mockResolvedValue([{ id: 'g1', grn_no: 'GRN-0007', grn_date: '2026-12-01', supplier_id: 's1', supplier_doc_no: 'INV-55', raw_material_id: 'rm1', qty: 40, heat_no: 'H-12', received_by: 'e1', remarks: null }])
  q.listRmIssues.mockResolvedValue([{ id: 'i1', issue_no: 'ISS-0003', issue_date: '2026-12-02', raw_material_id: 'rm1', qty: 20, product_id: 'p1', machine_id: null, issued_by: null, remarks: null }])
  q.createRmReceipt.mockResolvedValue({ id: 'g2' })
  q.createRmIssue.mockResolvedValue({ id: 'i2' })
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
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))

describe('RmMovementScreen – issue', () => {
  it('suggests the next issue no and shows the RM stock', async () => {
    render(<RmMovementScreen kind="issue" role="stores" />)
    await screen.findByText('ISS-0003')
    expect(screen.getByLabelText('Issue No').value).toBe('ISS-0004')
    const panel = screen.getByRole('region', { name: 'Raw material stock' })
    expect(panel.textContent).toContain('EN8-D50')
    expect(panel.textContent).toContain('Below minimum')
    expect(panel.textContent).not.toContain('OLD-1') // inactive
  })

  it('blocks an issue above the stock', async () => {
    render(<RmMovementScreen kind="issue" role="stores" />)
    await screen.findByText('ISS-0003')
    await pick('Raw Material', 'EN8-D50')
    type('Quantity Issued', '30.5')
    save()
    expect(await screen.findByText('Quantity issued (30.5) is more than the current stock of EN8-D50 (30 Kg).')).toBeTruthy()
    expect(q.createRmIssue).not.toHaveBeenCalled()
  })

  it('saves up to the stock, with product and machine', async () => {
    render(<RmMovementScreen kind="issue" role="stores" />)
    await screen.findByText('ISS-0003')
    await pick('Raw Material', 'EN8-D50')
    type('Quantity Issued', '30')
    await pick('Issued to product', 'PART-001')
    await pick('Issued to machine', 'CNC-06')
    save()
    await waitFor(() => expect(q.createRmIssue).toHaveBeenCalledTimes(1))
    expect(q.createRmIssue.mock.calls[0][0]).toEqual({ issue_no: 'ISS-0004', issue_date: '2026-12-04', raw_material_id: 'rm1', qty: 30, product_id: 'p1', machine_id: 'm1', issued_by: null, remarks: null })
    expect(await screen.findByText('Issue No ISS-0004 saved.')).toBeTruthy()
  })

  it('accounts is read-only here (no Save)', async () => {
    render(<RmMovementScreen kind="issue" role="accounts" />)
    await screen.findByText('ISS-0003')
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull()
  })
})

describe('RmMovementScreen – receipt', () => {
  it('saves a GRN with supplier, supplier doc no and heat no', async () => {
    render(<RmMovementScreen kind="receipt" role="admin" />)
    await screen.findByText('GRN-0007')
    expect(screen.getByLabelText('GRN No').value).toBe('GRN-0008')
    type('GRN No', 'GRN-0100')
    await pick('Supplier', 'SUP-1')
    type('Supplier Invoice / DC No', 'INV-77')
    await pick('Raw Material', 'EN8-D50')
    type('Quantity Received', '125.25')
    type('Heat / Batch No', 'H-99')
    save()
    await waitFor(() => expect(q.createRmReceipt).toHaveBeenCalledTimes(1))
    expect(q.createRmReceipt.mock.calls[0][0]).toEqual({ grn_no: 'GRN-0100', grn_date: '2026-12-04', supplier_id: 's1', supplier_doc_no: 'INV-77', raw_material_id: 'rm1', qty: 125.25, heat_no: 'H-99', received_by: null, remarks: null })
  })

  it('blocks a duplicate GRN no and a missing supplier', async () => {
    render(<RmMovementScreen kind="receipt" role="stores" />)
    await screen.findByText('GRN-0007')
    type('GRN No', 'grn-0007')
    save()
    expect(await screen.findByText(/GRN No grn-0007 already exists/)).toBeTruthy()
    type('GRN No', 'GRN-0009')
    save()
    expect(await screen.findByText('Supplier is required.')).toBeTruthy()
    expect(q.createRmReceipt).not.toHaveBeenCalled()
  })

  it('a list row opens view-only', async () => {
    render(<RmMovementScreen kind="receipt" role="stores" />)
    fireEvent.click(await screen.findByText('GRN-0007'))
    expect(screen.getByLabelText('GRN No').value).toBe('GRN-0007')
    expect(screen.getByLabelText('GRN No').disabled).toBe(true)
    expect(screen.getByText(/Saved entry \(view only\)/)).toBeTruthy()
  })
})
