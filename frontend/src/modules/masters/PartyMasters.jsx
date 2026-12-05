import { useCallback, useEffect, useState } from 'react'
import { User, Phone, Home, MapPin, FileText, Landmark, Truck, ListChecks, Factory, Cog, Package, BadgeCheck } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import MultiSelectDropdown from '../../components/MultiSelectDropdown'
import { Field } from '../../components/FormSection'
import { customersApi } from '../../data/queries/customers'
import { suppliersApi } from '../../data/queries/suppliers'
import { vendorsApi } from '../../data/queries/vendors'
import { machinesApi } from '../../data/queries/machines'
import { productsApi } from '../../data/queries/products'
import { jobWorkMasterApi } from '../../data/queries/jobWorkMaster'
import { operationsApi } from '../../data/queries/operations'
import { listVendorJobWorkIds, setVendorJobWorkIds, listMachineOperationIds, setMachineOperationIds } from '../../data/queries/masterLinks'
import { YES_NO_OPTIONS } from '../../utils/numericFields'
import { toOptions } from '../../utils/masterOptions'
import DeliveryAddressesSection from './DeliveryAddressesSection'
import CustomerProductsSection from './CustomerProductsSection'
import { namesOf, resolveNames } from './masterLinkRules'
import { BASIS_OF_APPROVAL, CERTIFICATIONS, EVALUATION_STATUSES, VENDOR_TYPES, VENDOR_TYPE_LABEL, approvalError } from './approvalRules'
import { CERT_CHANGED } from '../../hooks/useCertAlerts'

// Approval (IATF, sql/018): same fields on Supplier and Vendor Master.
const APPROVAL_EMPTY = { scope_of_approval: '', basis_of_approval: '', certification: '', cert_expiry_date: '', evaluation_status: '' }
const approvalSection = (title) => ({
  icon: BadgeCheck, title, subtitle: 'IATF approved supplier / vendor list', width: 'full',
  fields: [
    { key: 'scope_of_approval', label: 'Scope of Approval', colSpan: true },
    { key: 'basis_of_approval', label: 'Basis of Approval', type: 'addNew', options: BASIS_OF_APPROVAL },
    { key: 'certification', label: 'Certification', type: 'addNew', options: CERTIFICATIONS },
    { key: 'cert_expiry_date', label: 'Certificate Expiry', type: 'date', width: 'short' },
    { key: 'evaluation_status', label: 'Evaluation Status', required: true, type: 'select', options: EVALUATION_STATUSES, width: 'short' },
  ],
})
const certChanged = () => window.dispatchEvent(new Event(CERT_CHANGED))

// Customer / Supplier / Vendor / Machine Master: same sections, field
// order, labels, required fields and list columns as the demo (sql/014).
// Existing column names are kept (code, name, gst_no, address,
// machine_type); labels follow the demo. No hard delete: Deactivate.

const STATUS_COLUMN = { key: 'status', label: 'Status', type: 'status' }
export const PAYMENT_TERMS = ['Advance', '15 Days', '30 Days', '45 Days', '60 Days', '90 Days']
export const GST_CATEGORIES = ['Registered', 'Unregistered', 'Composition']
export const CURRENCIES = ['INR', 'USD', 'EURO']
export const MACHINE_CATEGORIES = ['Cutting', 'CNC', 'VMC', 'Grinding']

/** Rows of a master list, reloaded on demand (link sections). */
function useMasterRows(api) {
  const [rows, setRows] = useState([])
  const reload = useCallback(async () => {
    const r = await api.list()
    setRows(r)
    return r
  }, [api])
  useEffect(() => {
    reload().catch(() => setRows([]))
  }, [reload])
  return [rows, reload]
}

// -------------------------------------------------------------------------
// Customer Master
// -------------------------------------------------------------------------
export const CUSTOMER_EMPTY = {
  code: '', name: '',
  contact_person: '', mobile_no: '', email: '', alt_contact_no: '',
  address: '', registered_city: '', registered_state: '', registered_pincode: '', registered_country: '',
  delivery_address: '', delivery_city: '', delivery_state: '', delivery_pincode: '', delivery_country: '',
  gst_no: '', pan_no: '', udyam_no: '', gst_registered: '',
  payment_terms: '', credit_period: '', currency: '',
  is_active: true,
}

