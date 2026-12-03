import { useEffect, useState } from 'react'
import { Building2, Truck, Package, Cog, AlertTriangle, Users, UserCog } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import ModuleLanding from '../../components/ModuleLanding'
import ComingSoon from '../../components/ComingSoon'
import { customersApi } from '../../data/queries/customers'
import { vendorsApi } from '../../data/queries/vendors'
import { productsApi } from '../../data/queries/products'
import { machinesApi } from '../../data/queries/machines'
import { reasonsApi, REASON_TYPES } from '../../data/queries/reasons'
import { employeesApi } from '../../data/queries/employees'
import { appUsersApi } from '../../data/queries/appUsers'
import { NAV_ITEMS, ROLES, canSeeSubItem, canWrite as canWriteModule } from '../../utils/constants'
import { moduleTheme } from '../../theme/moduleTheme'
import { YES_NO_OPTIONS } from '../../utils/numericFields'
import JobWorkStepsSection from './JobWorkStepsSection'
import { toOptions } from '../../utils/masterOptions'

const ICONS = { customers: Building2, vendors: Truck, products: Package, machines: Cog, reasons: AlertTriangle, employees: Users, users: UserCog }

const STATUS_COLUMN = { key: 'status', label: 'Status', type: 'status' }
const INTEGER_GT0 = { integer: true, min: 0, minExclusive: true }

function useOptions(api, codeKey, nameKey) {
  const [options, setOptions] = useState([])
  useEffect(() => {
    let cancelled = false
    api
      .list()
      .then((rows) => !cancelled && setOptions(toOptions(rows, codeKey, nameKey)))
      .catch(() => !cancelled && setOptions([]))
    return () => {
      cancelled = true
    }
  }, [api, codeKey, nameKey])
  return options
}

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: r.replace('_', ' ') }))

export default function MastersModule({ activeTab, role, onSelect }) {
  const canWrite = canWriteModule('masters', role)
  const module = NAV_ITEMS.find((n) => n.key === 'masters')

  if (!activeTab) {
    const tiles = module.subItems
      .filter((s) => canSeeSubItem(s, role))
      .map((s) => ({ ...s, icon: ICONS[s.key], theme: moduleTheme('masters') }))
    return <ModuleLanding title="Masters" tiles={tiles} onSelect={(tile) => onSelect(tile.key)} />
  }

  const sub = module.subItems.find((s) => s.key === activeTab)
  if (!sub || !canSeeSubItem(sub, role)) return <ComingSoon title="Masters" subtitle="You do not have access to this screen." />

  const common = { pkField: 'id', canWrite, exportFilename: `${activeTab}.csv` }
  switch (activeTab) {
    case 'customers':
      return (
        <MasterFormScreen
          {...common}
          title="Customers"
          recordType="customer"
          codeField="code"
          nameField="name"
          emptyForm={{ code: '', name: '', gst_no: '', address: '', is_active: true }}
          sections={[
            {
              icon: Building2,
              title: '1. Customer Details',
              width: 'full',
              columns: 2,
              fields: [
                { key: 'code', label: 'Code', required: true },
                { key: 'name', label: 'Name', required: true },
                { key: 'gst_no', label: 'GST No' },
                { key: 'address', label: 'Address', colSpan: true },
              ],
            },
          ]}
          listColumns={[{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'gst_no', label: 'GST No' }, { key: 'address', label: 'Address' }, STATUS_COLUMN]}
          searchFields={['code', 'name', 'gst_no', 'status']}
          api={customersApi}
        />
      )
    case 'vendors':
      return (
        <MasterFormScreen
          {...common}
          title="Vendors"
          recordType="vendor"
          codeField={null}
          nameField="name"
          emptyForm={{ name: '', process: '', gst_no: '', address: '', is_active: true }}
          sections={[
            {
              icon: Truck,
              title: '1. Vendor Details',
              width: 'full',
              fields: [
                { key: 'name', label: 'Name', required: true },
                { key: 'process', label: 'Process' },
                { key: 'gst_no', label: 'GST No' },
                { key: 'address', label: 'Address', colSpan: true },
              ],
            },
          ]}
          listColumns={[{ key: 'name', label: 'Name' }, { key: 'process', label: 'Process' }, { key: 'gst_no', label: 'GST No' }, STATUS_COLUMN]}
          searchFields={['name', 'process', 'gst_no', 'status']}
          api={vendorsApi}
        />
      )
    case 'products':
      return <ProductsScreen common={common} canWrite={canWrite} />
    case 'machines':
      return <MachinesScreen common={common} />
    case 'reasons':
      return (
        <MasterFormScreen
          {...common}
          title="Reasons"
          recordType="reason"
          codeField={null}
          nameField="reason"
          emptyForm={{ reason_type: '', reason: '', is_active: true }}
          sections={[
            {
              icon: AlertTriangle,
              title: '1. Reason',
              width: 'full',
              fields: [
                { key: 'reason_type', label: 'Type', required: true, type: 'select', options: REASON_TYPES },
                { key: 'reason', label: 'Reason', required: true },
              ],
            },
          ]}
          listColumns={[{ key: 'reason_type', label: 'Type' }, { key: 'reason', label: 'Reason' }, STATUS_COLUMN]}
          searchFields={['reason_type', 'reason', 'status']}
          api={reasonsApi}
        />
      )
    case 'employees':
      return (
        <MasterFormScreen
          {...common}
          title="Employees"
          recordType="employee"
          codeField="code"
          nameField="name"
          emptyForm={{ name: '', code: '', is_active: true }}
          sections={[
            {
              icon: Users,
              title: '1. Employee (operator)',
              width: 'full',
              fields: [
                { key: 'name', label: 'Name', required: true },
                { key: 'code', label: 'Code' },
              ],
            },
          ]}
          listColumns={[{ key: 'name', label: 'Name' }, { key: 'code', label: 'Code' }, STATUS_COLUMN]}
          searchFields={['name', 'code', 'status']}
          api={employeesApi}
        />
      )
    case 'users':
      return (
        <MasterFormScreen
          {...common}
          canWrite={role === 'admin'}
          allowCreate={false}
          title="Users"
          recordType="user"
          codeField={null}
          nameField="full_name"
          emptyForm={{ full_name: '', employee_code: '', role: '', is_active: 'true', access_until: '' }}
          sections={[
            {
              icon: UserCog,
              title: '1. User Access',
              subtitle: 'Users are created by signing up. Select one from the list to change access.',
              width: 'full',
              columns: 3,
              fields: [
                { key: 'full_name', label: 'Full Name', readOnly: true },
                { key: 'employee_code', label: 'Employee Code', readOnly: true },
                { key: 'role', label: 'Role', required: true, type: 'select', options: ROLE_OPTIONS },
                { key: 'is_active', label: 'Active', required: true, type: 'select', options: YES_NO_OPTIONS },
                { key: 'access_until', label: 'Access Until', type: 'date' },
              ],
            },
          ]}
          listColumns={[{ key: 'full_name', label: 'Full Name' }, { key: 'employee_code', label: 'Employee Code' }, { key: 'role', label: 'Role' }, { key: 'access_until', label: 'Access Until' }, STATUS_COLUMN]}
          searchFields={['full_name', 'employee_code', 'role', 'status']}
          api={appUsersApi}
        />
      )
    default:
      return <ComingSoon title={sub.label} />
  }
}

