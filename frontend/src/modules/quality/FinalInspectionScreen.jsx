import { useCallback, useEffect, useMemo, useState } from 'react'
import { ClipboardCheck, Package, Plus, TriangleAlert } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput, AutoFillBox } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import SelectAddNew from '../../components/SelectAddNew'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { productsApi } from '../../data/queries/products'
import { vendorsApi } from '../../data/queries/vendors'
import { reasonsApi, findOrCreateReason, withReason } from '../../data/queries/reasons'
import { listDispatches, listReceipts, listAllRouteSteps } from '../../data/queries/jobWork'
import { listFiReceiptAvailable, listFiInHouseAvailable } from '../../data/queries/views'
import { routesByProduct } from '../route/stageStock'
import { fiReceiptSources, fiInHouseMap } from '../../utils/stockFromViews'
import { listInspections, listInspectionRejections, createInspection } from '../../data/queries/finalInspection'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import { filterRows } from '../jobWork/jobWorkRules'
import {
  autoRejected,
  autoOk,
  checkInspection,
  toInspectionPayload,
  fiPpm,
  inspectionSummary,
} from './finalInspectionRules'

const LIST_COLUMNS = [
  { key: 'inspection_date', label: 'Date' },
  { key: 'product_label', label: 'Product' },
  { key: 'source_label', label: 'Source' },
  { key: 'inspected_qty', label: 'Inspected' },
  { key: 'ok_qty', label: 'OK' },
  { key: 'rejected_qty', label: 'Rejected' },
  { key: 'ppm', label: 'FI PPM' },
  { key: 'remarks', label: 'Remarks' },
]
const SEARCH_KEYS = ['product_label', 'source_label', 'remarks']
const EMPTY_FILTERS = { search: '', productId: '', from: '', to: '' }
const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs'
const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN'))

let splitKey = 0
const emptySplit = () => ({ key: `s-${++splitKey}`, reason_id: '', qty: '' })
const blankForm = () => ({ id: null, inspection_date: todayISO(), product_id: '', receipt_id: '', inspected_qty: '', ok_qty: '', rejected_qty: '', remarks: '', splits: [emptySplit()] })

/** Quality → Final Inspection (layout after the demo's inspection screen:
 * product + source on the left, quantities on the right, split below). */
