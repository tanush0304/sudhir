import { useEffect, useMemo, useState } from 'react'
import { ResponsiveContainer, LineChart, Line, ComposedChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { Factory, CircleX, Gauge, ShieldCheck, Truck, Users, Timer } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import Banner from '../../components/Banner'
import SearchableSelect from '../../components/SearchableSelect'
import StatusPill from '../../components/StatusPill'
import { KpiCard, KpiCardRow, formatQty } from '../../components/reports/KpiCard'
import { customersApi } from '../../data/queries/customers'
import { productsApi } from '../../data/queries/products'
import { machinesApi } from '../../data/queries/machines'
import { vendorsApi } from '../../data/queries/vendors'
import { customerSchedulesApi } from '../../data/queries/customerSchedules'
import { listAllRouteSteps } from '../../data/queries/jobWork'
import { listReportRows, listDcPending, listLotAlerts, listInvoicedByMonth, listRmStock } from '../../data/queries/views'
import { lowStockRows } from '../stores/rmRules'
import { dbErrorMessage } from '../../utils/dbErrors'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import { poSummary, dispatchedByMonth, monthLabel } from '../customerOrders/poSummaryRules'
import OverduePill from '../../components/OverduePill'
import { isOverdue, daysOverdue } from '../jobWork/jobWorkRules'
import {
  PRESETS,
  presetRange,
  applyMachine,
  kpis,
  stagePpm,
  ppmTrend,
  pareto,
  pendingAtVendor,
  filterLotAlerts,
  schedulesInRange,
  formatMinutes,
} from './dashboardRules'

const COLORS = { internal: '#1E7BF2', fi: '#22A34A', vendor: '#F7941D', customer: '#E5243B', bar: '#1E7BF2', line: '#E5243B', grid: '#E4EEFA' }
const TICK = { fontSize: 11, fill: '#475569' }
const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs'
const ppmText = (v) => (v === null || v === undefined ? '—' : formatQty(v))
const PARETO_SOURCES = [
  { value: '', label: 'All' },
  { value: 'PRODUCTION', label: 'Production' },
  { value: 'MANUAL', label: 'Manual' },
  { value: 'FI', label: 'Final inspection' },
]

function Panel({ title, subtitle, children, testId }) {
  return (
    <section data-testid={testId} className="overflow-hidden rounded-xl border border-[#CFE2F8] bg-white shadow-[0_2px_8px_rgba(16,60,120,0.06)]">
      <div className="flex flex-wrap items-baseline gap-2 border-b border-[#CFE2F8] bg-brandsky px-3 py-2">
        <h2 className="text-[14px] font-semibold text-brandnavy">{title}</h2>
        {subtitle && <span className="text-[12px] text-slate-500">{subtitle}</span>}
      </div>
      <div className="p-3">{children}</div>
    </section>
  )
}

function SmallTable({ columns, rows, empty, rowKey }) {
  if (!rows.length) return <p className="text-xs text-slate-500">{empty}</p>
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-white">
          <tr className="text-left text-slate-600">
            {columns.map((c) => <th key={c.key} className={`py-1 pr-2 ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[rowKey]} className="border-t border-slate-100">
              {columns.map((c) => <td key={c.key} className={`py-1 pr-2 ${c.right ? 'text-right tabular-nums' : ''}`}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Reports & Dashboard → Dashboard (read-only for every role). Figures come
 * from the sql/013 views; formulas in dashboardRules.js. */
export default function DashboardScreen() {
  const today = todayISO()
  const [filters, setFilters] = useState(() => ({ preset: 'this-month', ...presetRange('this-month', today), customerId: '', productId: '', machineId: '' }))
  const [masters, setMasters] = useState(null)
  const [report, setReport] = useState({ key: null, rows: null, error: null })
  const [loadError, setLoadError] = useState(null)
  const [paretoSource, setParetoSource] = useState('')

  // Masters + all-time stock: once.
  useEffect(() => {
    let live = true
    Promise.all([customersApi.list(), productsApi.list(), machinesApi.list(), vendorsApi.list(), listAllRouteSteps(), listDcPending({ gt: { pending: 0 } }), listLotAlerts(), customerSchedulesApi.list(), listInvoicedByMonth(), listRmStock()])
      .then(([customers, products, machines, vendors, routeSteps, dcPending, lotAlerts, schedules, invoicedByMonth, rmStock]) => {
        if (live) setMasters({ customers, products, machines, vendors, routeSteps, dcPending, lotAlerts, schedules, invoicedByMonth, rmStock })
      })
      .catch((e) => live && setLoadError(dbErrorMessage(e, 'Could not load dashboard data.')))
    return () => {
      live = false
    }
  }, [])

  // Day-grain report rows: again whenever the range / customer / product change.
  const reportKey = `${filters.from}|${filters.to}|${filters.customerId}|${filters.productId}`
  useEffect(() => {
    if (!filters.from || !filters.to) return
    let live = true
    listReportRows({ from: filters.from, to: filters.to, customerId: filters.customerId, productId: filters.productId })
      .then((rows) => live && setReport({ key: reportKey, rows, error: null }))
      .catch((e) => live && setReport({ key: reportKey, rows: null, error: dbErrorMessage(e, 'Could not load report figures.') }))
    return () => {
      live = false
    }
  }, [reportKey, filters.from, filters.to, filters.customerId, filters.productId])

  const labels = useMemo(() => {
    if (!masters) return null
    const map = (rows, f) => new Map(rows.map((r) => [r.id, f(r)]))
    return {
      product: map(masters.products, (p) => [p.part_no, p.name].filter(Boolean).join(' – ')),
      customer: map(masters.customers, (c) => [c.code, c.name].filter(Boolean).join(' – ')),
      vendor: map(masters.vendors, (v) => v.name),
      productsById: map(masters.products, (p) => p),
    }
  }, [masters])

  const loading = report.key !== reportKey || !report.rows
  const shown = useMemo(() => (report.rows ? applyMachine(report.rows, filters.machineId) : null), [report.rows, filters.machineId])
  const k = shown ? kpis(shown) : null
  const stepNames = useMemo(() => {
    if (!masters || !filters.productId) return new Map()
    return new Map(masters.routeSteps.filter((s) => s.product_id === filters.productId).map((s) => [Number(s.step_no), `${s.step_no} – ${s.operation}`]))
  }, [masters, filters.productId])
  const stages = shown ? stagePpm(shown.internal, { byStep: Boolean(filters.productId), stepLabel: (no) => stepNames.get(Number(no)) ?? `Step ${no}` }) : []
  const trend = shown ? ppmTrend(shown).map((t) => ({ ...t, label: monthLabel(`${t.month}-01`) })) : []
  const paretoRows = shown ? pareto(shown.reasons, { source: paretoSource }) : []

  const scope = { customerId: filters.customerId, productId: filters.productId }
  const pending = masters ? pendingAtVendor(masters.dcPending, scope) : []
  const overdueCount = pending.filter(isOverdue).length
  const alerts = masters ? filterLotAlerts(masters.lotAlerts, scope) : []
  const lowStock = masters ? lowStockRows(masters.rmStock) : []
  const poRows = useMemo(() => {
    if (!masters) return []
    const dispatched = dispatchedByMonth(masters.invoicedByMonth.map((m) => ({ customer_id: m.customer_id, product_id: m.product_id, date: m.month, qty: m.qty })))
    return poSummary(schedulesInRange(masters.schedules, { from: filters.from, to: filters.to, customerId: filters.customerId, productId: filters.productId }), { dispatched })
  }, [masters, filters.from, filters.to, filters.customerId, filters.productId])

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, ...(key === 'from' || key === 'to' ? { preset: '' } : {}) }))
  const pickPreset = (preset) => setFilters((f) => ({ ...f, preset, ...presetRange(preset, today) }))
  const stageTip = stages.length ? `Stage-wise PPM (stage rejects ÷ stage taken in):\n${stages.map((s) => `${s.label}: ${ppmText(s.ppm)} (${formatQty(s.rejected)} / ${formatQty(s.takenIn)})`).join('\n')}` : 'No production in this range.'
  const machineNote = filters.machineId ? ' (machine filter not applied)' : ''

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Dashboard" subtitle="Production, quality and despatch at a glance" />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={loadError ?? report.error} />

        <div role="group" aria-label="Dashboard filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Period presets">
            {PRESETS.map((p) => (
              <button key={p.key} type="button" aria-pressed={filters.preset === p.key} onClick={() => pickPreset(p.key)} className={`rounded border px-2.5 py-1 ${filters.preset === p.key ? 'border-brandblue bg-brandblue text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {p.label}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-0.5">
            <span className="text-slate-600">From</span>
            <input type="date" aria-label="Date from" className={INPUT} value={filters.from} max={filters.to} onChange={setFilter('from')} />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-slate-600">To</span>
            <input type="date" aria-label="Date to" className={INPUT} value={filters.to} min={filters.from} onChange={setFilter('to')} />
          </label>
          {masters && (
            <>
              <label className="flex w-52 flex-col gap-0.5">
                <span className="text-slate-600">Customer</span>
                <SearchableSelect aria-label="Filter by customer" options={toOptions(masters.customers, 'code')} value={filters.customerId} onChange={setFilter('customerId')} placeholder="All customers" />
              </label>
              <label className="flex w-52 flex-col gap-0.5">
                <span className="text-slate-600">Product</span>
                <SearchableSelect aria-label="Filter by product" options={toOptions(filters.customerId ? masters.products.filter((p) => p.customer_id === filters.customerId) : masters.products, 'part_no')} value={filters.productId} onChange={setFilter('productId')} placeholder="All products" />
              </label>
              <label className="flex w-52 flex-col gap-0.5">
                <span className="text-slate-600">Machine</span>
                <SearchableSelect aria-label="Filter by machine" options={toOptions(masters.machines, 'code')} value={filters.machineId} onChange={setFilter('machineId')} placeholder="All machines" />
              </label>
            </>
          )}
        </div>

        <KpiCardRow columns={7}>
          <div title="Pieces started: production at each product's first route step (all production when there is no route).">
            <KpiCard label="Produced" value={k?.produced} unit="Nos" icon={Factory} tone="blue" loading={loading} />
          </div>
          <div title="Machine rejects (every step) + manual rejects.">
            <KpiCard label="Rejected" value={k?.rejected} unit="Nos" icon={CircleX} tone="red" loading={loading} />
          </div>
          <div title={`Internal PPM = rejected ÷ produced × 1,000,000.\n${stageTip}`} data-testid="kpi-internal-ppm">
            <KpiCard label="Internal PPM" value={k ? ppmText(k.internalPpm) : null} icon={Gauge} tone="orange" loading={loading} />
          </div>
          <div title={`FI PPM = FI rejected ÷ inspected × 1,000,000${machineNote}.`} data-testid="kpi-fi-ppm">
            <KpiCard label="FI PPM" value={k ? ppmText(k.fiPpm) : null} sub={k ? `${formatQty(k.fiRejected)} / ${formatQty(k.inspected)}` : null} icon={ShieldCheck} tone="green" loading={loading} />
          </div>
          <div title={`Vendor PPM = vendor rejected ÷ pieces returned (received + rejected) × 1,000,000${machineNote}.`} data-testid="kpi-vendor-ppm">
            <KpiCard label="Vendor PPM" value={k ? ppmText(k.vendorPpm) : null} sub={k ? `${formatQty(k.vendorRejected)} / ${formatQty(k.returned)}` : null} icon={Truck} tone="purple" loading={loading} />
          </div>
          <div title={`Customer PPM = complaint qty (open + closed) ÷ invoiced qty × 1,000,000${machineNote}.`} data-testid="kpi-customer-ppm">
            <KpiCard label="Customer PPM" value={k ? ppmText(k.customerPpm) : null} sub={k ? `${formatQty(k.complained)} / ${formatQty(k.invoiced)}` : null} icon={Users} tone="teal" loading={loading} />
          </div>
          <div title="Σ downtime minutes from production logs." data-testid="kpi-downtime">
            <KpiCard label="Downtime" value={k ? formatMinutes(k.downtimeMin) : null} icon={Timer} tone="red" loading={loading} />
          </div>
        </KpiCardRow>

        <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
          <Panel title="PPM trend by month" subtitle="Internal, FI, vendor, customer">
            {trend.length === 0 ? (
              <p className="text-xs text-slate-500">{loading ? 'Loading...' : 'No data for this period.'}</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={COLORS.grid} vertical={false} />
                    <XAxis dataKey="label" tick={TICK} />
                    <YAxis tick={TICK} width={60} tickFormatter={(v) => formatQty(v)} />
                    <Tooltip formatter={(v) => ppmText(v)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="internal" name="Internal" stroke={COLORS.internal} connectNulls dot />
                    <Line type="monotone" dataKey="fi" name="FI" stroke={COLORS.fi} connectNulls dot />
                    <Line type="monotone" dataKey="vendor" name="Vendor" stroke={COLORS.vendor} connectNulls dot />
                    <Line type="monotone" dataKey="customer" name="Customer" stroke={COLORS.customer} connectNulls dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <Panel title="Rejection Pareto" subtitle="Top reasons, cumulative %">
            <div className="mb-2 flex items-center gap-2 text-xs">
              <span className="text-slate-600">Source</span>
              <select aria-label="Pareto source" className={INPUT} value={paretoSource} onChange={(e) => setParetoSource(e.target.value)}>
                {PARETO_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            {paretoRows.length === 0 ? (
              <p className="text-xs text-slate-500">{loading ? 'Loading...' : 'No rejections in this period.'}</p>
            ) : (
              <>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={paretoRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={COLORS.grid} vertical={false} />
                      <XAxis dataKey="reason" tick={TICK} interval={0} />
                      <YAxis yAxisId="qty" tick={TICK} width={50} />
                      <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tick={TICK} width={40} unit="%" />
                      <Tooltip />
                      <Bar yAxisId="qty" dataKey="qty" name="Rejected" fill={COLORS.bar} />
                      <Line yAxisId="pct" type="monotone" dataKey="cumPct" name="Cumulative %" stroke={COLORS.line} dot />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <SmallTable
                  rowKey="reason"
                  rows={paretoRows}
                  empty=""
                  columns={[
                    { key: 'reason', label: 'Reason' },
                    { key: 'qty', label: 'Qty', right: true, render: (r) => formatQty(r.qty) },
                    { key: 'cumPct', label: 'Cum %', right: true, render: (r) => `${r.cumPct}%` },
                  ]}
                />
              </>
            )}
          </Panel>
        </div>

        {masters && labels && (
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-3">
            <Panel title="Pending at vendor" subtitle={`${pending.length} open DCs (all dates)${overdueCount ? ` · ${overdueCount} overdue` : ''}`} testId="pending-at-vendor">
              <SmallTable
                rowKey="dispatch_id"
                rows={pending}
                empty="Nothing pending at vendors."
                columns={[
                  { key: 'dc_no', label: 'DC No' },
                  { key: 'dc_date', label: 'DC date' },
                  { key: 'vendor', label: 'Vendor', render: (r) => labels.vendor.get(r.vendor_id) ?? '' },
                  { key: 'product', label: 'Product', render: (r) => labels.productsById.get(r.product_id)?.part_no ?? '' },
                  { key: 'pending', label: 'Pending', right: true, render: (r) => formatQty(r.pending) },
                  { key: 'age_days', label: 'Age (days)', right: true },
                  { key: 'lead_time_days', label: 'Lead (days)', right: true, render: (r) => r.lead_time_days ?? '—' },
                  { key: 'overdue', label: '', render: (r) => (isOverdue(r) ? <OverduePill days={daysOverdue(r)} /> : '') },
                ]}
              />
            </Panel>
            <Panel title="Lot alerts" subtitle="Available at the first job-work step ≥ lot size" testId="lot-alerts">
              <SmallTable
                rowKey="product_id"
                rows={alerts}
                empty="No lot alerts."
                columns={[
                  { key: 'product', label: 'Product', render: (r) => labels.product.get(r.product_id) ?? '' },
                  { key: 'step', label: 'Step', render: (r) => `${r.step_no} – ${r.operation}` },
                  { key: 'available', label: 'Available', right: true, render: (r) => formatQty(r.available) },
                  { key: 'lot_size', label: 'Lot size', right: true, render: (r) => formatQty(r.lot_size) },
                ]}
              />
            </Panel>
            <Panel title="PO schedule status" subtitle="Months in the date range" testId="po-status">
              <SmallTable
                rowKey="id"
                rows={poRows}
                empty="No schedules in this period."
                columns={[
                  { key: 'month_label', label: 'Month' },
                  { key: 'customer', label: 'Customer', render: (r) => labels.customer.get(r.customer_id) ?? r.customer_label ?? '' },
                  { key: 'product', label: 'Product', render: (r) => labels.productsById.get(r.product_id)?.part_no ?? '' },
                  { key: 'scheduled', label: 'Scheduled', right: true, render: (r) => formatQty(r.scheduled) },
                  { key: 'dispatched', label: 'Dispatched', right: true, render: (r) => formatQty(r.dispatched) },
                  { key: 'balance', label: 'Balance', right: true, render: (r) => formatQty(r.balance) },
                  { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
                ]}
              />
            </Panel>
            <Panel title="Raw material below minimum" subtitle="Current stock (not filtered by date, customer, product or machine)" testId="rm-low-stock">
              <SmallTable
                rowKey="raw_material_id"
                rows={lowStock}
                empty="No raw material is below its minimum."
                columns={[
                  { key: 'rm_code', label: 'RM Code' },
                  { key: 'name', label: 'Name' },
                  { key: 'balance', label: 'Balance', right: true, render: (r) => formatQty(r.balance) },
                  { key: 'min_stock', label: 'Minimum Stock Qty', right: true, render: (r) => formatQty(r.min_stock) },
                  { key: 'shortfall', label: 'Shortfall', right: true, render: (r) => formatQty(r.shortfall) },
                  { key: 'uom', label: 'UoM' },
                ]}
              />
            </Panel>
          </div>
        )}
      </div>
    </div>
  )
}
