import { useEffect, useState } from 'react'
import { Building2, Truck, Package, Cog, AlertTriangle, Users, UserCog, Timer, Clock, Hammer } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import ComingSoon from '../../components/ComingSoon'
import { customersApi } from '../../data/queries/customers'
import { vendorsApi } from '../../data/queries/vendors'
import { productsApi } from '../../data/queries/products'
import { machinesApi } from '../../data/queries/machines'
import { reasonsApi, REASON_TYPES } from '../../data/queries/reasons'
import { employeesApi } from '../../data/queries/employees'
import { jobWorkMasterApi } from '../../data/queries/jobWorkMaster'
import { cycleTimesApi } from '../../data/queries/cycleTimes'
import { shiftsApi } from '../../data/queries/shifts'
import { operationsApi } from '../../data/queries/operations'
import { appUsersApi } from '../../data/queries/appUsers'
import { NAV_ITEMS, ROLES, canSeeSubItem, canWrite as canWriteModule } from '../../utils/constants'
import { YES_NO_OPTIONS } from '../../utils/numericFields'
import RouteSection from './RouteSection'
import { toOptions } from '../../utils/masterOptions'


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

/** One master screen (App shows the Masters landing tiles when none is picked). */
export default function MastersModule({ activeTab, role }) {
  const canWrite = canWriteModule('masters', role)
  const module = NAV_ITEMS.find((n) => n.key === 'masters')
  const sub = module.subItems.find((s) => s.key === activeTab)
  if (!sub || !canSeeSubItem(sub, role)) return <ComingSoon title="Masters" subtitle="You do not have access to this screen." />

  const common = { pkField: 'id', canWrite, exportFilename: `${activeTab}.csv` }
  switch (activeTab) {
    case 'customer':
      return (
        <MasterFormScreen
          {...common}
          title="Customer Master"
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
    case 'vendor':
      return (
        <MasterFormScreen
          {...common}
          title="Vendor Master"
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
    case 'job-work':
      return (
        <MasterFormScreen
          {...common}
          title="Job Work Master"
          recordType="process"
          codeField="process"
          nameField="process"
          emptyForm={{ process: '', description: '', is_active: true }}
          sections={[
            {
              icon: Cog,
              title: '1. Job Work Process',
              subtitle: 'Used by job-work steps on product routes',
              width: 'full',
              fields: [
                { key: 'process', label: 'Process', required: true },
                { key: 'description', label: 'Description', colSpan: true },
              ],
            },
          ]}
          listColumns={[{ key: 'process', label: 'Process' }, { key: 'description', label: 'Description' }, STATUS_COLUMN]}
          searchFields={['process', 'description', 'status']}
          api={jobWorkMasterApi}
        />
      )
    case 'shift':
      return (
        <MasterFormScreen
          {...common}
          title="Shift Master"
          subtitle="Regular hours = default shift hours in Production Data Entry"
          recordType="shift"
          codeField="name"
          nameField="name"
          emptyForm={{ name: '', start_time: '', end_time: '', regular_hours: '8', is_active: true }}
          sections={[
            {
              icon: Clock,
              title: '1. Shift Details',
              subtitle: 'End before start = overnight shift',
              width: 'full',
              columns: 2,
              fields: [
                { key: 'name', label: 'Shift Name', required: true },
                { key: 'regular_hours', label: 'Regular Hours', required: true, type: 'number', number: { min: 0, max: 24 } },
                { key: 'start_time', label: 'Start Time', required: true, type: 'time' },
                { key: 'end_time', label: 'End Time', required: true, type: 'time' },
              ],
            },
          ]}
          validateExtra={(cleaned) =>
            Math.round(Number(cleaned.regular_hours) * 10) !== Number(cleaned.regular_hours) * 10
              ? { error: 'Regular hours can have at most one decimal (e.g. 8.5).', field: 'regular_hours' }
              : null
          }
          listColumns={[{ key: 'name', label: 'Shift' }, { key: 'start_time', label: 'Start' }, { key: 'end_time', label: 'End' }, { key: 'regular_hours', label: 'Regular Hours' }, STATUS_COLUMN]}
          searchFields={['name', 'status']}
          api={shiftsApi}
        />
      )
    case 'operations':
      return (
        <MasterFormScreen
          {...common}
          title="Operations Master"
          subtitle="Machine and manual operations used on product routes and in Manual Operations"
          recordType="operation"
          codeField="name"
          nameField="name"
          emptyForm={{ name: '', description: '', is_active: true }}
          sections={[
            {
              icon: Hammer,
              title: '1. Operation',
              width: 'full',
              fields: [
                { key: 'name', label: 'Operation', required: true },
                { key: 'description', label: 'Description', colSpan: true },
              ],
            },
          ]}
          listColumns={[{ key: 'name', label: 'Operation' }, { key: 'description', label: 'Description' }, STATUS_COLUMN]}
          searchFields={['name', 'description', 'status']}
          api={operationsApi}
        />
      )
    case 'product':
      return <ProductsScreen common={common} canWrite={canWrite} />
    case 'machine':
      return <MachinesScreen common={common} />
    case 'cycle-time':
      return <CycleTimeScreen common={common} />
    case 'reasons':
      return (
        <MasterFormScreen
          {...common}
          title="Reasons Master"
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
    case 'employee':
      return (
        <MasterFormScreen
          {...common}
          title="Employee Master"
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
          title="User Management"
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

/** Active job-work processes (from "job work master") as dropdown values. */
function useProcesses() {
  const [processes, setProcesses] = useState([])
  useEffect(() => {
    let cancelled = false
    jobWorkMasterApi
      .list()
      .then((rows) => !cancelled && setProcesses(rows.filter((r) => r.is_active !== false).map((r) => r.process)))
      .catch(() => !cancelled && setProcesses([]))
    return () => {
      cancelled = true
    }
  }, [])
  return processes
}

/** Active operation names (from "operations master") for MACHINE / MANUAL route steps. */
function useOperationNames() {
  const [names, setNames] = useState([])
  useEffect(() => {
    let cancelled = false
    operationsApi
      .list()
      .then((rows) => !cancelled && setNames(rows.filter((r) => r.is_active !== false).map((r) => r.name)))
      .catch(() => !cancelled && setNames([]))
    return () => {
      cancelled = true
    }
  }, [])
  return names
}

function ProductsScreen({ common, canWrite }) {
  const customerOptions = useOptions(customersApi, 'code')
  const vendorOptions = useOptions(vendorsApi, null)
  const machineOptions = useOptions(machinesApi, 'code')
  const processes = useProcesses()
  const operations = useOperationNames()
  return (
    <MasterFormScreen
      {...common}
      title="Product Master"
      recordType="product"
      codeField="part_no"
      nameField="name"
      // Layout follows the demo's Product Master: identity first, then the
      // product's status/ownership, then the per-product sub-table (the
      // route here, where the demo had its bill of materials). Cycle time is
      // per product + machine in Cycle Time Master.
      emptyForm={{ part_no: '', name: '', customer_id: '', raw_material: '', lot_size: '', is_active: true }}
      sections={[
        {
          icon: Package,
          title: '1. Product Details',
          subtitle: 'Core product identity',
          width: 'narrow',
          columns: 1,
          fields: [
            { key: 'part_no', label: 'Part No', required: true },
            { key: 'name', label: 'Part Name', required: true },
          ],
        },
        {
          icon: Package,
          title: '2. Product Status',
          subtitle: 'Customer, material and job-work lot size',
          width: 'wide',
          fields: [
            { key: 'customer_id', label: 'Customer', type: 'searchSelect', options: customerOptions },
            { key: 'raw_material', label: 'Raw Material' },
            { key: 'lot_size', label: 'Job-work Lot Size', type: 'number', number: INTEGER_GT0 },
          ],
        },
      ]}
      listColumns={[{ key: 'part_no', label: 'Part No' }, { key: 'name', label: 'Part Name' }, { key: 'customer_label', label: 'Customer' }, { key: 'raw_material', label: 'Raw Material' }, { key: 'lot_size', label: 'Lot Size' }, STATUS_COLUMN]}
      searchFields={['part_no', 'name', 'customer_label', 'raw_material', 'status']}
      api={productsApi}
      renderAfterSections={({ form, nextNumber }) => (
        <RouteSection productId={form.id || null} canWrite={canWrite} machineOptions={machineOptions} vendorOptions={vendorOptions} operations={operations} processes={processes} number={nextNumber} />
      )}
    />
  )
}

function MachinesScreen({ common }) {
  const productOptions = useOptions(productsApi, 'part_no')
  return (
    <MasterFormScreen
      {...common}
      title="Machine Master"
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

/** Cycle Time Master: one cycle time per product + machine (demo layout:
 * pick the part, its name fills in, then machine and time). */
function CycleTimeScreen({ common }) {
  const [products, setProducts] = useState([])
  const [machines, setMachines] = useState([])
  useEffect(() => {
    let cancelled = false
    Promise.all([productsApi.list(), machinesApi.list()])
      .then(([p, m]) => {
        if (cancelled) return
        setProducts(p)
        setMachines(m)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  const productById = new Map(products.map((p) => [p.id, p]))
  const machineById = new Map(machines.map((m) => [m.id, m]))
  return (
    <MasterFormScreen
      {...common}
      title="Cycle Time Master"
      subtitle="Cycle time per product + machine | Used for the capacity warning in Production Data Entry"
      recordType="cycle time"
      codeField={null}
      nameField="part_no"
      emptyForm={{ product_id: '', machine_id: '', cycle_time_sec: '', is_active: true }}
      sections={[
        {
          icon: Timer,
          title: '1. Cycle Time Details',
          subtitle: 'One row per product + machine',
          width: 'full',
          columns: 3,
          fields: [
            { key: 'product_id', label: 'Part No', required: true, type: 'searchSelect', options: toOptions(products, 'part_no') },
            { key: 'part_name', label: 'Part Name', type: 'display', value: (form) => productById.get(form.product_id)?.name },
            { key: 'machine_id', label: 'Machine', required: true, type: 'searchSelect', options: toOptions(machines, 'code') },
            { key: 'machine_type', label: 'Machine Type', type: 'display', value: (form) => machineById.get(form.machine_id)?.machine_type },
            { key: 'cycle_time_sec', label: 'Cycle Time (sec)', required: true, type: 'number', number: { min: 0, minExclusive: true, max: 999999.99 } },
          ],
        },
      ]}
      validateExtra={(cleaned, { records }) =>
        records.some((r) => r.id !== cleaned.id && r.product_id === cleaned.product_id && r.machine_id === cleaned.machine_id)
          ? { error: 'This product already has a cycle time on this machine -- edit that one instead.', field: 'machine_id' }
          : null
      }
      listColumns={[{ key: 'part_no', label: 'Part No' }, { key: 'part_name', label: 'Part Name' }, { key: 'machine_label', label: 'Machine' }, { key: 'cycle_time_sec', label: 'Cycle Time (sec)' }, STATUS_COLUMN]}
      searchFields={['part_no', 'part_name', 'machine_label', 'status']}
      api={cycleTimesApi}
    />
  )
}