export const CUSTOMER_SECTIONS = [
  {
    icon: User, title: '1. Customer Details', subtitle: 'Primary identification details', columns: 2, width: 'narrow',
    fields: [
      { key: 'code', label: 'Customer ID', required: true, lockOnEdit: true, width: 'short' },
      { key: 'name', label: 'Customer Name', required: true, width: 'short' },
    ],
  },
  {
    icon: Phone, title: '2. Contact Information', subtitle: 'Communication details', width: 'wide',
    fields: [
      { key: 'contact_person', label: 'Contact Person Name', required: true, width: 'short' },
      { key: 'mobile_no', label: 'Mobile Number', mobile: true, width: 'short' },
      { key: 'email', label: 'Email Address', required: true, type: 'email', format: 'email', width: 'short' },
      { key: 'alt_contact_no', label: 'Alternate Contact Number', width: 'short' },
    ],
  },
  {
    icon: Home, title: '3. Registered Address', subtitle: 'Official registered address', width: 'full',
    fields: [
      { key: 'address', label: 'Address', required: true, colSpan: true },
      { key: 'registered_city', label: 'City', required: true },
      { key: 'registered_state', label: 'State', required: true },
      { key: 'registered_pincode', label: 'Pincode', format: 'pincode', width: 'short' },
      { key: 'registered_country', label: 'Country' },
    ],
  },
  {
    icon: MapPin, title: '4. Delivery Location', subtitle: 'Where goods are shipped', width: 'full',
    fields: [
      { key: 'delivery_address', label: 'Address', required: true, colSpan: true },
      { key: 'delivery_city', label: 'City', required: true },
      { key: 'delivery_state', label: 'State', required: true },
      { key: 'delivery_pincode', label: 'Pincode', format: 'pincode', width: 'short' },
      { key: 'delivery_country', label: 'Country' },
    ],
  },
  {
    icon: FileText, title: '5. Statutory Details', subtitle: 'Tax and compliance identifiers', width: 'half',
    fields: [
      { key: 'gst_no', label: 'GSTIN Number', format: 'gstin', width: 'tiny' },
      { key: 'pan_no', label: 'PAN Number', format: 'pan', width: 'tiny' },
      { key: 'udyam_no', label: 'MSME / Udyam No.', width: 'tiny' },
      { key: 'gst_registered', label: 'GST Registered', type: 'select', options: YES_NO_OPTIONS, width: 'tiny' },
    ],
  },
  {
    icon: Landmark, title: '6. Commercial Details', subtitle: 'Payment and currency terms', width: 'half',
    fields: [
      { key: 'payment_terms', label: 'Payment Terms', required: true, type: 'addNew', options: PAYMENT_TERMS, width: 'short' },
      { key: 'credit_period', label: 'Credit Period', type: 'addNew', options: PAYMENT_TERMS, width: 'short' },
      { key: 'currency', label: 'Currency', required: true, type: 'select', options: CURRENCIES, width: 'short' },
    ],
  },
]

export const CUSTOMER_LIST_COLUMNS = [
  { key: 'code', label: 'Customer ID' },
  { key: 'name', label: 'Customer Name' },
  { key: 'contact_person', label: 'Contact Person' },
  { key: 'mobile_no', label: 'Mobile Number' },
  { key: 'email', label: 'Email Address' },
  { key: 'registered_city', label: 'City' },
  { key: 'registered_state', label: 'State' },
  STATUS_COLUMN,
]

export function CustomersScreen({ common, canWrite }) {
  const [products] = useMasterRows(productsApi)
  return (
    <MasterFormScreen
      {...common}
      title="Customer Master"
      subtitle="Manage Customer Information  |  Build Stronger Relationships"
      recordType="customer"
      codeField="code"
      nameField="name"
      emptyForm={CUSTOMER_EMPTY}
      sections={CUSTOMER_SECTIONS}
      listColumns={CUSTOMER_LIST_COLUMNS}
      searchFields={['code', 'name', 'status']}
      api={customersApi}
      renderAfterSections={({ form, mode, nextNumber }) => (
        <div className="space-y-1.5">
          <DeliveryAddressesSection customerId={form.id} mode={mode} canWrite={canWrite} number={nextNumber} />
          <CustomerProductsSection customerId={form.id} mode={mode} products={products} number={nextNumber + 1} />
        </div>
      )}
    />
  )
}

