import { useEffect, useState } from 'react'
import { Package, Cog, Timer, Clock } from 'lucide-react'
import MasterFormScreen from '../../components/MasterFormScreen'
import ComingSoon from '../../components/ComingSoon'
import { customersApi } from '../../data/queries/customers'
import { vendorsApi } from '../../data/queries/vendors'
import { productsApi } from '../../data/queries/products'
import { machinesApi } from '../../data/queries/machines'
import { jobWorkMasterApi } from '../../data/queries/jobWorkMaster'
import { cycleTimesApi } from '../../data/queries/cycleTimes'
import { shiftsApi } from '../../data/queries/shifts'
import { operationsApi, findOrCreateOperation } from '../../data/queries/operations'
import { NAV_ITEMS, canSeeSubItem, canWrite as canWriteModule } from '../../utils/constants'
import RouteSection from './RouteSection'
import RouteCardButton from './RouteCardButton'
import { cycleMinError, formatCycleMin, leadTimeByProcess } from './routeCardRules'
import { isJobWorkVendor } from './approvalRules'
import RawMaterialMaster from './RawMaterialMaster'
import EmployeeMaster from './EmployeeMaster'
import { listRawMaterials } from '../../data/queries/rawMaterials'
import { CustomersScreen, SuppliersScreen, VendorsScreen, MachinesScreen } from './PartyMasters'
import { toOptions } from '../../utils/masterOptions'


const STATUS_COLUMN = { key: 'status', label: 'Status', type: 'status' }
const INTEGER_GT0 = { integer: true, min: 0, minExclusive: true }
const LEAD_DAYS = { integer: true, min: 0, max: 365 }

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


