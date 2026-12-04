import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileText, GitBranch, MessageSquareWarning, Paperclip } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput, SelectInput } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { customersApi } from '../../data/queries/customers'
import { productsApi } from '../../data/queries/products'
import { vendorsApi } from '../../data/queries/vendors'
import { machinesApi } from '../../data/queries/machines'
import { shiftsApi } from '../../data/queries/shifts'
import { reasonsApi } from '../../data/queries/reasons'
import { listDispatches, listReceipts, listAllRouteSteps } from '../../data/queries/jobWork'
import { listInvoiceHeaders, listInvoiceItems, listInvoiceSources } from '../../data/queries/invoices'
import { getCurrentUserId } from '../../data/queries/currentUser'
import {
  listComplaints,
  insertComplaint,
  updateComplaint,
  uploadComplaintAttachment,
  attachmentUrl,
  listProductionInRange,
} from '../../data/queries/customerComplaints'
import { routesByProduct } from '../route/stageStock'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import {
  STATUSES,
  ATTACHMENT_ACCEPT,
  attachmentType,
  attachmentPath,
  attachmentName,
  blankComplaint,
  findInvoice,
  invoiceLines,
  checkComplaint,
  toComplaintPayload,
  traceLine,
  spanOf,
  logsInRanges,
  complaintRows,
  filterComplaints,
  customerPpm,
} from './complaintRules'

const LIST_COLUMNS = [
  { key: 'complaint_date', label: 'Complaint Date' },
  { key: 'invoice_no', label: 'Invoice No' },
  { key: 'customer_label', label: 'Customer' },
  { key: 'product_label', label: 'Product' },
  { key: 'rejected_qty', label: 'Rejected Qty' },
  { key: 'status', label: 'Status', type: 'status' },
  { key: 'reason', label: 'Reason' },
]
const EMPTY_FILTERS = { search: '', customerId: '', productId: '', status: '', from: '', to: '' }
const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-50'
const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN'))
const txt = (v) => (v === null || v === undefined || v === '' ? '—' : v)

/** Quality → Customer Complaint: a complaint against one invoice line, with
 * the line's traceability back to production (layout after the demo's
 * complaint registration screen: numbered sections, then the list). */