// -------------------------------------------------------------------------
// Supplier Master (raw-material suppliers)
// -------------------------------------------------------------------------
export const SUPPLIER_EMPTY = {
  code: '', name: '', address: '',
  contact_person: '', mobile_no: '', email: '', alt_contact_no: '',
  gst_no: '', pan_no: '', udyam_no: '', gst_category: '', tds_applicable: '',
  payment_terms: '', credit_period: '', bank_account_no: '', bank_name: '', ifsc_code: '',
  ...APPROVAL_EMPTY,
  is_active: true,
}

const statutorySection = (title) => ({
  icon: Landmark, title, subtitle: 'Tax IDs and payment terms', width: 'full',
  fields: [
    { key: 'gst_no', label: 'GSTIN No', format: 'gstin' },
    { key: 'pan_no', label: 'PAN No', format: 'pan' },
    { key: 'udyam_no', label: 'MSME / Udyam No' },
    { key: 'gst_category', label: 'GST Category', type: 'select', options: GST_CATEGORIES },
    { key: 'tds_applicable', label: 'TDS Applicable', type: 'select', options: YES_NO_OPTIONS },
    { key: 'payment_terms', label: 'Payment Terms', type: 'addNew', options: PAYMENT_TERMS },
    { key: 'credit_period', label: 'Credit Period', type: 'addNew', options: PAYMENT_TERMS },
    { key: 'bank_account_no', label: 'Bank Account No' },
    { key: 'bank_name', label: 'Bank Name' },
    { key: 'ifsc_code', label: 'IFSC Code', format: 'ifsc' },
  ],
})

export const SUPPLIER_SECTIONS = [
  {
    icon: Truck, title: '1. Supplier Details', subtitle: 'Core supplier identity', columns: 2, width: 'half',
    fields: [
      { key: 'code', label: 'Supplier Code', required: true, lockOnEdit: true },
      { key: 'name', label: 'Supplier Name', required: true },
      { key: 'address', label: 'Supplier Address', colSpan: true, fullWidth: true },
    ],
  },
  {
    icon: Phone, title: '2. Contact Information', subtitle: 'Communication details', width: 'half',
    fields: [
      { key: 'contact_person', label: 'Contact Person Name' },
      { key: 'mobile_no', label: 'Mobile Number', mobile: true },
      { key: 'email', label: 'Email Address', type: 'email', format: 'email' },
      { key: 'alt_contact_no', label: 'Alternate Contact Number' },
    ],
  },
  statutorySection('3. Statutory & Commercial Details'),
  approvalSection('4. Approval'),
]

export const SUPPLIER_LIST_COLUMNS = [
  { key: 'code', label: 'Supplier Code' },
  { key: 'name', label: 'Supplier Name' },
  { key: 'contact_person', label: 'Contact Person' },
  { key: 'mobile_no', label: 'Mobile Number' },
  { key: 'certification', label: 'Certification' },
  { key: 'cert_expiry_date', label: 'Cert Expiry' },
  { key: 'evaluation_status', label: 'Evaluation' },
  STATUS_COLUMN,
]

export function SuppliersScreen({ common }) {
  return (
    <MasterFormScreen
      {...common}
      title="Supplier Master"
      subtitle="Manage Supplier Information  |  Raw Material Sourcing Partners"
      recordType="supplier"
      codeField="code"
      nameField="name"
      emptyForm={SUPPLIER_EMPTY}
      sections={SUPPLIER_SECTIONS}
      listColumns={SUPPLIER_LIST_COLUMNS}
      searchFields={['code', 'name', 'status']}
      validateExtra={approvalError}
      saveExtra={certChanged}
      api={suppliersApi}
    />
  )
}

// -------------------------------------------------------------------------
// Link multi-select (Vendor → Job Work Types, Machine → Operations)
// -------------------------------------------------------------------------
function LinkPicker({ label, names, selected, onChange, disabled, placeholder }) {
  return (
    <Field label={label} width="long">
      <MultiSelectDropdown options={names} selected={selected ?? []} onChange={onChange} disabled={disabled} placeholder={placeholder} />
    </Field>
  )
}

