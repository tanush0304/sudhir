import { useMemo, useState } from 'react'
import { PackageCheck, Truck } from 'lucide-react'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput, AutoFillBox } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import RecordsList from '../../components/RecordsList'
import Banner from '../../components/Banner'
import OverduePill from '../../components/OverduePill'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { insertReceipt, updateReceipt } from '../../data/queries/jobWork'
import { getCurrentUserId } from '../../data/queries/currentUser'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { pendingQty, checkReceipt, daysBetween, filterRows, isOverdue, daysOverdue, overdueFirst } from './jobWorkRules'
import { withoutReceipt } from '../../utils/stockFromViews'
import ListFilters, { EMPTY_FILTERS } from './ListFilters'

const LIST_COLUMNS = [
  { key: 'receipt_date', label: 'Receipt Date' },
  { key: 'dc_no', label: 'Our DC No' },
  { key: 'vendor_dc_no', label: 'Vendor DC No' },
  { key: 'product_label', label: 'Product' },
  { key: 'step_label', label: 'Step' },
  { key: 'vendor_label', label: 'Vendor' },
  { key: 'received_qty', label: 'Received' },
  { key: 'vendor_reject_qty', label: 'Vendor Rejects' },
  { key: 'remarks', label: 'Remarks' },
]
const SEARCH_KEYS = ['dc_no', 'vendor_dc_no', 'product_label', 'vendor_label', 'step_label', 'remarks']

const PENDING_COLUMNS = [
  { key: 'dc_no', label: 'DC No' },
  { key: 'dc_date', label: 'DC Date' },
  { key: 'days_at_vendor', label: 'Days at Vendor' },
  { key: 'lead_time_days', label: 'Lead Time (days)' },
  { key: 'overdue_label', label: 'Overdue', render: (r) => (r.overdue_label ? <OverduePill days={daysOverdue(r)} /> : '') },
  { key: 'product_label', label: 'Product' },
  { key: 'step_label', label: 'Step' },
  { key: 'vendor_label', label: 'Vendor' },
  { key: 'qty', label: 'Sent' },
  { key: 'received', label: 'Received' },
  { key: 'rejected', label: 'Vendor Rejects' },
  { key: 'pending', label: 'Pending' },
]

const blankForm = (dispatchId = '') => ({ id: null, dispatch_id: dispatchId, receipt_date: todayISO(), vendor_dc_no: '', received_qty: '', vendor_reject_qty: '', remarks: '' })
const toForm = (r) => ({
  id: r.id,
  dispatch_id: r.dispatch_id,
  receipt_date: r.receipt_date,
  vendor_dc_no: r.vendor_dc_no ?? '',
  received_qty: String(r.received_qty ?? ''),
  vendor_reject_qty: String(r.vendor_reject_qty ?? ''),
  remarks: r.remarks ?? '',
})
const fmt = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-IN'))

