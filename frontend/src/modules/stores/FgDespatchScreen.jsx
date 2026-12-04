import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileText, PackageCheck, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { customersApi } from '../../data/queries/customers'
import { productsApi } from '../../data/queries/products'
import { listDispatches, listReceipts, listAllRouteSteps } from '../../data/queries/jobWork'
import { listInHouseInspections } from '../../data/queries/finalInspection'
import { listFgAvailable, listFgReceiptAvailable } from '../../data/queries/views'
import { fgTotalsFromViews } from '../../utils/stockFromViews'
import { listInvoiceHeaders, listInvoiceItems, listInvoiceSources, createInvoice } from '../../data/queries/invoices'
import { routesByProduct } from '../route/stageStock'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import {
  emptyLine,
  emptySource,
  productAvailable,
  receiptCandidates,
  sourcesOnLines,
  suggestTrace,
  customerProducts,
  checkInvoice,
  toInvoicePayload,
  invoiceRows,
  filterInvoices,
} from './invoiceRules'

const LIST_COLUMNS = [
  { key: 'invoice_no', label: 'Invoice No' },
  { key: 'invoice_date', label: 'Date' },
  { key: 'customer_label', label: 'Customer' },
  { key: 'lines', label: 'Lines' },
  { key: 'total_qty', label: 'Total Qty' },
  { key: 'remarks', label: 'Remarks' },
]
const EMPTY_FILTERS = { search: '', customerId: '', from: '', to: '' }
const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-50'
const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN'))
const blankForm = () => ({ id: null, invoice_no: '', invoice_date: todayISO(), customer_id: '', remarks: '', lines: [emptyLine()] })

/** Stores → Finished Goods Despatch: invoices against FI-passed stock
 * (layout after the demo's FG despatch screen: numbered header section,
 * then the lines, then the list). */