/** Extra-state hooks for MasterFormScreen: names of the linked master rows. */
function useLinkSection({ masterApi, nameKey, listIds, setIds, createRow }) {
  const [rows, reload] = useMasterRows(masterApi)
  const loadExtra = useCallback(async (record) => {
    const [ids, all] = await Promise.all([listIds(record.id), masterApi.list()])
    return namesOf(ids, all, nameKey)
  }, [listIds, masterApi, nameKey])
  const saveExtra = useCallback(async (saved, names) => {
    const all = await masterApi.list()
    const ids = await resolveNames(names ?? [], all, nameKey, createRow)
    await setIds(saved.id, ids)
    await reload()
  }, [masterApi, nameKey, createRow, setIds, reload])
  const activeNames = rows.filter((r) => r.is_active !== false).map((r) => r[nameKey])
  return { activeNames, loadExtra, saveExtra }
}

// -------------------------------------------------------------------------
// Vendor Master (job-work vendors)
// -------------------------------------------------------------------------
export const VENDOR_EMPTY = {
  code: '', name: '', address: '',
  contact_person: '', mobile_no: '', email: '',
  gst_no: '', pan_no: '', udyam_no: '', gst_category: '', tds_applicable: '',
  payment_terms: '', credit_period: '', bank_account_no: '', bank_name: '', ifsc_code: '',
  vendor_type: 'JOBWORK',
  ...APPROVAL_EMPTY,
  is_active: true,
}

export const VENDOR_LIST_COLUMNS = [
  { key: 'code', label: 'Vendor ID' },
  { key: 'name', label: 'Vendor Name' },
  { key: 'vendor_type', label: 'Type', render: (r) => VENDOR_TYPE_LABEL[r.vendor_type] ?? '' },
  { key: 'contact_person', label: 'Contact Person' },
  { key: 'mobile_no', label: 'Mobile Number' },
  { key: 'certification', label: 'Certification' },
  { key: 'cert_expiry_date', label: 'Cert Expiry' },
  { key: 'evaluation_status', label: 'Evaluation' },
  STATUS_COLUMN,
]

const createJobWork = (process) => jobWorkMasterApi.create({ process, is_active: true })

export function VendorsScreen({ common }) {
  const link = useLinkSection({ masterApi: jobWorkMasterApi, nameKey: 'process', listIds: listVendorJobWorkIds, setIds: setVendorJobWorkIds, createRow: createJobWork })
  const sections = [
    {
      icon: Truck, title: '1. Vendor Details', subtitle: 'Core vendor identity', columns: 2, width: 'narrow',
      fields: [
        { key: 'code', label: 'Vendor ID', required: true, lockOnEdit: true },
        { key: 'name', label: 'Vendor Name', required: true },
        { key: 'vendor_type', label: 'Vendor Type', required: true, type: 'select', options: VENDOR_TYPES },
        { key: 'address', label: 'Address', colSpan: true },
      ],
    },
    {
      icon: Phone, title: '2. Contact Information', subtitle: 'Communication details', width: 'narrow',
      fields: [
        { key: 'contact_person', label: 'Contact Person Name' },
        { key: 'mobile_no', label: 'Mobile Number', mobile: true },
        { key: 'email', label: 'Email Address', type: 'email', format: 'email' },
      ],
    },
    {
      icon: ListChecks, title: '3. Job Work Types Performed', subtitle: 'Outsourced operations they handle', width: 'narrow',
      render: ({ extra, setExtra, readOnly, form, mode }) =>
        form.vendor_type === 'SERVICE' ? (
          <p className="basis-full text-xs text-slate-500">Service vendor: not used on job-work DCs. Job work types are cleared on save.</p>
        ) : (
          <LinkPicker key={mode === 'new' ? 'new' : form.id} label="Job Work Types" names={link.activeNames} selected={extra} onChange={setExtra} disabled={readOnly} placeholder="Select job work types..." />
        ),
    },
    statutorySection('4. Statutory & Commercial Details'),
    approvalSection('5. Approval'),
  ]
  // Service vendors keep no job work types.
  const saveExtra = async (saved, names) => {
    await link.saveExtra(saved, saved.vendor_type === 'SERVICE' ? [] : names)
    certChanged()
  }
  return (
    <MasterFormScreen
      {...common}
      title="Vendor Master"
      subtitle="Manage Vendor Information  |  Outsourcing Partners"
      recordType="vendor"
      codeField="code"
      nameField="name"
      emptyForm={VENDOR_EMPTY}
      sections={sections}
      emptyExtra={[]}
      loadExtra={link.loadExtra}
      saveExtra={saveExtra}
      validateExtra={approvalError}
      listColumns={VENDOR_LIST_COLUMNS}
      searchFields={['code', 'name', 'status']}
      api={vendorsApi}
    />
  )
}

