import { useCallback, useEffect, useMemo, useState } from 'react'
import { PackagePlus, PackageMinus, Boxes } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import ActionToolbar from '../../components/ActionToolbar'
import FormSection, { Field, TextInput, AutoFillBox } from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import RecordsList from '../../components/RecordsList'
import StatusPill from '../../components/StatusPill'
import Banner from '../../components/Banner'
import ConfirmDialog from '../../components/ConfirmDialog'
import { FieldErrorProvider, useFieldError } from '../../components/FieldError'
import { listRawMaterials } from '../../data/queries/rawMaterials'
import { suppliersApi } from '../../data/queries/suppliers'
import { employeesApi } from '../../data/queries/employees'
import { productsApi } from '../../data/queries/products'
import { machinesApi } from '../../data/queries/machines'
import { listRmStock } from '../../data/queries/views'
import { listRmReceipts, listRmIssues, createRmReceipt, createRmIssue } from '../../data/queries/rmMovements'
import { canWrite as canWriteScreen } from '../../utils/constants'
import { dbErrorMessage } from '../../utils/dbErrors'
import { exportToCsv, exportToPdf } from '../../utils/exportUtils'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import { expiredCertWarning } from '../masters/approvalRules'
import { RM_STOCK_CHANGED, nextDocNo, stockMap, checkReceipt, checkIssue, toReceiptPayload, toIssuePayload, filterMovements } from './rmRules'

// Stores → Raw Material Receipt (GRN) / Raw Material Issue (sql/015). Layout
// after the demo's RM store screen: numbered details section, the RM's stock,
// then the list. Create + view only (corrections: a new entry with remarks).

const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }))
const INPUT = 'rounded border border-slate-300 px-2 py-1 text-xs'
const EMPTY_FILTERS = { search: '', rawMaterialId: '', supplierId: '', from: '', to: '' }

const KINDS = {
  receipt: {
    subKey: 'rm-receipt',
    title: 'Raw Material Receipt',
    subtitle: 'Receive raw material from suppliers (GRN)',
    icon: PackagePlus,
    section: '1. Receipt Details',
    sectionSub: 'Receive from supplier',
    prefix: 'GRN',
    noKey: 'grn_no',
    noLabel: 'GRN No',
    dateKey: 'grn_date',
    dateLabel: 'GRN Date',
    qtyLabel: 'Quantity Received',
    listTitle: 'Raw Material Receipt List',
    exportName: 'rm_receipts',
    blank: () => ({ grn_no: null, grn_date: todayISO(), supplier_id: '', supplier_doc_no: '', raw_material_id: '', qty: '', heat_no: '', received_by: '', remarks: '' }),
    columns: [
      { key: 'grn_no', label: 'GRN No' },
      { key: 'grn_date', label: 'GRN Date' },
      { key: 'supplier_label', label: 'Supplier' },
      { key: 'supplier_doc_no', label: 'Supplier Invoice / DC No' },
      { key: 'rm_label', label: 'Raw Material' },
      { key: 'qty_text', label: 'Qty Received' },
      { key: 'uom', label: 'UoM' },
      { key: 'heat_no', label: 'Heat / Batch No' },
      { key: 'employee_label', label: 'Received By' },
      { key: 'remarks', label: 'Remarks' },
    ],
    searchKeys: ['grn_no', 'supplier_label', 'supplier_doc_no', 'rm_label', 'heat_no', 'remarks'],
  },
  issue: {
    subKey: 'rm-issue',
    title: 'Raw Material Issue',
    subtitle: 'Issue raw material to production',
    icon: PackageMinus,
    section: '1. Issue Details',
    sectionSub: 'Issue to production',
    prefix: 'ISS',
    noKey: 'issue_no',
    noLabel: 'Issue No',
    dateKey: 'issue_date',
    dateLabel: 'Issue Date',
    qtyLabel: 'Quantity Issued',
    listTitle: 'Raw Material Issue List',
    exportName: 'rm_issues',
    blank: () => ({ issue_no: null, issue_date: todayISO(), raw_material_id: '', qty: '', product_id: '', machine_id: '', issued_by: '', remarks: '' }),
    columns: [
      { key: 'issue_no', label: 'Issue No' },
      { key: 'issue_date', label: 'Issue Date' },
      { key: 'rm_label', label: 'Raw Material' },
      { key: 'qty_text', label: 'Qty Issued' },
      { key: 'uom', label: 'UoM' },
      { key: 'product_label', label: 'Issued to – Product' },
      { key: 'machine_label', label: 'Issued to – Machine' },
      { key: 'employee_label', label: 'Issued By' },
      { key: 'remarks', label: 'Remarks' },
    ],
    searchKeys: ['issue_no', 'rm_label', 'product_label', 'machine_label', 'remarks'],
  },
}