function ProductsScreen({ common, canWrite }) {
  const customerOptions = useOptions(customersApi, 'code')
  const vendorOptions = useOptions(vendorsApi, null)
  return (
    <MasterFormScreen
      {...common}
      title="Products"
      recordType="product"
      codeField="part_no"
      nameField="name"
      emptyForm={{ part_no: '', name: '', customer_id: '', raw_material: '', cycle_time_sec: '', lot_size: '', is_active: true }}
      sections={[
        {
          icon: Package,
          title: '1. Product Details',
          width: 'wide',
          fields: [
            { key: 'part_no', label: 'Part No', required: true },
            { key: 'name', label: 'Name', required: true },
            { key: 'customer_id', label: 'Customer', type: 'searchSelect', options: customerOptions },
            { key: 'raw_material', label: 'Raw Material' },
          ],
        },
        {
          icon: Cog,
          title: '2. Production',
          width: 'narrow',
          columns: 1,
          fields: [
            { key: 'cycle_time_sec', label: 'Cycle Time (sec)', type: 'number', number: { min: 0, minExclusive: true, max: 999999.99 } },
            { key: 'lot_size', label: 'Job-work Lot Size', type: 'number', number: INTEGER_GT0 },
          ],
        },
      ]}
      listColumns={[{ key: 'part_no', label: 'Part No' }, { key: 'name', label: 'Name' }, { key: 'customer_label', label: 'Customer' }, { key: 'cycle_time_sec', label: 'Cycle Time (sec)' }, { key: 'lot_size', label: 'Lot Size' }, STATUS_COLUMN]}
      searchFields={['part_no', 'name', 'customer_label', 'raw_material', 'status']}
      api={productsApi}
      renderAfterSections={({ form, nextNumber }) => (
        <JobWorkStepsSection productId={form.id || null} canWrite={canWrite} vendorOptions={vendorOptions} number={nextNumber} />
      )}
    />
  )
}

function MachinesScreen({ common }) {
  const productOptions = useOptions(productsApi, 'part_no')
  return (
    <MasterFormScreen
      {...common}
      title="Machines"
      recordType="machine"
      codeField="code"
      nameField="name"
      emptyForm={{ code: '', name: '', machine_type: '', default_product_id: '', is_active: true }}
      sections={[
        {
          icon: Cog,
          title: '1. Machine Details',
          width: 'full',
          fields: [
            { key: 'code', label: 'Code', required: true },
            { key: 'name', label: 'Name' },
            { key: 'machine_type', label: 'Machine Type', type: 'addNew', options: ['CNC', 'VMC', 'Sliding head', 'Milling'] },
            { key: 'default_product_id', label: 'Default Product', type: 'searchSelect', options: productOptions },
          ],
        },
      ]}
      listColumns={[{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'machine_type', label: 'Type' }, { key: 'default_product_label', label: 'Default Product' }, STATUS_COLUMN]}
      searchFields={['code', 'name', 'machine_type', 'default_product_label', 'status']}
      api={machinesApi}
    />
  )
}