// -------------------------------------------------------------------------
// Machine Master
// -------------------------------------------------------------------------
export const MACHINE_EMPTY = {
  code: '', name: '', manufacturer: '', machine_type: '', default_product_id: '',
  model: '', chuck_dia: '', x_axis: '', y_axis: '', fifth_axis: '', dia: '', remarks: '',
  is_active: true,
}

export const MACHINE_LIST_COLUMNS = [
  { key: 'code', label: 'Machine ID' },
  { key: 'name', label: 'Machine Name' },
  { key: 'machine_type', label: 'Category' },
  { key: 'manufacturer', label: 'Manufacturer Name' },
  { key: 'model', label: 'Model' },
  { key: 'default_product_label', label: 'Default Product' },
  STATUS_COLUMN,
]

const createOperation = (name) => operationsApi.create({ name, is_active: true })

export function MachinesScreen({ common }) {
  const [products] = useMasterRows(productsApi)
  const link = useLinkSection({ masterApi: operationsApi, nameKey: 'name', listIds: listMachineOperationIds, setIds: setMachineOperationIds, createRow: createOperation })
  const sections = [
    {
      icon: Factory, title: '1. Machine Details', subtitle: 'Identity and classification', width: 'full',
      fields: [
        { key: 'code', label: 'Machine ID', required: true, lockOnEdit: true },
        { key: 'name', label: 'Machine Name', required: true },
        { key: 'manufacturer', label: 'Manufacturer Name' },
        { key: 'machine_type', label: 'Category', type: 'addNew', options: MACHINE_CATEGORIES },
        // Ours (not in the demo): Production Data Entry pre-fills it.
        { key: 'default_product_id', label: 'Default Product', type: 'searchSelect', options: toOptions(products, 'part_no') },
      ],
    },
    {
      icon: Cog, title: '2. Model Details', subtitle: 'Machine model and specification', columns: 3, width: 'full',
      fields: [
        { key: 'model', label: 'Model' },
        { key: 'chuck_dia', label: 'Chuck Dia' },
        { key: 'x_axis', label: 'X Axis' },
        { key: 'y_axis', label: 'Y Axis' },
        { key: 'fifth_axis', label: '5th Axis' },
        { key: 'dia', label: 'Dia' },
        { key: 'remarks', label: 'Remarks', colSpan: true },
      ],
    },
    {
      icon: Package, title: '3. Nature of Operation', subtitle: 'Operations this machine runs', width: 'full',
      render: ({ extra, setExtra, readOnly, form, mode }) => (
        <LinkPicker key={mode === 'new' ? 'new' : form.id} label="Operations Performed" names={link.activeNames} selected={extra} onChange={setExtra} disabled={readOnly} placeholder="Select operations..." />
      ),
    },
  ]
  return (
    <MasterFormScreen
      {...common}
      title="Machine Master"
      subtitle="Manage Machine Inventory  |  Track Assets & Capabilities"
      recordType="machine"
      codeField="code"
      nameField="name"
      emptyForm={MACHINE_EMPTY}
      sections={sections}
      emptyExtra={[]}
      loadExtra={link.loadExtra}
      saveExtra={link.saveExtra}
      listColumns={MACHINE_LIST_COLUMNS}
      searchFields={['code', 'name', 'machine_type', 'default_product_label', 'status']}
      api={machinesApi}
    />
  )
}
