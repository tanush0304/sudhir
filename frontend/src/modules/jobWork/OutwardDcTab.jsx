import { useState } from 'react'
import { Truck, CalendarRange } from 'lucide-react'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput, AutoFillBox } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import ConfirmDialog from '../../components/ConfirmDialog'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { insertDispatch, updateDispatch } from '../../data/queries/jobWork'
import { getCurrentUserId } from '../../data/queries/currentUser'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { expiredCertWarning } from '../masters/approvalRules'
import { suggestProdRange, nextDcNo, checkDispatch, filterRows, firstJobWorkStep } from './jobWorkRules'
import { availableAtStepFromView } from '../../utils/stockFromViews'
import ListFilters, { EMPTY_FILTERS } from './ListFilters'

const LIST_COLUMNS = [
  { key: 'dc_no', label: 'DC No' },
  { key: 'dc_date', label: 'DC Date' },
  { key: 'product_label', label: 'Product' },
  { key: 'step_label', label: 'Step' },
  { key: 'vendor_label', label: 'Vendor' },
  { key: 'qty', label: 'Qty Sent' },
  { key: 'received', label: 'Received' },
  { key: 'rejected', label: 'Vendor Rejects' },
  { key: 'pending', label: 'Pending' },
  { key: 'prod_from', label: 'Prod From' },
  { key: 'prod_to', label: 'Prod To' },
  { key: 'status', label: 'Status', type: 'status' },
  { key: 'remarks', label: 'Remarks' },
]
const SEARCH_KEYS = ['dc_no', 'product_label', 'vendor_label', 'step_label', 'remarks', 'status']

const blankForm = (data) => ({
  id: null,
  dc_no: nextDcNo(data.dispatches.map((d) => d.dc_no)),
  dc_date: todayISO(),
  product_id: '',
  step_no: '',
  vendor_id: '',
  qty: '',
  prod_from: '',
  prod_to: '',
  remarks: '',
})

const toForm = (d) => ({
  id: d.id,
  dc_no: d.dc_no,
  dc_date: d.dc_date,
  product_id: d.product_id,
  step_no: String(d.step_no),
  vendor_id: d.vendor_id,
  qty: String(d.qty),
  prod_from: d.prod_from ?? '',
  prod_to: d.prod_to ?? '',
  remarks: d.remarks ?? '',
})

const fmt = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-IN'))