const label = (r, codeKey = 'code', nameKey = 'name') => (r ? [r[codeKey], r[nameKey]].filter(Boolean).join(' – ') : '')
const activeOrPicked = (rows, picked) => rows.filter((r) => r.is_active !== false || r.id === picked)

/** Stock of every RM (v_rm_stock): opening, received, issued, balance, min. */
export function RmStockPanel({ stockRows, selectedId, onPick }) {
  const [belowOnly, setBelowOnly] = useState(false)
  const rows = stockRows.filter((s) => (s.is_active !== false || s.raw_material_id === selectedId) && (!belowOnly || s.below_min))
  return (
    <section aria-label="Raw material stock" className="overflow-hidden rounded-md border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 bg-brandsky px-4 py-2">
        <Boxes size={14} className="text-brandnavy" />
        <h2 className="text-sm font-semibold text-brandnavy">Raw material stock</h2>
        <span className="text-xs text-slate-500">Balance = opening + received − issued</span>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-700">
          <input type="checkbox" checked={belowOnly} onChange={(e) => setBelowOnly(e.target.checked)} /> Below minimum only
        </label>
      </div>
      <div className="max-h-56 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-white">
            <tr className="text-left text-slate-600">
              <th className="px-3 py-1">RM Code</th>
              <th className="px-3 py-1">Name</th>
              <th className="px-3 py-1">UoM</th>
              <th className="px-3 py-1 text-right">Opening</th>
              <th className="px-3 py-1 text-right">Received</th>
              <th className="px-3 py-1 text-right">Issued</th>
              <th className="px-3 py-1 text-right">Balance</th>
              <th className="px-3 py-1 text-right">Minimum Stock Qty</th>
              <th className="px-3 py-1">Stock</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.raw_material_id} onClick={() => onPick?.(s.raw_material_id)} className={`cursor-pointer border-t border-slate-100 ${s.raw_material_id === selectedId ? 'bg-brandsky/60' : 'hover:bg-sky-50'}`}>
                <td className="px-3 py-1">{s.rm_code}</td>
                <td className="px-3 py-1">{s.name}</td>
                <td className="px-3 py-1">{s.uom}</td>
                <td className="px-3 py-1 text-right tabular-nums">{fmt(s.opening)}</td>
                <td className="px-3 py-1 text-right tabular-nums">{fmt(s.received)}</td>
                <td className="px-3 py-1 text-right tabular-nums">{fmt(s.issued)}</td>
                <td className="px-3 py-1 text-right font-semibold tabular-nums">{fmt(s.balance)}</td>
                <td className="px-3 py-1 text-right tabular-nums">{fmt(s.min_stock)}</td>
                <td className="px-3 py-1">{s.below_min ? <StatusPill status="Below minimum" /> : ''}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-2 text-slate-400">{belowOnly ? 'No raw material is below its minimum.' : 'No raw materials yet (Masters → Raw Material Master).'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function RmMovementScreen({ kind, role }) {
  const K = KINDS[kind]
  const canWrite = canWriteScreen('stores', role, K.subKey)
  const [raw, setRaw] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(K.blank)
  const [certWarnings, setCertWarnings] = useState(null)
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
      const [materials, stockRows, suppliers, employees, products, machines, entries] = await Promise.all([
        listRawMaterials(),
        listRmStock(),
        kind === 'receipt' ? suppliersApi.list() : Promise.resolve([]),
        employeesApi.list(),
        kind === 'issue' ? productsApi.list() : Promise.resolve([]),
        kind === 'issue' ? machinesApi.list() : Promise.resolve([]),
        kind === 'receipt' ? listRmReceipts() : listRmIssues(),
      ])
      setRaw({ materials, stockRows, suppliers, employees, products, machines, entries })
    } catch (e) {
      setLoadError(dbErrorMessage(e, 'Could not load raw material data.'))
    }
  }, [kind])

  useEffect(() => {
    reload()
  }, [reload])

  const data = useMemo(() => {
    if (!raw) return null
    const byId = (rows) => new Map(rows.map((r) => [r.id, r]))
    const materialsById = byId(raw.materials)
    const suppliersById = byId(raw.suppliers)
    const employeesById = byId(raw.employees)
    const productsById = byId(raw.products)
    const machinesById = byId(raw.machines)
    const rows = raw.entries.map((e) => {
      const rm = materialsById.get(e.raw_material_id)
      return {
        ...e,
        rm_label: label(rm, 'rm_code'),
        uom: rm?.uom ?? '',
        qty_text: fmt(e.qty),
        supplier_label: label(suppliersById.get(e.supplier_id)),
        product_label: label(productsById.get(e.product_id), 'part_no'),
        machine_label: label(machinesById.get(e.machine_id)),
        employee_label: label(employeesById.get(e.received_by ?? e.issued_by), 'code'),
      }
    })
    return {
      ...raw,
      materialsById,
      suppliersById,
      stock: stockMap(raw.stockRows),
      rows,
      existingNos: new Set(raw.entries.map((e) => String(e[K.noKey]).trim().toLowerCase())),
      suggestedNo: nextDocNo(K.prefix, raw.entries.map((e) => e[K.noKey])),
    }
  }, [raw, K])

  // Doc no: null = use the suggested next number until the user types one.
  const docNo = form[K.noKey] ?? data?.suggestedNo ?? ''
  const shownForm = { ...form, [K.noKey]: docNo }
  const rm = data?.materialsById.get(form.raw_material_id)
  const rmStock = data?.stock.get(form.raw_material_id)

  const set = (key) => (e) => {
    setSuccess(null)
    setForm((f) => ({ ...f, [key]: e.target.value }))
  }

  function startNew() {
    setForm(K.blank())
    setMode('new')
    setError(null)
    setSuccess(null)
  }

  function handleRowClick(row) {
    setForm({ id: row.id, ...Object.fromEntries(Object.keys(K.blank()).map((k) => [k, row[k] === null || row[k] === undefined ? '' : String(row[k])])) })
    setMode('view')
    setError(null)
    setSuccess(null)
  }

  async function handleSave() {
    setSuccess(null)
    const ctx = { existingNos: data.existingNos, materialsById: data.materialsById, suppliersById: data.suppliersById, stock: data.stock, today: todayISO() }
    const errors = kind === 'receipt' ? checkReceipt(shownForm, ctx) : checkIssue(shownForm, ctx)
    if (errors.length) {
      fieldError.fail(errors[0].field, errors[0].message)
      return
    }
    // Expired supplier certificate: warning only (sql/018).
    const warnings = kind === 'receipt' ? expiredCertWarning(data.suppliersById.get(shownForm.supplier_id), todayISO(), 'Supplier') : []
    if (warnings.length) setCertWarnings(warnings)
    else await saveEntry()
  }

  async function saveEntry() {
    setCertWarnings(null)
    setSaving(true)
    setError(null)
    try {
      if (kind === 'receipt') await createRmReceipt(toReceiptPayload(shownForm))
      else await createRmIssue(toIssuePayload(shownForm))
      window.dispatchEvent(new Event(RM_STOCK_CHANGED))
      await reload()
      const no = docNo.trim()
      startNew()
      setSuccess(`${K.noLabel} ${no} saved.`)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const rows = data ? filterMovements(data.rows, filters, { dateKey: K.dateKey, searchKeys: K.searchKeys }) : []
  const pick = (rows, codeKey, picked) => toOptions(readOnly ? rows : activeOrPicked(rows, picked), codeKey)
  const Icon = K.icon

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title={K.title} subtitle={canWrite ? K.subtitle : 'Read-only access'} />
      <FieldErrorProvider value={fieldError}>
        <ConfirmDialog
          open={Boolean(certWarnings)}
          tone="notice"
          title="Please check this GRN"
          confirmLabel="Save anyway"
          cancelLabel="Go back"
          body={certWarnings?.join(' ')}
          onConfirm={saveEntry}
          onClose={() => setCertWarnings(null)}
        />
        <ActionToolbar
          showCrudButtons={canWrite}
          showDelete={false}
          saving={saving}
          onNew={startNew}
          onSave={handleSave}
          onClear={startNew}
          canSave={!readOnly && !saving && Boolean(data)}
          canEdit={false}
          onExportExcel={() => exportToCsv(K.columns, rows, `${K.exportName}.csv`)}
          onExportPdf={() => exportToPdf(K.columns, rows, K.listTitle, K.exportName)}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-page p-2">
          <Banner tone="error" message={loadError} />
          <Banner tone="error" message={error} onClose={() => setError(null)} />
          {success && <Banner tone="success" message={success} onClose={() => setSuccess(null)} />}
          {mode === 'view' && <p className="rounded border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">Saved entry (view only). Click New to enter another.</p>}

          {!data ? (
            !loadError && <p className="text-sm text-slate-500">Loading...</p>
          ) : (
            <>
              <FormSection icon={Icon} title={K.section} subtitle={K.sectionSub} columns={2}>
                <Field label={K.noLabel} required name={K.noKey}>
                  <TextInput aria-label={K.noLabel} value={docNo} onChange={set(K.noKey)} disabled={readOnly} />
                </Field>
                <Field label={K.dateLabel} required name={K.dateKey}>
                  <TextInput aria-label={K.dateLabel} type="date" value={form[K.dateKey]} max={todayISO()} onChange={set(K.dateKey)} disabled={readOnly} />
                </Field>
                {kind === 'receipt' && (
                  <>
                    <Field label="Supplier" required name="supplier_id" width="long">
                      <SearchableSelect aria-label="Supplier" options={pick(data.suppliers, 'code', form.supplier_id)} value={form.supplier_id} onChange={set('supplier_id')} disabled={readOnly} placeholder="Select supplier..." />
                    </Field>
                    <Field label="Supplier Invoice / DC No" name="supplier_doc_no">
                      <TextInput aria-label="Supplier Invoice / DC No" value={form.supplier_doc_no} onChange={set('supplier_doc_no')} disabled={readOnly} />
                    </Field>
                  </>
                )}
                <Field label="Raw Material" required name="raw_material_id" width="long">
                  <SearchableSelect aria-label="Raw Material" options={pick(data.materials, 'rm_code', form.raw_material_id)} value={form.raw_material_id} onChange={set('raw_material_id')} disabled={readOnly} placeholder="Select raw material..." />
                </Field>
                <Field label="Current Stock">
                  <AutoFillBox value={rmStock ? fmt(rmStock.balance) : ''} unit={rm?.uom} />
                </Field>
                {kind === 'receipt' && (
                  <>
                    <Field label="Raw Material Type"><AutoFillBox value={rm?.rm_type} /></Field>
                    <Field label="Category"><AutoFillBox value={rm?.category} /></Field>
                    <Field label="Dia / A/F (mm)"><AutoFillBox value={rm?.dia_mm} /></Field>
                    <Field label="Colour Code"><AutoFillBox value={rm?.colour_code} /></Field>
                    <Field label="RM Source"><AutoFillBox value={rm?.rm_source} /></Field>
                  </>
                )}
                <Field label={K.qtyLabel} required name="qty">
                  <div className="flex overflow-hidden rounded border border-gray-300">
                    <input aria-label={K.qtyLabel} type="number" min="0" step="any" value={form.qty} onChange={set('qty')} disabled={readOnly} placeholder="Enter Quantity" className="min-w-0 flex-1 px-3 py-1.5 text-sm focus:outline-none disabled:bg-slate-50" />
                    <span className="border-l border-gray-300 bg-gray-100 px-3 py-1.5 text-sm text-gray-500">{rm?.uom || '—'}</span>
                  </div>
                </Field>
                {kind === 'receipt' ? (
                  <Field label="Heat / Batch No" name="heat_no">
                    <TextInput aria-label="Heat / Batch No" value={form.heat_no} onChange={set('heat_no')} disabled={readOnly} />
                  </Field>
                ) : (
                  <>
                    <Field label="Issued to – Product" name="product_id" width="long">
                      <SearchableSelect aria-label="Issued to product" options={pick(data.products, 'part_no', form.product_id)} value={form.product_id} onChange={set('product_id')} disabled={readOnly} placeholder="Optional" />
                    </Field>
                    <Field label="Issued to – Machine" name="machine_id">
                      <SearchableSelect aria-label="Issued to machine" options={pick(data.machines, 'code', form.machine_id)} value={form.machine_id} onChange={set('machine_id')} disabled={readOnly} placeholder="Optional" />
                    </Field>
                  </>
                )}
                <Field label={kind === 'receipt' ? 'Received By' : 'Issued By'} name={kind === 'receipt' ? 'received_by' : 'issued_by'}>
                  <SearchableSelect aria-label={kind === 'receipt' ? 'Received by' : 'Issued by'} options={pick(data.employees, 'code', form.received_by ?? form.issued_by)} value={kind === 'receipt' ? form.received_by : form.issued_by} onChange={set(kind === 'receipt' ? 'received_by' : 'issued_by')} disabled={readOnly} placeholder="Optional" />
                </Field>
                <Field label="Remarks" name="remarks" width="long">
                  <TextInput aria-label="Remarks" value={form.remarks} onChange={set('remarks')} disabled={readOnly} />
                </Field>
              </FormSection>

              <RmStockPanel stockRows={[...data.stock.values()]} selectedId={form.raw_material_id} onPick={(id) => setFilters((f) => ({ ...f, rawMaterialId: f.rawMaterialId === id ? '' : id }))} />

              <div role="group" aria-label="List filters" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <label className="flex w-56 flex-col gap-0.5">
                  <span className="text-slate-600">Raw material</span>
                  <SearchableSelect aria-label="Filter by raw material" options={toOptions(data.materials, 'rm_code')} value={filters.rawMaterialId} onChange={(e) => setFilters((f) => ({ ...f, rawMaterialId: e.target.value }))} placeholder="All raw materials" />
                </label>
                {kind === 'receipt' && (
                  <label className="flex w-56 flex-col gap-0.5">
                    <span className="text-slate-600">Supplier</span>
                    <SearchableSelect aria-label="Filter by supplier" options={toOptions(data.suppliers, 'code')} value={filters.supplierId} onChange={(e) => setFilters((f) => ({ ...f, supplierId: e.target.value }))} placeholder="All suppliers" />
                  </label>
                )}
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date from</span>
                  <input type="date" aria-label="Date from" className={INPUT} value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-600">Date to</span>
                  <input type="date" aria-label="Date to" className={INPUT} value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
                </label>
                {(filters.rawMaterialId || filters.supplierId || filters.from || filters.to) && (
                  <button type="button" onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, search: f.search }))} className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50">Clear filters</button>
                )}
              </div>

              <RecordsList
                title={K.listTitle}
                columns={K.columns}
                rows={rows}
                rowKey="id"
                selectedKey={form.id}
                onRowClick={handleRowClick}
                searchValue={filters.search}
                onSearchChange={(search) => setFilters((f) => ({ ...f, search }))}
                searchPlaceholder={`Search ${K.noLabel.toLowerCase()}, raw material, remarks...`}
              />
            </>
          )}
        </div>
      </FieldErrorProvider>
    </div>
  )
}