export default function FgDespatchScreen({ role }) {
  const canWrite = canWriteModule('stores', role)
  const [raw, setRaw] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(blankForm)
  const [mode, setMode] = useState('new') // new | view
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [saving, setSaving] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const fieldError = useFieldError(error, setError)
  const readOnly = !canWrite || mode === 'view'

  const reload = useCallback(async () => {
    setLoadError(null)
    try {
      // FI OK / invoiced totals come from the sql/013 views (all rows, paged);
      // in-house FI logs only feed the production-range pre-fill.
      const [customers, products, routeSteps, dispatches, receipts, fgProducts, fgReceipts, inspections, headers, items, sources] = await Promise.all([
        customersApi.list(),
        productsApi.list(),
        listAllRouteSteps(),
        listDispatches(),
        listReceipts(),
        listFgAvailable(),
        listFgReceiptAvailable(),
        listInHouseInspections(),
        listInvoiceHeaders(),
        listInvoiceItems(),
        listInvoiceSources(),
      ])
      setRaw({ customers, products, routeSteps, dispatches, receipts, fgProducts, fgReceipts, inspections, headers, items, sources })
    } catch (e) {
      setLoadError(dbErrorMessage(e, 'Could not load invoice data.'))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const data = useMemo(() => {
    if (!raw) return null
    const customersById = new Map(raw.customers.map((c) => [c.id, c]))
    const productsById = new Map(raw.products.map((p) => [p.id, p]))
    const dispatchesById = new Map(raw.dispatches.map((d) => [d.id, d]))
    const routes = routesByProduct(raw.routeSteps)
    const isJobWork = (productId) => {
      const r = routes.get(productId) ?? []
      return r[r.length - 1]?.step_type === 'JOBWORK'
    }
    const customerLabel = (id) => {
      const c = customersById.get(id)
      return c ? [c.code, c.name].filter(Boolean).join(' – ') : ''
    }
    return {
      ...raw,
      customersById,
      productsById,
      dispatchesById,
      isJobWork,
      ...fgTotalsFromViews(raw.fgProducts, raw.fgReceipts),
      rows: invoiceRows(raw.headers, raw.items, customerLabel),
      existingNos: new Set(raw.headers.map((h) => String(h.invoice_no).toLowerCase())),
      customerOptions: toOptions(raw.customers.filter((c) => c.is_active !== false), 'code'),
      allCustomerOptions: toOptions(raw.customers, 'code'),
    }
  }, [raw])

  const products = useMemo(() => (data ? customerProducts(data.products, form.customer_id) : []), [data, form.customer_id])
  const productOptions = useMemo(() => {
    const list = mode === 'view' && data ? form.lines.map((l) => data.productsById.get(l.product_id)).filter(Boolean) : products
    return toOptions(list, 'part_no')
  }, [products, mode, data, form.lines])

  const traceCtx = data && { isJobWork: data.isJobWork, receipts: data.receipts, dispatchesById: data.dispatchesById, fi: data.fi, inv: data.inv, inspections: data.inspections }

  function patchForm(patch) {
    setSuccess(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const set = (key) => (e) => patchForm({ [key]: e.target.value })

  function changeCustomer(e) {
    const customerId = e.target.value
    const own = new Set(customerProducts(data.products, customerId).map((p) => p.id))
    setSuccess(null)
    setForm((f) => {
      const kept = f.lines.filter((l) => !l.product_id || own.has(l.product_id))
      return { ...f, customer_id: customerId, lines: kept.length ? kept : [emptyLine()] }
    })
  }

  // Product / qty changed: pre-fill that line's traceability again.
  function changeLine(key, patch) {
    setSuccess(null)
    setForm((f) => {
      const lines = f.lines.map((l) => (l.key === key ? { ...l, ...patch } : l))
      const i = lines.findIndex((l) => l.key === key)
      if ('product_id' in patch || 'qty' in patch) lines[i] = { ...lines[i], ...suggestTrace(lines, i, traceCtx) }
      return { ...f, lines }
    })
  }
  function editLine(key, patch) {
    setSuccess(null)
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
  }
  function editSource(lineKey, srcKey, patch) {
    setSuccess(null)
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.key === lineKey ? { ...l, sources: l.sources.map((s) => (s.key === srcKey ? { ...s, ...patch } : s)) } : l)) }))
  }

  function startNew() {
    setForm(blankForm())
    setMode('new')
    setError(null)
    setSuccess(null)
  }

  function handleRowClick(row) {
    const items = data.items.filter((it) => it.invoice_id === row.id)
    setForm({
      id: row.id,
      invoice_no: row.invoice_no,
      invoice_date: row.invoice_date,
      customer_id: row.customer_id,
      remarks: row.remarks ?? '',
      lines: items.map((it) => ({
        key: it.id,
        product_id: it.product_id,
        qty: String(it.qty),
        prod_from: it.prod_from ?? '',
        prod_to: it.prod_to ?? '',
        sources: data.sources.filter((s) => s.invoice_item_id === it.id).map((s) => ({ key: s.id, receipt_id: s.receipt_id, qty: String(s.qty) })),
      })),
    })
    setMode('view')
    setError(null)
    setSuccess(null)
  }

  async function handleSave() {
    setSuccess(null)
    const errors = checkInvoice(form, { ...traceCtx, existingNos: data.existingNos, products, today: todayISO() })
    if (errors.length) {
      fieldError.fail(errors[0].field, errors[0].message)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await createInvoice(toInvoicePayload(form, data.isJobWork))
      await reload()
      const no = form.invoice_no.trim()
      startNew()
      setSuccess(`Invoice ${no} saved.`)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const rows = data ? filterInvoices(data.rows, filters) : []
  const receiptLabel = (receiptId, left) => {
    const r = data.receipts.find((x) => x.id === receiptId)
    const d = r && data.dispatchesById.get(r.dispatch_id)
    const firstFi = data.fi.firstFiByReceipt.get(receiptId)
    return `${d?.dc_no ?? '?'} – recd ${r?.receipt_date ?? '?'}${firstFi ? ` – FI ${firstFi}` : ''}${left === undefined ? '' : ` (left ${fmt(left)})`}`
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Finished Goods Despatch" subtitle={canWrite ? 'Invoice FI-passed parts to the customer' : 'Read-only access'} />
      <FieldErrorProvider value={fieldError}>
        <ActionToolbar
          showCrudButtons={canWrite}
          showDelete={false}
          saving={saving}
          onNew={startNew}
          onSave={handleSave}
          onClear={startNew}
          canSave={!readOnly && !saving && Boolean(data)}
          canEdit={false}
          onExportExcel={() => exportToCsv(LIST_COLUMNS, rows, 'invoices.csv')}
          onExportPdf={() => exportToPdf(LIST_COLUMNS, rows, 'Invoices', 'invoices')}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
          <Banner tone="error" message={loadError} />
          <Banner tone="error" message={error} onClose={() => setError(null)} />
          {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}
          {mode === 'view' && <p className="rounded border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">Saved invoice (view only). Click New to enter another.</p>}

          {!data ? (
            !loadError && <p className="text-sm text-slate-500">Loading...</p>
          ) : (
            <>
              <FormSection icon={FileText} title="1. Invoice" subtitle="Despatch to customer" columns={2}>
                <Field label="Invoice No" required name="invoice_no">
                  <TextInput aria-label="Invoice No" value={form.invoice_no} onChange={set('invoice_no')} disabled={readOnly} />
                </Field>
                <Field label="Invoice Date" required name="invoice_date">
                  <TextInput aria-label="Invoice date" type="date" value={form.invoice_date} max={todayISO()} onChange={set('invoice_date')} disabled={readOnly} />
                </Field>
                <Field label="Customer" required name="customer_id" width="long">
                  <SearchableSelect aria-label="Customer" options={readOnly ? data.allCustomerOptions : data.customerOptions} value={form.customer_id} onChange={changeCustomer} disabled={readOnly} placeholder="Select customer..." />
                </Field>
                <Field label="Remarks" name="remarks" width="long">
                  <TextInput aria-label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
                </Field>
              </FormSection>

              <FormSection icon={PackageCheck} title="2. Lines" subtitle="Available = FI OK − already invoiced. Traceability is pre-filled (oldest first) and editable" columns={1}>
                <div data-field="lines" className="basis-full overflow-x-auto">
                  {!form.customer_id ? (
                    <p className="text-xs text-slate-500">Pick the customer first.</p>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-600">
                          <th className="w-8 py-1 pr-2">#</th>
                          <th className="w-72 py-1 pr-2">Product</th>
                          {mode !== 'view' && <th className="w-24 py-1 pr-2 text-right">Available</th>}
                          <th className="w-24 py-1 pr-2">Qty</th>
                          <th className="py-1 pr-2">Traceability</th>
                          {!readOnly && <th className="w-10 py-1" />}
                        </tr>
                      </thead>
                      <tbody>
                        {form.lines.map((line, i) => {
                          const others = form.lines.filter((l) => l.key !== line.key)
                          const jw = line.product_id && data.isJobWork(line.product_id)
                          return (
                            <tr key={line.key} className="border-t border-slate-100 align-top">
                              <td className="py-1.5 pr-2 text-slate-500">{i + 1}</td>
                              <td className="py-1.5 pr-2">
                                <SearchableSelect aria-label={`Line ${i + 1} product`} options={productOptions} value={line.product_id} onChange={(e) => changeLine(line.key, { product_id: e.target.value })} disabled={readOnly} placeholder={productOptions.length ? 'Select part...' : 'No products for this customer'} />
                              </td>
                              {mode !== 'view' && (
                                <td className="py-1.5 pr-2 text-right font-medium" data-testid={`available-${i + 1}`}>{line.product_id ? fmt(productAvailable(line.product_id, data.fi, data.inv, others)) : '—'}</td>
                              )}
                              <td className="py-1.5 pr-2">
                                <input aria-label={`Line ${i + 1} qty`} type="number" min="1" className={`${INPUT} w-full text-right`} value={line.qty} onChange={(e) => changeLine(line.key, { qty: e.target.value })} disabled={readOnly} />
                              </td>
                              <td className="py-1.5 pr-2">
                                {!line.product_id ? (
                                  <span className="text-slate-400">—</span>
                                ) : jw ? (
                                  <SourcesEditor
                                    line={line}
                                    index={i}
                                    readOnly={readOnly}
                                    candidates={receiptCandidates({ productId: line.product_id, receipts: data.receipts, dispatchesById: data.dispatchesById, fi: data.fi, inv: data.inv, onForm: sourcesOnLines(others) })}
                                    receiptLabel={receiptLabel}
                                    onEdit={(srcKey, patch) => editSource(line.key, srcKey, patch)}
                                    onAdd={() => editLine(line.key, { sources: [...line.sources, emptySource()] })}
                                    onRemove={(srcKey) => editLine(line.key, { sources: line.sources.filter((s) => s.key !== srcKey) })}
                                  />
                                ) : (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-slate-600">Production</span>
                                    <input aria-label={`Line ${i + 1} production from`} type="date" className={INPUT} value={line.prod_from} onChange={(e) => editLine(line.key, { prod_from: e.target.value })} disabled={readOnly} />
                                    <span className="text-slate-500">to</span>
                                    <input aria-label={`Line ${i + 1} production to`} type="date" className={INPUT} value={line.prod_to} onChange={(e) => editLine(line.key, { prod_to: e.target.value })} disabled={readOnly} />
                                  </div>
                                )}
                              </td>
                              {!readOnly && (
                                <td className="py-1.5">
                                  <button type="button" aria-label={`Remove line ${i + 1}`} title="Remove line" disabled={form.lines.length === 1} onClick={() => patchForm({ lines: form.lines.filter((l) => l.key !== line.key) })} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-30">
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              )}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                  {!readOnly && form.customer_id && (
                    <button type="button" onClick={() => patchForm({ lines: [...form.lines, emptyLine()] })} className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50">
                      <Plus size={12} /> Add line
                    </button>
                  )}
                </div>
              </FormSection>

              <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <label className="flex w-56 flex-col gap-0.5">
                  <span className="text-slate-600">Customer</span>
                  <SearchableSelect aria-label="Filter by customer" options={data.allCustomerOptions} value={filters.customerId} onChange={(e) => setFilters((f) => ({ ...f, customerId: e.target.value }))} placeholder="All customers" />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date from</span>
                  <input type="date" aria-label="Date from" className={INPUT} value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date to</span>
                  <input type="date" aria-label="Date to" className={INPUT} value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
                </label>
                {(filters.customerId || filters.from || filters.to) && (
                  <button type="button" onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, search: f.search }))} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Clear filters</button>
                )}
              </div>

              <RecordsList
                title="Invoices"
                columns={LIST_COLUMNS}
                rows={rows}
                rowKey="id"
                selectedKey={form.id}
                onRowClick={handleRowClick}
                searchValue={filters.search}
                onSearchChange={(search) => setFilters((f) => ({ ...f, search }))}
                searchPlaceholder="Search invoice no, customer, remarks..."
              />
            </>
          )}
        </div>
      </FieldErrorProvider>
    </div>
  )
}

/** Receipts a job-work line comes from: receipt + qty rows, total vs line qty. */
function SourcesEditor({ line, index, readOnly, candidates, receiptLabel, onEdit, onAdd, onRemove }) {
  const total = line.sources.reduce((s, x) => s + (Number(x.qty) || 0), 0)
  const options = (current) => {
    const opts = candidates.map((c) => ({ value: c.receipt.id, label: receiptLabel(c.receipt.id, c.available) }))
    if (current && !opts.some((o) => o.value === current)) opts.unshift({ value: current, label: receiptLabel(current) })
    return opts
  }
  return (
    <div className="space-y-1">
      {line.sources.length === 0 && <p className="text-slate-500">{candidates.length ? 'No receipt picked.' : 'No FI-passed receipt left to invoice.'}</p>}
      {line.sources.map((s, j) => (
        <div key={s.key} className="flex items-center gap-2">
          <div className="w-80">
            <SearchableSelect aria-label={`Line ${index + 1} receipt ${j + 1}`} options={options(s.receipt_id)} value={s.receipt_id} onChange={(e) => onEdit(s.key, { receipt_id: e.target.value })} disabled={readOnly} />
          </div>
          <input aria-label={`Line ${index + 1} receipt ${j + 1} qty`} type="number" min="1" className={`${INPUT} w-20 text-right`} value={s.qty} onChange={(e) => onEdit(s.key, { qty: e.target.value })} disabled={readOnly} />
          {!readOnly && (
            <button type="button" onClick={() => onRemove(s.key)} className="rounded px-1.5 text-red-700 hover:bg-red-50">Remove</button>
          )}
        </div>
      ))}
      <div className="flex items-center gap-3">
        {!readOnly && (
          <button type="button" onClick={onAdd} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700 hover:bg-slate-50">
            <Plus size={12} /> Add receipt
          </button>
        )}
        <span className={total === (Number(line.qty) || 0) ? 'text-slate-500' : 'font-medium text-red-700'}>
          From receipts: {fmt(total)} / {fmt(Number(line.qty) || 0)}
        </span>
      </div>
    </div>
  )
}
