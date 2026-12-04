import { useEffect, useMemo, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { customerSchedulesApi } from '../../data/queries/customerSchedules'
import { customersApi } from '../../data/queries/customers'
import { listInvoicedByMonth } from '../../data/queries/views'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { toOptions } from '../../utils/masterOptions'
import { poSummary, dispatchedByMonth, filterSchedules } from './poSummaryRules'
import ScheduleFilters from './ScheduleFilters'

const COLUMNS = [
  { key: 'month_label', label: 'Month' },
  { key: 'customer_label', label: 'Customer' },
  { key: 'product_label', label: 'Product' },
  { key: 'po_no', label: 'PO No' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'balance', label: 'Balance' },
  { key: 'status', label: 'Status', type: 'status' },
]

/** Customer Orders > PO Summary: read-only scheduled vs dispatched per month. */
export default function PoSummaryScreen() {
  const [schedules, setSchedules] = useState(null)
  const [customers, setCustomers] = useState([])
  const [invoiced, setInvoiced] = useState([]) // v_invoiced_by_month as { customer_id, product_id, date, qty }
  const [error, setError] = useState(null)
  const [filters, setFilters] = useState({ customerId: '', month: '' })
  const [search, setSearch] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.all([customerSchedulesApi.list(), customersApi.list(), listInvoicedByMonth()])
      .then(([s, c, months]) => {
        if (cancelled) return
        setSchedules(s)
        setCustomers(c)
        setInvoiced(months.map((m) => ({ customer_id: m.customer_id, product_id: m.product_id, date: m.month, qty: m.qty })))
      })
      .catch((e) => !cancelled && setError(dbErrorMessage(e, 'Could not load schedules.')))
    return () => {
      cancelled = true
    }
  }, [])

  // Dispatched = invoiced qty per customer + product + invoice month.
  const rows = useMemo(() => (schedules ? poSummary(schedules, { dispatched: dispatchedByMonth(invoiced) }) : []), [schedules, invoiced])
  const q = search.trim().toLowerCase()
  const shown = filterSchedules(rows, filters).filter((r) => !q || ['customer_label', 'product_label', 'po_no', 'month_label', 'status'].some((k) => String(r[k] ?? '').toLowerCase().includes(q)))

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="PO Summary" subtitle="Scheduled vs dispatched (invoiced qty per month)" />
      <ActionToolbar
        showCrudButtons={false}
        onExportExcel={() => exportToCsv(COLUMNS, shown, 'po_summary.csv')}
        onExportPdf={() => exportToPdf(COLUMNS, shown, 'PO Summary', 'po_summary')}
      />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={error} />
        <ScheduleFilters filters={filters} onChange={setFilters} customerOptions={toOptions(customers, 'code')} />
        <RecordsList title="PO Summary" columns={COLUMNS} rows={shown} loading={!schedules && !error} rowKey="id" searchValue={search} onSearchChange={setSearch} searchPlaceholder="Search customer, part, PO..." />
      </div>
    </div>
  )
}