export default function OutwardDcTab({ data, canWrite, onSaved }) {
  const [form, setForm] = useState(() => blankForm(data))
  const [mode, setMode] = useState('new') // new | view | edit
  const [rangeTouched, setRangeTouched] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [saving, setSaving] = useState(false)
  const [pendingWarnings, setPendingWarnings] = useState(null)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const fieldError = useFieldError(error, setError)

  const steps = data.stepsByProduct.get(form.product_id) ?? []
  const editingRow = form.id ? data.dispatchById.get(form.id) : null
  const returned = editingRow ? editingRow.received + editingRow.rejected : 0
  const lockedByReceipts = returned > 0
  const readOnly = !canWrite || mode === 'view'

  const available = form.product_id && form.step_no
    ? availableAtStepFromView(data.stock, form.product_id, form.step_no, form.id ? data.dispatches.find((d) => d.id === form.id) : null)
    : null

  const alerts = data.lotAlerts

  // Product / step / date drive vendor + suggested production range.
  function applyAuto(next, { vendor = false } = {}) {
    const step = (data.stepsByProduct.get(next.product_id) ?? []).find((s) => Number(s.step_no) === Number(next.step_no))
    const out = { ...next }
    if (vendor) out.vendor_id = step?.default_vendor_id ?? ''
    if (!rangeTouched && next.product_id && next.step_no) {
      Object.assign(out, suggestProdRange({ productId: next.product_id, stepNo: next.step_no, dcDate: next.dc_date, dispatches: data.dispatches, firstProdDates: data.firstProdDates, excludeDispatchId: next.id }))
    }
    return out
  }

  function set(key) {
    return (e) => {
      const value = e.target.value
      setSuccess(null)
      if (key === 'product_id') {
        const first = (data.stepsByProduct.get(value) ?? [])[0]
        setForm((f) => applyAuto({ ...f, product_id: value, step_no: first ? String(first.step_no) : '' }, { vendor: true }))
      } else if (key === 'step_no') {
        setForm((f) => applyAuto({ ...f, step_no: value }, { vendor: true }))
      } else if (key === 'dc_date') {
        setForm((f) => applyAuto({ ...f, dc_date: value }))
      } else {
        if (key === 'prod_from' || key === 'prod_to') setRangeTouched(true)
        setForm((f) => ({ ...f, [key]: value }))
      }
    }
  }

  function startNew(prefill = {}) {
    setForm(prefill.product_id ? applyAutoFresh(prefill) : blankForm(data))
    setMode('new')
    setRangeTouched(false)
    setError(null)
    setSuccess(null)
  }

  // "Prepare DC" from a lot alert: the product's first job-work step, everything else suggested.
  function applyAutoFresh({ product_id }) {
    const step = firstJobWorkStep(data.routes.get(product_id) ?? [])
    const base = { ...blankForm(data), product_id, step_no: step ? String(step.step_no) : '' }
    return {
      ...base,
      vendor_id: step?.default_vendor_id ?? '',
      ...(step ? suggestProdRange({ productId: product_id, stepNo: step.step_no, dcDate: base.dc_date, dispatches: data.dispatches, firstProdDates: data.firstProdDates }) : {}),
    }
  }

  function handleRowClick(row) {
    setForm(toForm(row))
    setMode('view')
    setRangeTouched(true)
    setError(null)
    setSuccess(null)
  }

  function handleSave() {
    setSuccess(null)
    const { errors, warnings } = checkDispatch(form, {
      steps,
      available,
      minQty: returned,
      dcNos: data.dispatches.filter((d) => d.id !== form.id).map((d) => d.dc_no),
    })
    if (errors.length) {
      fieldError.fail(errors[0].field, errors.length > 1 ? `${errors[0].message} (${errors.length - 1} more)` : errors[0].message)
      return
    }
    // Expired vendor certificate: warning only (sql/018), on a new DC or a vendor change.
    const savedVendor = form.id ? data.dispatches.find((d) => d.id === form.id)?.vendor_id : null
    const certWarnings = form.vendor_id && form.vendor_id !== savedVendor ? expiredCertWarning(data.vendorsById.get(form.vendor_id), todayISO(), 'Vendor') : []
    const all = [...warnings, ...certWarnings]
    if (all.length) setPendingWarnings(all)
    else return save()
  }

  async function save() {
    setSaving(true)
    setError(null)
    const payload = {
      dc_no: form.dc_no.trim(),
      dc_date: form.dc_date,
      product_id: form.product_id,
      step_no: Number(form.step_no),
      vendor_id: form.vendor_id,
      qty: Number(form.qty),
      prod_from: form.prod_from || null,
      prod_to: form.prod_to || null,
      remarks: form.remarks.trim() || null,
    }
    try {
      const saved = form.id ? await updateDispatch(form.id, payload) : await insertDispatch(payload, await getCurrentUserId())
      await onSaved()
      setForm(toForm(saved))
      setMode('view')
      setSuccess(`DC ${saved.dc_no} saved.`)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const rows = filterRows(data.dispatchRows, filters, { searchKeys: SEARCH_KEYS, dateKey: 'dc_date' })

  return (
    <FieldErrorProvider value={fieldError}>
      <ConfirmDialog
        open={Boolean(pendingWarnings)}
        tone="notice"
        title="Please check this DC"
        confirmLabel="Save anyway"
        cancelLabel="Go back"
        body={pendingWarnings?.join(' ')}
        onConfirm={save}
        onClose={() => setPendingWarnings(null)}
      />
      <ActionToolbar
        showCrudButtons={canWrite}
        showDelete={false}
        saving={saving}
        onNew={() => startNew()}
        onSave={handleSave}
        onEdit={() => form.id && setMode('edit')}
        onClear={() => startNew()}
        canSave={!readOnly && !saving}
        canEdit={mode === 'view'}
        onExportExcel={() => exportToCsv(LIST_COLUMNS, rows, 'outward_dcs.csv')}
        onExportPdf={() => exportToPdf(LIST_COLUMNS, rows, 'Outward DCs', 'outward_dcs')}
      />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={error} onClose={() => setError(null)} />
        {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}

        <section aria-label="Lot alerts" className={`rounded-lg border px-3 py-2 text-xs ${alerts.length ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
          <h2 className="mb-1 text-sm font-semibold text-slate-800">Lot alerts — ready to send for job work (first job-work step)</h2>
          {alerts.length === 0 ? (
            <p className="text-slate-600">No product has reached its lot size.</p>
          ) : (
            <ul className="space-y-1">
              {alerts.map(({ product, available: avail }) => (
                <li key={product.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-amber-900">{product.part_no} – {product.name}</span>
                  <span className="text-amber-900">available {fmt(avail)} ≥ lot size {fmt(product.lot_size)}</span>
                  {canWrite && (
                    <button type="button" onClick={() => startNew({ product_id: product.id })} className="rounded border border-amber-400 bg-white px-2 py-0.5 text-amber-900 hover:bg-amber-100">
                      Prepare DC
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-6 [&>div>section]:h-full">
          <div className="lg:col-span-4">
            <FormSection icon={Truck} title={`1. ${form.id ? `Outward DC ${form.dc_no}` : 'New Outward DC'}`} subtitle={lockedByReceipts ? 'Receipts exist -- product, step and vendor are locked' : 'Batch sent out to a vendor'} columns={3}>
              <Field label="DC No" required name="dc_no">
                <TextInput value={form.dc_no} onChange={set('dc_no')} disabled={readOnly} />
              </Field>
              <Field label="DC Date" required name="dc_date">
                <TextInput type="date" value={form.dc_date} onChange={set('dc_date')} disabled={readOnly} />
              </Field>
              <Field label="Product (with job-work steps)" required name="product_id" width="long">
                <SearchableSelect aria-label="Product" options={data.jobWorkProductOptions} value={form.product_id} onChange={set('product_id')} disabled={readOnly || lockedByReceipts} />
              </Field>
              <Field label="Step" required name="step_no">
                <SearchableSelect aria-label="Step" options={steps.map((s) => ({ value: String(s.step_no), label: `${s.step_no} – ${s.operation}` }))} value={form.step_no} onChange={set('step_no')} disabled={readOnly || lockedByReceipts || !form.product_id} />
              </Field>
              <Field label="Vendor" required name="vendor_id" width="long">
                <SearchableSelect aria-label="Vendor" options={data.dcVendorOptions(form.vendor_id)} value={form.vendor_id} onChange={set('vendor_id')} disabled={readOnly || lockedByReceipts} />
              </Field>
              <Field label="Qty" required name="qty">
                <TextInput type="number" min="1" value={form.qty} onChange={set('qty')} disabled={readOnly} />
              </Field>
              <Field label="Available to send">
                <AutoFillBox value={available === null ? '' : fmt(available)} unit="Nos" placeholder="Pick product + step" />
              </Field>
              <Field label="Remarks" name="remarks" width="long">
                <TextInput value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
              </Field>
            </FormSection>
          </div>
          <div className="lg:col-span-2">
            <FormSection icon={CalendarRange} title="2. Production Range" subtitle="Traceability -- suggested, editable" columns={1}>
              <Field label="Prod From" name="prod_from">
                <TextInput type="date" value={form.prod_from} onChange={set('prod_from')} disabled={readOnly} />
              </Field>
              <Field label="Prod To" name="prod_to">
                <TextInput type="date" value={form.prod_to} onChange={set('prod_to')} disabled={readOnly} />
              </Field>
              {editingRow && (
                <Field label="Returned so far">
                  <AutoFillBox value={`${fmt(editingRow.received)} received, ${fmt(editingRow.rejected)} rejected, ${fmt(editingRow.pending)} pending`} />
                </Field>
              )}
            </FormSection>
          </div>
        </div>

        <ListFilters filters={filters} onChange={setFilters} productOptions={data.jobWorkProductOptions} vendorOptions={data.vendorOptions} dateLabel="DC date" />
        <RecordsList
          title="Outward DCs"
          columns={LIST_COLUMNS}
          rows={rows}
          rowKey="id"
          selectedKey={form.id}
          onRowClick={handleRowClick}
          searchValue={filters.search}
          onSearchChange={(search) => setFilters((f) => ({ ...f, search }))}
          searchPlaceholder="Search DC no, product, vendor..."
        />
      </div>
    </FieldErrorProvider>
  )
}