export default function InwardDcTab({ data, canWrite, onSaved }) {
  const [form, setForm] = useState(() => blankForm())
  const [mode, setMode] = useState('new')
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [saving, setSaving] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [pendingSearch, setPendingSearch] = useState('')
  const fieldError = useFieldError(error, setError)
  const readOnly = !canWrite || mode === 'view'

  const dispatch = data.dispatchById.get(form.dispatch_id) ?? null
  // Pending on the picked DC, not counting the receipt being edited.
  const pending = useMemo(() => {
    if (!dispatch) return null
    return pendingQty(dispatch, form.id ? withoutReceipt(data.totals, data.receipts.find((r) => r.id === form.id)) : data.totals)
  }, [dispatch, form.id, data])

  const today = todayISO()
  const openDcs = useMemo(
    () =>
      data.dispatchRows
        .filter((d) => d.pending > 0)
        .map((d) => {
          const row = { ...d, days_at_vendor: daysBetween(d.dc_date, today) }
          return { ...row, lead_time_days: row.lead_time_days ?? '', overdue_label: isOverdue(row) ? `OVERDUE +${daysOverdue(row)} d` : '' }
        })
        .sort(overdueFirst),
    [data, today]
  )

  // Picker: open DCs only (plus the edited receipt's own DC, which may now be closed).
  const dcOptions = useMemo(() => {
    const list = openDcs.slice()
    if (dispatch && !list.some((d) => d.id === dispatch.id)) list.unshift(dispatch)
    return list.map((d) => ({ value: d.id, label: `${d.dc_no} – ${d.product_label} – ${d.vendor_label} (pending ${fmt(d.pending)})` }))
  }, [openDcs, dispatch])

  const set = (key) => (e) => {
    setSuccess(null)
    setForm((f) => ({ ...f, [key]: e.target.value }))
  }

  function startNew(dispatchId = '') {
    setForm(blankForm(dispatchId))
    setMode('new')
    setError(null)
    setSuccess(null)
  }

  function handleRowClick(row) {
    setForm(toForm(row))
    setMode('view')
    setError(null)
    setSuccess(null)
  }

  async function handleSave() {
    setSuccess(null)
    const errors = checkReceipt(form, { dispatch, pending: pending ?? 0 })
    if (errors.length) {
      fieldError.fail(errors[0].field, errors[0].message)
      return
    }
    setSaving(true)
    setError(null)
    const payload = {
      dispatch_id: form.dispatch_id,
      receipt_date: form.receipt_date,
      vendor_dc_no: form.vendor_dc_no.trim() || null,
      received_qty: Number(form.received_qty || 0),
      vendor_reject_qty: Number(form.vendor_reject_qty || 0),
      remarks: form.remarks.trim() || null,
    }
    try {
      const saved = form.id ? await updateReceipt(form.id, payload) : await insertReceipt(payload, await getCurrentUserId())
      await onSaved()
      setForm(toForm(saved))
      setMode('view')
      setSuccess(`Receipt against DC ${dispatch.dc_no} saved.`)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const rows = filterRows(data.receiptRows, filters, { searchKeys: SEARCH_KEYS, dateKey: 'receipt_date' })
  const pendingRows = pendingSearch
    ? openDcs.filter((d) => ['dc_no', 'product_label', 'vendor_label'].some((k) => String(d[k]).toLowerCase().includes(pendingSearch.toLowerCase())))
    : openDcs

  return (
    <FieldErrorProvider value={fieldError}>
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
        onExportExcel={() => exportToCsv(LIST_COLUMNS, rows, 'inward_dcs.csv')}
        onExportPdf={() => exportToPdf(LIST_COLUMNS, rows, 'Inward DCs', 'inward_dcs')}
      />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
        <Banner tone="error" message={error} onClose={() => setError(null)} />
        {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-6 [&>div>section]:h-full">
          <div className="lg:col-span-3">
            <FormSection icon={Truck} title="1. Outward DC" subtitle="Pick a DC with qty still at the vendor" columns={2}>
              <Field label="Outward DC" required name="dispatch_id" width="long" className="basis-full">
                <SearchableSelect aria-label="Outward DC" options={dcOptions} value={form.dispatch_id} onChange={set('dispatch_id')} disabled={readOnly || Boolean(form.id)} placeholder="Select DC..." />
              </Field>
              <Field label="DC Date"><AutoFillBox value={dispatch?.dc_date} /></Field>
              <Field label="Vendor"><AutoFillBox value={dispatch?.vendor_label} /></Field>
              <Field label="Product" width="long"><AutoFillBox value={dispatch?.product_label} /></Field>
              <Field label="Step"><AutoFillBox value={dispatch?.step_label} /></Field>
              <Field label="Sent"><AutoFillBox value={fmt(dispatch?.qty)} unit="Nos" /></Field>
              <Field label="Pending at vendor"><AutoFillBox value={fmt(pending)} unit="Nos" /></Field>
            </FormSection>
          </div>
          <div className="lg:col-span-3">
            <FormSection icon={PackageCheck} title={`2. ${form.id ? 'Receipt (saved)' : 'New Receipt'}`} subtitle="Partial returns: add one receipt per vendor DC" columns={2}>
              <Field label="Receipt Date" required name="receipt_date">
                <TextInput type="date" value={form.receipt_date} onChange={set('receipt_date')} disabled={readOnly} />
              </Field>
              <Field label="Vendor DC No" name="vendor_dc_no">
                <TextInput value={form.vendor_dc_no} onChange={set('vendor_dc_no')} disabled={readOnly} />
              </Field>
              <Field label="Received Qty (good)" name="received_qty">
                <TextInput type="number" min="0" value={form.received_qty} onChange={set('received_qty')} disabled={readOnly} />
              </Field>
              <Field label="Vendor Rejects" name="vendor_reject_qty">
                <TextInput type="number" min="0" value={form.vendor_reject_qty} onChange={set('vendor_reject_qty')} disabled={readOnly} />
              </Field>
              <Field label="Remarks" name="remarks" width="long" className="basis-full">
                <TextInput value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
              </Field>
            </FormSection>
          </div>
        </div>

        <RecordsList
          title={`Pending at vendor (${openDcs.length})`}
          columns={PENDING_COLUMNS}
          rows={pendingRows}
          rowKey="id"
          selectedKey={form.id ? null : form.dispatch_id}
          onRowClick={canWrite ? (row) => startNew(row.id) : undefined}
          searchValue={pendingSearch}
          onSearchChange={setPendingSearch}
          searchPlaceholder="Search open DCs..."
        />

        <ListFilters filters={filters} onChange={setFilters} productOptions={data.jobWorkProductOptions} vendorOptions={data.vendorOptions} dateLabel="Receipt date" />
        <RecordsList
          title="Inward DCs (receipts)"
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