export default function FinalInspectionScreen({ role }) {
  const canWrite = canWriteModule('quality', role)
  const canAddReason = canWriteModule('masters', role) // reasons master: admin write (RLS)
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
      // Available to inspect comes from the sql/013 views (all rows, paged).
      const [products, vendors, reasons, routeSteps, dispatches, receipts, fiReceipts, fiInHouse, inspections, rejections] = await Promise.all([
        productsApi.list(),
        vendorsApi.list(),
        reasonsApi.list(),
        listAllRouteSteps(),
        listDispatches(),
        listReceipts(),
        listFiReceiptAvailable(),
        listFiInHouseAvailable(),
        listInspections(),
        listInspectionRejections(),
      ])
      setRaw({ products, vendors, reasons, routeSteps, dispatches, receipts, fiReceipts, fiInHouse, inspections, rejections })
    } catch (e) {
      setLoadError(dbErrorMessage(e, 'Could not load inspection data.'))
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const data = useMemo(() => {
    if (!raw) return null
    const productsById = new Map(raw.products.map((p) => [p.id, p]))
    const vendorsById = new Map(raw.vendors.map((v) => [v.id, v]))
    const reasonsById = new Map(raw.reasons.map((r) => [r.id, r]))
    const dispatchesById = new Map(raw.dispatches.map((d) => [d.id, d]))
    const receiptsById = new Map(raw.receipts.map((r) => [r.id, r]))
    const productLabel = (id) => {
      const p = productsById.get(id)
      return p ? `${p.part_no} – ${p.name}` : ''
    }
    const rows = raw.inspections.map((i) => {
      const r = receiptsById.get(i.receipt_id)
      const d = r && dispatchesById.get(r.dispatch_id)
      return {
        ...i,
        product_label: productLabel(i.product_id),
        source_label: i.receipt_id ? `DC ${d?.dc_no ?? '?'} / receipt ${r?.receipt_date ?? '?'}${r?.vendor_dc_no ? ` (${r.vendor_dc_no})` : ''}` : 'In-house',
        ppm: fiPpm(i.rejected_qty, i.inspected_qty) ?? '',
      }
    })
    return {
      ...raw,
      productsById,
      vendorsById,
      reasonsById,
      dispatchesById,
      receiptsById,
      rows,
      routes: routesByProduct(raw.routeSteps),
      inHouseAvailable: fiInHouseMap(raw.fiInHouse),
      productOptions: toOptions(raw.products, 'part_no'),
      reasonOptions: raw.reasons.filter((r) => r.reason_type === 'REJECTION' && r.is_active !== false).map((r) => ({ value: r.id, label: r.reason })),
    }
  }, [raw])

  // Source + available for the picked product.
  const last = data && form.product_id ? (data.routes.get(form.product_id) ?? []).at(-1) ?? null : null
  const isJobWork = last?.step_type === 'JOBWORK'
  const lastStep = isJobWork ? Number(last.step_no) : null
  const sources = useMemo(
    () => (data && isJobWork ? fiReceiptSources(data.fiReceipts, form.product_id, data.receiptsById, data.dispatchesById) : []),
    [data, form.product_id, isJobWork]
  )
  const source = sources.find((s) => s.receipt.id === form.receipt_id) ?? null
  const available = !data || !form.product_id ? null : isJobWork ? source?.available ?? null : data.inHouseAvailable.get(form.product_id) ?? 0
  // In view mode, show the saved receipt even though it may have nothing left.
  const viewReceipt = mode === 'view' && form.receipt_id ? data?.receiptsById.get(form.receipt_id) : null
  const shownReceipt = source?.receipt ?? viewReceipt ?? null
  const shownDispatch = shownReceipt ? data?.dispatchesById.get(shownReceipt.dispatch_id) : null

  const sourceOptions = sources.map((s) => ({
    value: s.receipt.id,
    label: `${s.dispatch.dc_no} – ${s.receipt.receipt_date} – ${data.vendorsById.get(s.dispatch.vendor_id)?.name ?? ''} (available ${fmt(s.available)})`,
  }))

  function update(patch) {
    setSuccess(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const set = (key) => (e) => update({ [key]: e.target.value })

  function changeProduct(e) {
    update({ product_id: e.target.value, receipt_id: '' })
  }
  function changeInspected(e) {
    const v = e.target.value
    setSuccess(null)
    setForm((f) => ({ ...f, inspected_qty: v, rejected_qty: autoRejected(v, f.ok_qty) || f.rejected_qty }))
  }
  function changeOk(e) {
    const v = e.target.value
    setSuccess(null)
    setForm((f) => ({ ...f, ok_qty: v, rejected_qty: autoRejected(f.inspected_qty, v) }))
  }
  function changeRejected(e) {
    const v = e.target.value
    setSuccess(null)
    setForm((f) => ({ ...f, rejected_qty: v, ok_qty: autoOk(f.inspected_qty, v) || f.ok_qty }))
  }
  // Add-new from a split row's reason picker (type REJECTION): create (or reuse), pick it.
  async function addReason(splitKey, name) {
    const reason = await findOrCreateReason(name, 'REJECTION', raw.reasons)
    setRaw((r) => ({ ...r, reasons: withReason(r.reasons, reason) }))
    setSplit(splitKey, 'reason_id', reason.id)
  }
  function setSplit(key, field, value) {
    setSuccess(null)
    setForm((f) => ({ ...f, splits: f.splits.map((s) => (s.key === key ? { ...s, [field]: value } : s)) }))
  }

  function startNew() {
    setForm(blankForm())
    setMode('new')
    setError(null)
    setSuccess(null)
  }

  function handleRowClick(row) {
    const splits = data.rejections.filter((x) => x.inspection_id === row.id).map((x) => ({ key: x.id, reason_id: x.reason_id, qty: String(x.qty) }))
    setForm({
      id: row.id,
      inspection_date: row.inspection_date,
      product_id: row.product_id,
      receipt_id: row.receipt_id ?? '',
      inspected_qty: String(row.inspected_qty),
      ok_qty: String(row.ok_qty),
      rejected_qty: String(row.rejected_qty),
      remarks: row.remarks ?? '',
      splits: splits.length ? splits : [],
    })
    setMode('view')
    setError(null)
    setSuccess(null)
  }

  async function handleSave() {
    setSuccess(null)
    const errors = checkInspection(form, { isJobWork, receipt: source?.receipt ?? null, available })
    if (errors.length) {
      fieldError.fail(errors[0].field, errors[0].message)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await createInspection(toInspectionPayload(form))
      await reload()
      const label = data.productsById.get(form.product_id)?.part_no ?? ''
      startNew()
      setSuccess(`Inspection of ${form.inspected_qty} × ${label} saved.`)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const rows = data ? filterRows(data.rows, filters, { searchKeys: SEARCH_KEYS, dateKey: 'inspection_date' }) : []
  const summary = data ? inspectionSummary(rows, data.rejections, (id) => data.reasonsById.get(id)?.reason ?? '?') : null
  const splitTotal = form.splits.reduce((s, x) => s + (Number(x.qty) || 0), 0)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Final Inspection" subtitle={canWrite ? 'Inspect parts back from the last job-work step, or in-house parts' : 'Read-only access'} />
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
          onExportExcel={() => exportToCsv(LIST_COLUMNS, rows, 'final_inspections.csv')}
          onExportPdf={() => exportToPdf(LIST_COLUMNS, rows, 'Final Inspections', 'final_inspections')}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
          <Banner tone="error" message={loadError} />
          <Banner tone="error" message={error} onClose={() => setError(null)} />
          {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}
          {mode === 'view' && <p className="rounded border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">Saved inspection (view only). Click New to enter another.</p>}

          {!data ? (
            !loadError && <p className="text-sm text-slate-500">Loading...</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-6 [&>div>section]:h-full">
                <div className="lg:col-span-3">
                  <FormSection icon={Package} title="1. Product & Source" subtitle={form.product_id ? (isJobWork ? `Last route step is job work: receipts of step ${lastStep} (${last.operation})` : last ? `Last route step is in-house: step ${last.step_no} (${last.operation})` : 'No route: from production') : 'Pick the part being inspected'} columns={2}>
                    <Field label="Part No" required name="product_id" width="long" className="basis-full">
                      <SearchableSelect aria-label="Product" options={data.productOptions} value={form.product_id} onChange={changeProduct} disabled={readOnly} placeholder="Select part..." />
                    </Field>
                    {isJobWork && (
                      <Field label="Inward Receipt" required name="receipt_id" width="long" className="basis-full">
                        <SearchableSelect aria-label="Inward receipt" options={sourceOptions} value={form.receipt_id} onChange={set('receipt_id')} disabled={readOnly} placeholder={sourceOptions.length ? 'Select receipt...' : 'No receipt with qty left to inspect'} />
                      </Field>
                    )}
                    {isJobWork && (
                      <>
                        <Field label="Receipt Date"><AutoFillBox value={shownReceipt?.receipt_date} /></Field>
                        <Field label="Vendor"><AutoFillBox value={shownDispatch ? data.vendorsById.get(shownDispatch.vendor_id)?.name : ''} /></Field>
                        <Field label="Our DC No"><AutoFillBox value={shownDispatch?.dc_no} /></Field>
                        <Field label="Vendor DC No"><AutoFillBox value={shownReceipt?.vendor_dc_no} /></Field>
                      </>
                    )}
                    {mode !== 'view' && (
                      <Field label="Available to inspect"><AutoFillBox value={available === null ? '' : fmt(available)} unit="Nos" /></Field>
                    )}
                  </FormSection>
                </div>
                <div className="lg:col-span-3">
                  <FormSection icon={ClipboardCheck} title="2. Inspection" subtitle="Rejected fills in from Inspected − OK (or the other way)" columns={2}>
                    <Field label="Inspection Date" required name="inspection_date">
                      <TextInput type="date" value={form.inspection_date} max={todayISO()} onChange={set('inspection_date')} disabled={readOnly} />
                    </Field>
                    <Field label="Inspected Qty" required name="inspected_qty">
                      <TextInput aria-label="Inspected qty" type="number" min="0" value={form.inspected_qty} onChange={changeInspected} disabled={readOnly} />
                    </Field>
                    <Field label="OK Qty" required name="ok_qty">
                      <TextInput aria-label="OK qty" type="number" min="0" value={form.ok_qty} onChange={changeOk} disabled={readOnly} />
                    </Field>
                    <Field label="Rejected Qty" name="rejected_qty">
                      <TextInput aria-label="Rejected qty" type="number" min="0" value={form.rejected_qty} onChange={changeRejected} disabled={readOnly} />
                    </Field>
                    <Field label="Remarks" name="remarks" width="long" className="basis-full">
                      <TextInput value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
                    </Field>
                  </FormSection>
                </div>
              </div>

              <FormSection icon={TriangleAlert} title="3. Rejection Reasons" subtitle={`Split must add up to Rejected (${fmt(Number(form.rejected_qty) || 0)}) — now ${fmt(splitTotal)}`} columns={1}>
                <div data-field="splits" className="basis-full space-y-1.5">
                  {form.splits.length === 0 && <p className="text-xs text-slate-500">No rejections.</p>}
                  {form.splits.map((s, i) => (
                    <div key={s.key} className="flex items-center gap-2">
                      <div className="w-64"><SelectAddNew aria-label={`Rejection reason ${i + 1}`} options={data.reasonOptions} value={s.reason_id} onChange={(e) => setSplit(s.key, 'reason_id', e.target.value)} disabled={readOnly} onAdd={canAddReason ? (name) => addReason(s.key, name) : undefined} /></div>
                      <input aria-label={`Rejection qty ${i + 1}`} type="number" min="1" className={`${INPUT} w-24 text-right`} value={s.qty} onChange={(e) => setSplit(s.key, 'qty', e.target.value)} disabled={readOnly} />
                      {!readOnly && (
                        <button type="button" onClick={() => update({ splits: form.splits.filter((x) => x.key !== s.key) })} className="rounded px-1.5 text-xs text-red-700 hover:bg-red-50">Remove</button>
                      )}
                    </div>
                  ))}
                  {!readOnly && (
                    <button type="button" onClick={() => update({ splits: [...form.splits, emptySplit()] })} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50">
                      <Plus size={12} /> Add reason
                    </button>
                  )}
                </div>
              </FormSection>

              <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <label className="flex w-56 flex-col gap-0.5">
                  <span className="text-slate-600">Product</span>
                  <SearchableSelect aria-label="Filter by product" options={data.productOptions} value={filters.productId} onChange={(e) => setFilters((f) => ({ ...f, productId: e.target.value }))} placeholder="All products" />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date from</span>
                  <input type="date" aria-label="Date from" className={INPUT} value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date to</span>
                  <input type="date" aria-label="Date to" className={INPUT} value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
                </label>
                {(filters.productId || filters.from || filters.to) && (
                  <button type="button" onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, search: f.search }))} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Clear filters</button>
                )}
              </div>

              <section aria-label="Inspection summary" className="rounded-lg border border-slate-200 bg-white p-3">
                <h2 className="mb-2 text-sm font-semibold text-brandnavy">Summary — {rows.length} inspection(s) in the list</h2>
                <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
                  <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <Stat label="Inspected" value={fmt(summary.inspected)} />
                    <Stat label="OK" value={fmt(summary.ok)} />
                    <Stat label="Rejected" value={fmt(summary.rejected)} />
                    <Stat label="FI PPM" value={fmt(summary.ppm)} />
                  </dl>
                  <div>
                    <h3 className="mb-1 text-xs font-medium text-slate-500">Top rejection reasons</h3>
                    {summary.topReasons.length === 0 ? (
                      <p className="text-xs text-slate-500">None.</p>
                    ) : (
                      <ol className="space-y-0.5 text-xs">
                        {summary.topReasons.map((r) => (
                          <li key={r.reason_id} className="flex justify-between gap-4"><span>{r.name}</span><span className="font-medium">{fmt(r.qty)}</span></li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              </section>

              <RecordsList
                title="Final inspections"
                columns={LIST_COLUMNS}
                rows={rows}
                rowKey="id"
                selectedKey={form.id}
                onRowClick={handleRowClick}
                searchValue={filters.search}
                onSearchChange={(search) => setFilters((f) => ({ ...f, search }))}
                searchPlaceholder="Search product, DC, remarks..."
              />
            </>
          )}
        </div>
      </FieldErrorProvider>
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="rounded bg-slate-50 px-2 py-1.5">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="text-base font-semibold text-slate-800">{value}</dd>
    </div>
  )
}