export default function CustomerComplaintScreen({ role }) {
  const canWrite = canWriteModule('quality', role)
  const [raw, setRaw] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(() => blankComplaint(todayISO()))
  const [mode, setMode] = useState('new') // new | view | edit
  const [fileKey, setFileKey] = useState(0)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [saving, setSaving] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [trace, setTrace] = useState({ key: null, logs: [], error: null })
  const fieldError = useFieldError(error, setError)
  const readOnly = !canWrite || mode === 'view'

  const reload = useCallback(async () => {
    setLoadError(null)
    try {
      const [customers, products, vendors, machines, shifts, reasons, routeSteps, dispatches, receipts, headers, items, sources, complaints] = await Promise.all([
        customersApi.list(),
        productsApi.list(),
        vendorsApi.list(),
        machinesApi.list(),
        shiftsApi.list(),
        reasonsApi.list(),
        listAllRouteSteps(),
        listDispatches(),
        listReceipts(),
        listInvoiceHeaders(),
        listInvoiceItems(),
        listInvoiceSources(),
        listComplaints(),
      ])
      setRaw({ customers, products, vendors, machines, shifts, reasons, routeSteps, dispatches, receipts, headers, items, sources, complaints })
    } catch (e) {
      setLoadError(dbErrorMessage(e, 'Could not load complaint data.'))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const data = useMemo(() => {
    if (!raw) return null
    const byId = (rows) => new Map(rows.map((r) => [r.id, r]))
    const customersById = byId(raw.customers)
    const productsById = byId(raw.products)
    const headersById = byId(raw.headers)
    const itemsById = byId(raw.items)
    const routes = routesByProduct(raw.routeSteps)
    const customerLabel = (id) => {
      const c = customersById.get(id)
      return c ? [c.code, c.name].filter(Boolean).join(' – ') : ''
    }
    const productLabel = (id) => {
      const p = productsById.get(id)
      return p ? [p.part_no, p.name].filter(Boolean).join(' – ') : ''
    }
    return {
      ...raw,
      headersById,
      customerLabel,
      productLabel,
      machinesById: byId(raw.machines),
      shiftsById: byId(raw.shifts),
      traceCtx: {
        isJobWork: (productId) => {
          const r = routes.get(productId) ?? []
          return r[r.length - 1]?.step_type === 'JOBWORK'
        },
        sources: raw.sources,
        receipts: raw.receipts,
        dispatchesById: byId(raw.dispatches),
        vendorsById: byId(raw.vendors),
      },
      rows: complaintRows(raw.complaints, { itemsById, headersById, customerLabel, productLabel }),
      customerOptions: toOptions(raw.customers, 'code'),
      productOptions: toOptions(raw.products, 'part_no'),
      reasonNames: [...new Set(raw.reasons.filter((r) => r.reason_type === 'REJECTION' && r.is_active !== false).map((r) => r.reason))],
    }
  }, [raw])

  const invoice = data ? findInvoice(data.headers, form.invoice_no) : null
  const lines = useMemo(() => (data && invoice ? invoiceLines(data.items, invoice.id, data.complaints, form.id) : []), [data, invoice, form.id])
  const line = lines.find((l) => l.id === form.invoice_item_id) ?? null
  const lineTrace = useMemo(() => (data && line ? traceLine(line, data.traceCtx) : null), [data, line])
  const traceKey = line && lineTrace ? `${line.id}|${lineTrace.ranges.map((r) => `${r.from}:${r.to}`).join(',')}` : null

  // Production logs for the picked line: one query over the span of its
  // ranges. lineTrace is memoised, so this re-runs only on a new line / reload.
  const traceProduct = line?.product_id
  const traceRanges = lineTrace?.ranges
  useEffect(() => {
    if (!traceKey) return
    const span = spanOf(traceRanges)
    if (!span) {
      setTrace({ key: traceKey, logs: [], error: null })
      return
    }
    let live = true
    listProductionInRange(traceProduct, span.from, span.to)
      .then((logs) => live && setTrace({ key: traceKey, logs: logsInRanges(logs, traceProduct, traceRanges), error: null }))
      .catch((e) => live && setTrace({ key: traceKey, logs: [], error: dbErrorMessage(e, 'Could not load production logs.') }))
    return () => {
      live = false
    }
  }, [traceKey, traceProduct, traceRanges])

  function patchForm(patch) {
    setSuccess(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const set = (key) => (e) => patchForm({ [key]: e.target.value })

  function startNew() {
    setForm(blankComplaint(todayISO()))
    setMode('new')
    setFileKey((k) => k + 1)
    setError(null)
    setSuccess(null)
  }

  function handleRowClick(row) {
    setForm({
      id: row.id,
      invoice_no: row.invoice_no,
      invoice_item_id: row.invoice_item_id,
      complaint_date: row.complaint_date,
      rejected_qty: String(row.rejected_qty),
      reason: row.reason ?? '',
      status: row.status,
      remarks: row.remarks ?? '',
      attachment_url: row.attachment_url ?? '',
      file: null,
    })
    setMode('view')
    setFileKey((k) => k + 1)
    setError(null)
    setSuccess(null)
  }

  async function openAttachment() {
    try {
      window.open(await attachmentUrl(form.attachment_url), '_blank', 'noopener')
    } catch (e) {
      setError(dbErrorMessage(e, 'Could not open the attachment.'))
    }
  }

  async function handleSave() {
    setSuccess(null)
    const errors = checkComplaint(form, { invoice, lines, today: todayISO() })
    if (errors.length) {
      fieldError.fail(errors[0].field, errors[0].message)
      return
    }
    setSaving(true)
    setError(null)
    const payload = toComplaintPayload(form)
    let saved = null
    try {
      saved = form.id ? await updateComplaint(form.id, payload) : await insertComplaint(payload, await getCurrentUserId())
      if (form.file) {
        const path = attachmentPath(saved.id, form.file.name)
        await uploadComplaintAttachment(path, form.file, attachmentType(form.file))
        await updateComplaint(saved.id, { attachment_url: path })
      }
      await reload()
      const no = invoice.invoice_no
      startNew()
      setSuccess(`Complaint on invoice ${no} saved.`)
    } catch (e) {
      if (saved) {
        await reload()
        setForm((f) => ({ ...f, id: saved.id }))
        setMode('edit')
        setError(`The complaint was saved, but the attachment was not: ${dbErrorMessage(e)}`)
      } else {
        setError(dbErrorMessage(e))
      }
    } finally {
      setSaving(false)
    }
  }

  const rows = data ? filterComplaints(data.rows, filters) : []
  const ppm = data ? customerPpm(data.rows, data.items, data.headersById, filters) : null
  const hasFilters = filters.customerId || filters.productId || filters.status || filters.from || filters.to
  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))
  const lineLocked = readOnly || mode === 'edit'

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Customer Complaint" subtitle={canWrite ? 'Complaints against invoice lines, traced back to production' : 'Read-only access'} />
      <FieldErrorProvider value={fieldError}>
        <ActionToolbar
          showCrudButtons={canWrite}
          showDelete={false}
          saving={saving}
          onNew={startNew}
          onSave={handleSave}
          onClear={startNew}
          onEdit={() => setMode('edit')}
          canEdit={canWrite && mode === 'view'}
          canSave={!readOnly && !saving && Boolean(data)}
          onExportExcel={() => exportToCsv(LIST_COLUMNS, rows, 'customer_complaints.csv')}
          onExportPdf={() => exportToPdf(LIST_COLUMNS, rows, 'Customer Complaints', 'customer_complaints')}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
          <Banner tone="error" message={loadError} />
          <Banner tone="error" message={error} onClose={() => setError(null)} />
          {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}
          {mode === 'view' && <p className="rounded border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">Saved complaint (view only).{canWrite ? ' Click Edit to change status, qty or remarks, or New to enter another.' : ''}</p>}

          {!data ? (
            !loadError && <p className="text-sm text-slate-500">Loading...</p>
          ) : (
            <>
              <FormSection icon={FileText} title="1. Invoice" subtitle="Enter the invoice no, then pick the line complained about" columns={2}>
                <Field label="Invoice No" required name="invoice_no">
                  <TextInput aria-label="Invoice No" value={form.invoice_no} onChange={(e) => patchForm({ invoice_no: e.target.value, invoice_item_id: '' })} disabled={lineLocked} />
                </Field>
                <Field label="Invoice Date" name="invoice_date">
                  <TextInput aria-label="Invoice date" value={invoice?.invoice_date ?? ''} disabled readOnly />
                </Field>
                <Field label="Customer" name="customer" width="long">
                  <TextInput aria-label="Invoice customer" value={invoice ? data.customerLabel(invoice.customer_id) : ''} disabled readOnly />
                </Field>
                <div data-field="invoice_item_id" className="basis-full overflow-x-auto">
                  {!form.invoice_no.trim() ? (
                    <p className="text-xs text-slate-500">Enter an invoice no to see its lines.</p>
                  ) : !invoice ? (
                    <p className="text-xs text-red-700">No invoice with this number.</p>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-600">
                          <th className="w-8 py-1 pr-2" />
                          <th className="py-1 pr-2">Product</th>
                          <th className="w-24 py-1 pr-2 text-right">Qty</th>
                          <th className="w-28 py-1 pr-2 text-right">In complaints</th>
                          <th className="w-24 py-1 pr-2 text-right">Left</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l, i) => (
                          <tr key={l.id} className={`border-t border-slate-100 ${l.id === form.invoice_item_id ? 'bg-sky-50' : ''}`}>
                            <td className="py-1.5 pr-2">
                              <input type="radio" name="invoice-line" aria-label={`Pick line ${i + 1}`} checked={l.id === form.invoice_item_id} onChange={() => patchForm({ invoice_item_id: l.id })} disabled={lineLocked} />
                            </td>
                            <td className="py-1.5 pr-2">{data.productLabel(l.product_id)}</td>
                            <td className="py-1.5 pr-2 text-right">{fmt(l.qty)}</td>
                            <td className="py-1.5 pr-2 text-right">{fmt(l.complained)}</td>
                            <td className="py-1.5 pr-2 text-right font-medium" data-testid={`left-${i + 1}`}>{fmt(l.left)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </FormSection>

              <FormSection icon={MessageSquareWarning} title="2. Complaint" subtitle="Total rejected qty per line can't exceed the line qty" columns={2}>
                <Field label="Complaint Date" required name="complaint_date">
                  <TextInput aria-label="Complaint date" type="date" value={form.complaint_date} min={invoice?.invoice_date} max={todayISO()} onChange={set('complaint_date')} disabled={readOnly} />
                </Field>
                <Field label="Rejected Qty" required name="rejected_qty">
                  <TextInput aria-label="Rejected qty" type="number" min="1" value={form.rejected_qty} onChange={set('rejected_qty')} disabled={readOnly} />
                </Field>
                <Field label="Reason" name="reason" width="long">
                  <TextInput aria-label="Reason" list="complaint-reasons" value={form.reason} onChange={set('reason')} disabled={readOnly} />
                  <datalist id="complaint-reasons">
                    {data.reasonNames.map((r) => <option key={r} value={r} />)}
                  </datalist>
                </Field>
                <Field label="Status" required name="status">
                  <SelectInput aria-label="Status" value={form.status} onChange={set('status')} disabled={readOnly} options={STATUSES.map((s) => ({ value: s, label: s }))} />
                </Field>
                <Field label="Attachment" name="attachment" width="long">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {form.attachment_url && (
                      <button type="button" onClick={openAttachment} className="inline-flex items-center gap-1 text-brandblue underline">
                        <Paperclip size={12} /> {attachmentName(form.attachment_url)}
                      </button>
                    )}
                    {!readOnly && (
                      <input key={fileKey} aria-label="Attachment file" type="file" accept={ATTACHMENT_ACCEPT} onChange={(e) => patchForm({ file: e.target.files?.[0] ?? null })} className="text-xs" />
                    )}
                    {readOnly && !form.attachment_url && <span className="text-slate-400">None</span>}
                  </div>
                </Field>
                <Field label="Remarks" name="remarks" width="long">
                  <TextInput aria-label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
                </Field>
              </FormSection>

              {line && lineTrace && (
                <TracePanel line={line} trace={lineTrace} logs={trace.key === traceKey ? trace : null} data={data} />
              )}

              <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <label className="flex w-56 flex-col gap-0.5">
                  <span className="text-slate-600">Customer</span>
                  <SearchableSelect aria-label="Filter by customer" options={data.customerOptions} value={filters.customerId} onChange={setFilter('customerId')} placeholder="All customers" />
                </label>
                <label className="flex w-56 flex-col gap-0.5">
                  <span className="text-slate-600">Product</span>
                  <SearchableSelect aria-label="Filter by product" options={data.productOptions} value={filters.productId} onChange={setFilter('productId')} placeholder="All products" />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Status</span>
                  <select aria-label="Filter by status" className={INPUT} value={filters.status} onChange={setFilter('status')}>
                    <option value="">All</option>
                    {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date from</span>
                  <input type="date" aria-label="Date from" className={INPUT} value={filters.from} onChange={setFilter('from')} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date to</span>
                  <input type="date" aria-label="Date to" className={INPUT} value={filters.to} onChange={setFilter('to')} />
                </label>
                {hasFilters && (
                  <button type="button" onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, search: f.search }))} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Clear filters</button>
                )}
              </div>

              <div aria-label="Complaint summary" className="flex flex-wrap gap-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <span>Complaints: <b>{fmt(rows.length)}</b></span>
                <span>Open: <b>{fmt(rows.filter((r) => r.status === 'OPEN').length)}</b></span>
                <span>Complaint rejected qty: <b>{fmt(ppm.complained)}</b></span>
                <span>Invoiced qty: <b>{fmt(ppm.invoiced)}</b></span>
                <span title="Complaint rejected qty / invoiced qty × 1,000,000 for the customer, product and date filters (status and search not applied)">
                  Customer PPM: <b data-testid="customer-ppm">{ppm.ppm === null ? '—' : fmt(ppm.ppm)}</b>
                </span>
              </div>

              <RecordsList
                title="Customer Complaints"
                columns={LIST_COLUMNS}
                rows={rows}
                rowKey="id"
                selectedKey={form.id}
                onRowClick={handleRowClick}
                searchValue={filters.search}
                onSearchChange={(search) => setFilters((f) => ({ ...f, search }))}
                searchPlaceholder="Search invoice no, customer, product, reason..."
              />
            </>
          )}
        </div>
      </FieldErrorProvider>
    </div>
  )
}

/** Read-only: invoice line → receipts → outward DCs → production range → logs. */
function TracePanel({ line, trace, logs, data }) {
  const machine = (id) => {
    const m = data.machinesById.get(id)
    return m ? [m.code, m.name].filter(Boolean).join(' – ') : '—'
  }
  const shift = (id) => data.shiftsById.get(id)?.name ?? '—'
  const totals = (logs?.logs ?? []).reduce((t, l) => ({ produced: t.produced + (Number(l.produced_qty) || 0), rejected: t.rejected + (Number(l.rejected_qty) || 0) }), { produced: 0, rejected: 0 })
  return (
    <FormSection icon={GitBranch} title="3. Traceability" subtitle={`${data.productLabel(line.product_id)} — ${trace.kind === 'JOBWORK' ? 'job-work line: inward receipts → outward DCs → production' : 'in-house line: production range on the invoice line'}`} columns={1}>
      <div className="basis-full space-y-3 text-xs" aria-label="Traceability">
        {trace.kind === 'JOBWORK' ? (
          trace.receipts.length === 0 ? (
            <p className="text-slate-500">No inward receipts recorded on this invoice line.</p>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="text-left text-slate-600">
                  <th className="py-1 pr-2">Receipt date</th>
                  <th className="py-1 pr-2">Vendor DC</th>
                  <th className="py-1 pr-2 text-right">Qty on invoice</th>
                  <th className="py-1 pr-2">Outward DC</th>
                  <th className="py-1 pr-2">DC date</th>
                  <th className="py-1 pr-2">Vendor</th>
                  <th className="py-1 pr-2">Step</th>
                  <th className="py-1 pr-2">Production range</th>
                </tr>
              </thead>
              <tbody>
                {trace.receipts.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="py-1 pr-2">{txt(r.receipt_date)}</td>
                    <td className="py-1 pr-2">{txt(r.vendor_dc_no)}</td>
                    <td className="py-1 pr-2 text-right">{fmt(r.qty)}</td>
                    <td className="py-1 pr-2 font-medium">{txt(r.dc_no)}</td>
                    <td className="py-1 pr-2">{txt(r.dc_date)}</td>
                    <td className="py-1 pr-2">{txt(r.vendor)}</td>
                    <td className="py-1 pr-2">{txt(r.step_no)}</td>
                    <td className="py-1 pr-2">{r.prod_from && r.prod_to ? `${r.prod_from} to ${r.prod_to}` : 'Not recorded'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          <p>Production range: <b>{trace.prod_from && trace.prod_to ? `${trace.prod_from} to ${trace.prod_to}` : 'Not recorded on the invoice line'}</b></p>
        )}

        <div>
          <p className="mb-1 font-medium text-slate-700">Production logs in {trace.ranges.length > 1 ? 'these ranges' : 'this range'}</p>
          {trace.ranges.length === 0 ? (
            <p className="text-slate-500">No production range to trace.</p>
          ) : !logs ? (
            <p className="text-slate-500">Loading...</p>
          ) : logs.error ? (
            <p className="text-red-700">{logs.error}</p>
          ) : logs.logs.length === 0 ? (
            <p className="text-slate-500">No production logs for this product in the range.</p>
          ) : (
            <table className="w-full" data-testid="trace-logs">
              <thead>
                <tr className="text-left text-slate-600">
                  <th className="py-1 pr-2">Date</th>
                  <th className="py-1 pr-2">Shift</th>
                  <th className="py-1 pr-2">Machine</th>
                  <th className="py-1 pr-2">Step</th>
                  <th className="py-1 pr-2 text-right">Produced</th>
                  <th className="py-1 pr-2 text-right">Rejected</th>
                </tr>
              </thead>
              <tbody>
                {logs.logs.map((l) => (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="py-1 pr-2">{l.entry_date}</td>
                    <td className="py-1 pr-2">{shift(l.shift_id)}</td>
                    <td className="py-1 pr-2">{machine(l.machine_id)}</td>
                    <td className="py-1 pr-2">{txt(l.step_no)}</td>
                    <td className="py-1 pr-2 text-right">{fmt(l.produced_qty)}</td>
                    <td className="py-1 pr-2 text-right">{fmt(l.rejected_qty)}</td>
                  </tr>
                ))}
                <tr className="border-t border-slate-300 font-medium">
                  <td className="py-1 pr-2" colSpan={4}>Total</td>
                  <td className="py-1 pr-2 text-right">{fmt(totals.produced)}</td>
                  <td className="py-1 pr-2 text-right">{fmt(totals.rejected)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </FormSection>
  )
}