/** One master screen (App shows the Masters landing tiles when none is picked). */
export default function MastersModule({ activeTab, role }) {
  const canWrite = canWriteModule('masters', role)
  const module = NAV_ITEMS.find((n) => n.key === 'masters')
  const sub = module.subItems.find((s) => s.key === activeTab)
  if (!sub || !canSeeSubItem(sub, role)) return <ComingSoon title="Masters" subtitle="You do not have access to this screen." />

  const common = { pkField: 'id', canWrite, exportFilename: `${activeTab}.csv` }
  switch (activeTab) {
    case 'customer':
      return <CustomersScreen common={common} canWrite={canWrite} />
    case 'supplier':
      return <SuppliersScreen common={common} />
    case 'vendor':
      return <VendorsScreen common={common} />
    case 'job-work':
      return (
        <MasterFormScreen
          {...common}
          title="Job Work Master"
          recordType="process"
          codeField="process"
          nameField="process"
          emptyForm={{ process: '', default_lead_time_days: '', description: '', is_active: true }}
          sections={[
            {
              icon: Cog,
              title: '1. Job Work Process',
              subtitle: 'Used by job-work steps on product routes',
              width: 'full',
              fields: [
                { key: 'process', label: 'Process', required: true },
                { key: 'default_lead_time_days', label: 'Default Lead Time (days)', type: 'number', number: LEAD_DAYS },
                { key: 'description', label: 'Description', colSpan: true },
              ],
            },
          ]}
          listColumns={[{ key: 'process', label: 'Process' }, { key: 'default_lead_time_days', label: 'Lead Time (days)' }, { key: 'description', label: 'Description' }, STATUS_COLUMN]}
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
    case 'product':
      return <ProductsScreen common={common} canWrite={canWrite} />
    case 'machine':
      return <MachinesScreen common={common} />
    case 'raw-material':
      return <RawMaterialMaster common={common} />
    case 'cycle-time':
      return <CycleTimeScreen common={common} />
    case 'employee':
      return <EmployeeMaster common={common} role={role} />
    default:
      return <ComingSoon title={sub.label} />
  }
}

/** Active job-work processes (from "job work master") as dropdown values. */
function useProcesses() {
  const [processes, setProcesses] = useState([])
  const [leadByProcess, setLead] = useState(new Map())
  useEffect(() => {
    let cancelled = false
    jobWorkMasterApi
      .list()
      .then((rows) => {
        if (cancelled) return
        setProcesses(rows.filter((r) => r.is_active !== false).map((r) => r.process))
        setLead(leadTimeByProcess(rows))
      })
      .catch(() => !cancelled && setProcesses([]))
    return () => {
      cancelled = true
    }
  }, [])
  return { names: processes, leadByProcess }
}

/** Operations master rows; active names feed MACHINE / MANUAL route steps. */
function useOperations() {
  const [rows, setRows] = useState([])
  const reload = () => operationsApi.list().then(setRows).catch(() => setRows([]))
  useEffect(() => {
    let cancelled = false
    operationsApi
      .list()
      .then((r) => !cancelled && setRows(r))
      .catch(() => !cancelled && setRows([]))
    return () => {
      cancelled = true
    }
  }, [])
  const names = rows.filter((r) => r.is_active !== false).map((r) => r.name)
  // Add-new from the route step picker: creates the master row, returns its name.
  const add = async (name) => {
    const row = await findOrCreateOperation(name, rows)
    await reload()
    return row.name
  }
  return { names, add }
}

// Raw Material Master rows for the Product Master dropdown (sql/015).
const RM_LIST = { list: listRawMaterials }
// Route default vendor: job-work vendors only (sql/018; service vendors never).
const JOBWORK_VENDORS = { list: async () => (await vendorsApi.list()).filter(isJobWorkVendor) }

function ProductsScreen({ common, canWrite }) {
  const customerOptions = useOptions(customersApi, 'code')
  const vendorOptions = useOptions(JOBWORK_VENDORS, null)
  const machineOptions = useOptions(machinesApi, 'code')
  const processes = useProcesses()
  const operations = useOperations()
  const rmOptions = useOptions(RM_LIST, 'rm_code')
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
      emptyForm={{ part_no: '', name: '', customer_id: '', raw_material_id: '', lot_size: '', is_active: true }}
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
            { key: 'raw_material_id', label: 'Raw Material', type: 'searchSelect', options: (form) => rmOptions.filter((o) => !o.label.endsWith(' (inactive)') || o.value === form.raw_material_id) },
            { key: 'lot_size', label: 'Job-work Lot Size', type: 'number', number: INTEGER_GT0 },
          ],
        },
      ]}
      listColumns={[{ key: 'part_no', label: 'Part No' }, { key: 'name', label: 'Part Name' }, { key: 'customer_label', label: 'Customer' }, { key: 'raw_material_label', label: 'Raw Material' }, { key: 'lot_size', label: 'Lot Size' }, STATUS_COLUMN]}
      searchFields={['part_no', 'name', 'customer_label', 'raw_material_label', 'status']}
      api={productsApi}
      renderAfterSections={({ form, nextNumber }) => (
        <>
          <RouteSection productId={form.id || null} canWrite={canWrite} machineOptions={machineOptions} vendorOptions={vendorOptions} operations={operations.names} onAddOperation={canWrite ? operations.add : undefined} processes={processes.names} leadByProcess={processes.leadByProcess} number={nextNumber} />
          {form.id && <RouteCardButton productId={form.id} />}
        </>
      )}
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
      emptyForm={{ product_id: '', machine_id: '', cycle_time_min: '', is_active: true }}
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
            { key: 'cycle_time_min', label: 'Cycle Time (min)', required: true, type: 'number', number: { min: 0, minExclusive: true, max: 99999.99 } },
          ],
        },
      ]}
      validateExtra={(cleaned, { records }) =>
        records.some((r) => r.id !== cleaned.id && r.product_id === cleaned.product_id && r.machine_id === cleaned.machine_id)
          ? { error: 'This product already has a cycle time on this machine -- edit that one instead.', field: 'machine_id' }
          : cycleMinError(cleaned.cycle_time_min)
            ? { error: cycleMinError(cleaned.cycle_time_min), field: 'cycle_time_min' }
            : null
      }
      listColumns={[{ key: 'part_no', label: 'Part No' }, { key: 'part_name', label: 'Part Name' }, { key: 'machine_label', label: 'Machine' }, { key: 'cycle_time_min', label: 'Cycle Time (min)', render: (r) => formatCycleMin(r.cycle_time_min) }, STATUS_COLUMN]}
      searchFields={['part_no', 'part_name', 'machine_label', 'status']}
      api={cycleTimesApi}
    />
  )
}
