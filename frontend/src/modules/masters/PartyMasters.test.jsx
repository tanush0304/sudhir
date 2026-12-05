// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const api = () => ({ list: vi.fn().mockResolvedValue([]), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() })
const m = vi.hoisted(() => ({}))
vi.mock('../../data/queries/customers', () => ({ customersApi: (m.customers = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/suppliers', () => ({ suppliersApi: (m.suppliers = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/vendors', () => ({ vendorsApi: (m.vendors = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/machines', () => ({ machinesApi: (m.machines = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/products', () => ({ productsApi: (m.products = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/jobWorkMaster', () => ({ jobWorkMasterApi: (m.jobWork = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/operations', () => ({ operationsApi: (m.operations = { list: vi.fn(), create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }) }))
vi.mock('../../data/queries/masterLinks', () => (m.links = {
  listVendorJobWorkIds: vi.fn(),
  setVendorJobWorkIds: vi.fn(),
  listMachineOperationIds: vi.fn(),
  setMachineOperationIds: vi.fn(),
}))
vi.mock('../../data/queries/deliveryAddresses', () => (m.addresses = {
  listDeliveryAddresses: vi.fn(),
  createDeliveryAddress: vi.fn(),
  updateDeliveryAddress: vi.fn(),
}))

import {
  CustomersScreen,
  SuppliersScreen,
  VendorsScreen,
  MachinesScreen,
  CUSTOMER_SECTIONS,
  CUSTOMER_LIST_COLUMNS,
  SUPPLIER_SECTIONS,
  SUPPLIER_LIST_COLUMNS,
  VENDOR_LIST_COLUMNS,
  MACHINE_LIST_COLUMNS,
} from './PartyMasters'

const common = { pkField: 'id', canWrite: true, exportFilename: 'x.csv' }

beforeEach(() => {
  for (const k of ['customers', 'suppliers', 'vendors', 'machines', 'products', 'jobWork', 'operations']) Object.assign(m[k], api())
  m.products.list.mockResolvedValue([{ id: 'p1', part_no: 'PART-001', name: 'Stud', customer_id: 'c1' }])
  m.jobWork.list.mockResolvedValue([{ id: 'j1', process: 'Plating', is_active: true }])
  m.operations.list.mockResolvedValue([{ id: 'o1', name: 'Turning', is_active: true }])
  m.links.listVendorJobWorkIds.mockResolvedValue(['j1'])
  m.links.setVendorJobWorkIds.mockResolvedValue()
  m.links.listMachineOperationIds.mockResolvedValue([])
  m.links.setMachineOperationIds.mockResolvedValue()
  m.addresses.listDeliveryAddresses.mockResolvedValue([])
  m.addresses.createDeliveryAddress.mockResolvedValue({})
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const inputs = (label) => screen.getAllByText(label, { selector: 'label *, label' }).map((el) => el.closest('label')?.querySelector('input, select')).filter(Boolean)
const type = (label, value, i = 0) => fireEvent.change(inputs(label)[i], { target: { value } })
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
const labels = (sections) => sections.map((s) => [s.title, (s.fields ?? []).map((f) => f.label)])

describe('demo parity: sections, field order, labels, list columns', () => {
  it('Customer Master', () => {
    expect(labels(CUSTOMER_SECTIONS)).toEqual([
      ['1. Customer Details', ['Customer ID', 'Customer Name']],
      ['2. Contact Information', ['Contact Person Name', 'Mobile Number', 'Email Address', 'Alternate Contact Number']],
      ['3. Registered Address', ['Address', 'City', 'State', 'Pincode', 'Country']],
      ['4. Delivery Location', ['Address', 'City', 'State', 'Pincode', 'Country']],
      ['5. Statutory Details', ['GSTIN Number', 'PAN Number', 'MSME / Udyam No.', 'GST Registered']],
      ['6. Commercial Details', ['Payment Terms', 'Credit Period', 'Currency']],
    ])
    const required = CUSTOMER_SECTIONS.flatMap((s) => s.fields).filter((f) => f.required).map((f) => f.key)
    expect(required).toEqual(['code', 'name', 'contact_person', 'email', 'address', 'registered_city', 'registered_state', 'delivery_address', 'delivery_city', 'delivery_state', 'payment_terms', 'currency'])
    expect(CUSTOMER_LIST_COLUMNS.map((c) => c.label)).toEqual(['Customer ID', 'Customer Name', 'Contact Person', 'Mobile Number', 'Email Address', 'City', 'State', 'Status'])
  })
  it('Supplier, Vendor, Machine list columns', () => {
    expect(labels(SUPPLIER_SECTIONS)[2][1]).toEqual(['GSTIN No', 'PAN No', 'MSME / Udyam No', 'GST Category', 'TDS Applicable', 'Payment Terms', 'Credit Period', 'Bank Account No', 'Bank Name', 'IFSC Code'])
    expect(SUPPLIER_LIST_COLUMNS.map((c) => c.label)).toEqual(['Supplier Code', 'Supplier Name', 'Contact Person', 'Mobile Number', 'Certification', 'Cert Expiry', 'Evaluation', 'Status'])
    expect(VENDOR_LIST_COLUMNS.map((c) => c.label)).toEqual(['Vendor ID', 'Vendor Name', 'Type', 'Contact Person', 'Mobile Number', 'Certification', 'Cert Expiry', 'Evaluation', 'Status'])
    expect(MACHINE_LIST_COLUMNS.map((c) => c.label)).toEqual(['Machine ID', 'Machine Name', 'Category', 'Manufacturer Name', 'Model', 'Default Product', 'Status'])
  })
})

describe('Customer Master', () => {
  function fillRequired() {
    type('Customer ID', 'CUST-9')
    type('Customer Name', 'Acme')
    type('Contact Person Name', 'Ravi')
    type('Email Address', 'ravi@acme.in')
    type('Address', '1 Main Rd', 0)
    type('City', 'Chennai', 0)
    type('State', 'TN', 0)
    type('Address', 'Plant 2', 1)
    type('City', 'Hosur', 1)
    type('State', 'TN', 1)
    type('Payment Terms', '30 Days')
    type('Currency', 'INR')
  }

  it('blocks a bad GSTIN / mobile, then saves normalized values', async () => {
    m.customers.create.mockResolvedValue({ id: 'c9', code: 'CUST-9' })
    render(<CustomersScreen common={common} canWrite />)
    await waitFor(() => expect(m.customers.list).toHaveBeenCalled())
    fillRequired()
    type('GSTIN Number', '33AAAAA0000A1Y5')
    save()
    expect(await screen.findByText(/GSTIN Number: enter a valid 15-character GSTIN/)).toBeTruthy()
    type('GSTIN Number', '33aaaaa0000a1z5')
    type('Mobile Number', '12345')
    save()
    await waitFor(() => expect(document.querySelector('[data-tone="error"]')?.textContent).toMatch(/valid 10-digit mobile/))
    expect(m.customers.create).not.toHaveBeenCalled()
    type('Mobile Number', '+91 98765 43210')
    type('Pincode', '600 001', 0)
    save()
    await waitFor(() => expect(m.customers.create).toHaveBeenCalledTimes(1))
    expect(m.customers.create.mock.calls[0][0]).toMatchObject({
      code: 'CUST-9', gst_no: '33AAAAA0000A1Z5', mobile_no: '9876543210', registered_pincode: '600001', currency: 'INR', delivery_city: 'Hosur',
    })
  })

  it('a required field missing blocks the save', async () => {
    render(<CustomersScreen common={common} canWrite />)
    await waitFor(() => expect(m.customers.list).toHaveBeenCalled())
    type('Customer ID', 'CUST-9')
    type('Customer Name', 'Acme')
    save()
    expect(await screen.findByText('Contact Person Name is required.')).toBeTruthy()
  })

  it('a saved customer shows its delivery addresses and products', async () => {
    m.customers.list.mockResolvedValue([{ id: 'c1', code: 'CUST-1', name: 'Acme', is_active: true, status: 'Active' }])
    m.addresses.listDeliveryAddresses.mockResolvedValue([{ id: 'a1', customer_id: 'c1', label: 'Plant 1', city: 'Hosur', is_default: true, is_active: true }])
    render(<CustomersScreen common={common} canWrite />)
    fireEvent.click(await screen.findByText('CUST-1'))
    const card = await screen.findByLabelText('Delivery addresses')
    await waitFor(() => expect(within(card).getByText('Plant 1')).toBeTruthy())
    expect(screen.getByLabelText('Customer products').textContent).toContain('PART-001')
    // code is locked once saved
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit$/ })[0])
    expect(inputs('Customer ID')[0].disabled).toBe(true)
  })

  it('adds a delivery address with its own save', async () => {
    m.customers.list.mockResolvedValue([{ id: 'c1', code: 'CUST-1', name: 'Acme', is_active: true, status: 'Active' }])
    render(<CustomersScreen common={common} canWrite />)
    fireEvent.click(await screen.findByText('CUST-1'))
    fireEvent.click(await screen.findByRole('button', { name: /Add address/ }))
    fireEvent.change(screen.getByLabelText('Address Label'), { target: { value: 'Plant 2' } })
    fireEvent.change(screen.getByLabelText('Address Pincode'), { target: { value: '1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }))
    expect(await screen.findByText('Pincode must be 6 digits.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Address Pincode'), { target: { value: '635109' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }))
    await waitFor(() => expect(m.addresses.createDeliveryAddress).toHaveBeenCalledWith(expect.objectContaining({ customer_id: 'c1', label: 'Plant 2', pincode: '635109', is_default: true })))
  })
})

describe('Supplier Master', () => {
  it('code + name required; IFSC checked; saves', async () => {
    m.suppliers.create.mockResolvedValue({ id: 's1' })
    render(<SuppliersScreen common={common} />)
    await waitFor(() => expect(m.suppliers.list).toHaveBeenCalled())
    save()
    expect(await screen.findByText('Supplier Code is required.')).toBeTruthy()
    type('Supplier Code', 'SUP-1')
    type('Supplier Name', 'Steel Co')
    save()
    expect(await screen.findByText('Evaluation Status is required.')).toBeTruthy()
    type('Evaluation Status', 'Available')
    type('IFSC Code', 'SBIN1001234')
    save()
    expect(await screen.findByText(/IFSC Code: enter a valid 11-character IFSC/)).toBeTruthy()
    type('IFSC Code', 'sbin0001234')
    type('GST Category', 'Registered')
    type('TDS Applicable', 'true')
    type('Certification', 'IATF 16949:2016')
    type('Certificate Expiry', '2027-03-31')
    save()
    await waitFor(() => expect(m.suppliers.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUP-1', ifsc_code: 'SBIN0001234', gst_category: 'Registered', tds_applicable: true, evaluation_status: 'Available', certification: 'IATF 16949:2016', cert_expiry_date: '2027-03-31' })))
  })
})

describe('Vendor Master', () => {
  it('saves job work types: existing ones linked, a new one created first', async () => {
    m.vendors.create.mockResolvedValue({ id: 'v9', code: 'VEN-009' })
    m.jobWork.create.mockResolvedValue({ id: 'j-new', process: 'Anodising' })
    render(<VendorsScreen common={common} />)
    await waitFor(() => expect(m.jobWork.list).toHaveBeenCalled())
    type('Vendor ID', 'VEN-009')
    type('Vendor Name', 'Shine Platers')
    fireEvent.click(screen.getByText('Select job work types...'))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Plating' }))
    fireEvent.change(screen.getByPlaceholderText('Add new...'), { target: { value: 'Anodising' } })
    fireEvent.keyDown(screen.getByPlaceholderText('Add new...'), { key: 'Enter' })
    type('Evaluation Status', 'Pending')
    save()
    await waitFor(() => expect(m.links.setVendorJobWorkIds).toHaveBeenCalledWith('v9', ['j1', 'j-new']))
    expect(m.jobWork.create).toHaveBeenCalledWith({ process: 'Anodising', is_active: true })
    expect(m.vendors.create).toHaveBeenCalledWith(expect.objectContaining({ vendor_type: 'JOBWORK', evaluation_status: 'Pending' }))
  })
  it('service vendor: no job work type picker; saved with no job work types', async () => {
    m.vendors.create.mockResolvedValue({ id: 'v8', code: 'VEN-008', vendor_type: 'SERVICE' })
    render(<VendorsScreen common={common} />)
    await waitFor(() => expect(m.jobWork.list).toHaveBeenCalled())
    type('Vendor ID', 'VEN-008')
    type('Vendor Name', 'Calib Lab')
    type('Vendor Type', 'SERVICE')
    expect(screen.queryByText('Select job work types...')).toBeNull()
    type('Evaluation Status', 'Available')
    save()
    await waitFor(() => expect(m.links.setVendorJobWorkIds).toHaveBeenCalledWith('v8', []))
    expect(m.vendors.create).toHaveBeenCalledWith(expect.objectContaining({ vendor_type: 'SERVICE' }))
  })

  it('a saved vendor shows its linked job work types', async () => {
    m.vendors.list.mockResolvedValue([{ id: 'v1', code: 'VEN-001', name: 'Shine', is_active: true, status: 'Active' }])
    render(<VendorsScreen common={common} />)
    fireEvent.click(await screen.findByText('VEN-001'))
    expect(await screen.findByText('Plating')).toBeTruthy()
    expect(m.links.listVendorJobWorkIds).toHaveBeenCalledWith('v1')
  })
})

describe('Machine Master', () => {
  it('Machine Name required (demo); saves operations', async () => {
    m.machines.create.mockResolvedValue({ id: 'm9', code: 'CNC-09' })
    render(<MachinesScreen common={common} />)
    await waitFor(() => expect(m.operations.list).toHaveBeenCalled())
    type('Machine ID', 'CNC-09')
    save()
    expect(await screen.findByText('Machine Name is required.')).toBeTruthy()
    type('Machine Name', 'Lathe 9')
    type('Chuck Dia', '> 250 x 500')
    fireEvent.click(screen.getByText('Select operations...'))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Turning' }))
    save()
    await waitFor(() => expect(m.links.setMachineOperationIds).toHaveBeenCalledWith('m9', ['o1']))
    expect(m.machines.create.mock.calls[0][0]).toMatchObject({ code: 'CNC-09', name: 'Lathe 9', chuck_dia: '> 250 x 500' })
  })
})
