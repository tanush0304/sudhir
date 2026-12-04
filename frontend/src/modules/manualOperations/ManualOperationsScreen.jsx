import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Save } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import SearchableSelect from '../../components/SearchableSelect'
import SelectAddNew from '../../components/SelectAddNew'
import Banner from '../../components/Banner'
import ConfirmDialog from '../../components/ConfirmDialog'
import { shiftsApi } from '../../data/queries/shifts'
import { employeesApi } from '../../data/queries/employees'
import { productsApi } from '../../data/queries/products'
import { operationsApi, findOrCreateOperation } from '../../data/queries/operations'
import { reasonsApi, findOrCreateReason, withReason } from '../../data/queries/reasons'
import { listManualOpsFor, insertManualOp, updateManualOp } from '../../data/queries/manualOperationLogs'
import { getCurrentUserId } from '../../data/queries/currentUser'
import { listAllRouteSteps, listProductionForStock, listManualForStock, listDispatches, listReceipts } from '../../data/queries/jobWork'
import { routesByProduct, stockContext, stepsOfType } from '../route/stageStock'
import { suggestManualStep } from '../route/routeRules'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import { activeShifts, defaultShift, yesterdayISO } from '../productionLog/productionLogRules'
import { buildOpRows, emptyOpRow, isOpRowEmpty, checkOpRows, toOpPayload, opRowFromLog, opsSummary } from './manualOpsRules'

const CELL = 'w-full min-w-0 rounded border border-slate-300 px-1.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30 disabled:bg-slate-50 disabled:text-slate-600'
const NUM = `${CELL} text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`
// Frozen first column: stays put while the rest of the grid scrolls sideways.
const STICKY = 'sticky left-0 z-10 shadow-[1px_0_0_0_#e2e8f0]'
const fmt = (n) => n.toLocaleString('en-IN')
const HEADERS = ['Employee', 'Part No', 'Part Name', 'Operation', 'Step', 'Qty done', 'Rejected', 'Rejection reason', 'Hours', 'Remarks']

/** Production → Manual Operations: employee-wise manual work per date + shift
 * (demo UX: shift, employee, part no with part name filled in). */
export default function ManualOperationsScreen({ role }) {
  const canWrite = canWriteModule('production', role)
  const canAddOperation = canWriteModule('masters', role) // operations / reasons master: admin write (RLS)
  const [date, setDate] = useState(yesterdayISO)
  const [shiftId, setShiftId] = useState('')
  const [masters, setMasters] = useState(null) // { shifts, employees, products, operations, reasons }
  const [rows, setRows] = useState([])
  const [dirty, setDirty] = useState(false)
  const [fetching, setLoading] = useState(true)
  // date|shift whose rows are in the grid: until it matches the picked
  // date / shift the screen counts as loading (no stale rows under the new heading).
  const [loadedFor, setLoadedFor] = useState('')
  const loadSeq = useRef(0)
  const loading = fetching || loadedFor !== `${date}|${shiftId}`
  const [loadError, setLoadError] = useState(null)
  const [status, setStatus] = useState({}) // row key -> { errors, saveError }
  const [banner, setBanner] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(null) // checked rows waiting for warning confirmation
  const [stockManual, setStockManual] = useState([]) // all dates' manual logs (stock columns), refreshed after save

  useEffect(() => {
    Promise.all([
      shiftsApi.list(), employeesApi.list(), productsApi.list(), operationsApi.list(), reasonsApi.list(),
      listAllRouteSteps(), listProductionForStock(), listManualForStock(), listDispatches(), listReceipts(),
    ])
      .then(([shifts, employees, products, operations, reasons, routeSteps, stockProd, manualLogs, dispatches, receipts]) => {
        setMasters({ shifts, employees, products, operations, reasons, routes: routesByProduct(routeSteps), stockProd, dispatches, receipts })
        setStockManual(manualLogs)
        const def = defaultShift(shifts)
        setShiftId(def?.id ?? '')
        if (!def) setLoading(false)
      })
      .catch((e) => {
        setLoadError(dbErrorMessage(e, 'Could not load masters.'))
        setLoading(false)
      })
  }, [])

  const load = useCallback(async (d, sId, m) => {
    const seq = ++loadSeq.current
    setLoading(true)
    setLoadError(null)
    setStatus({})
    setBanner(null)
    try {
      const opName = (id) => m.operations.find((o) => o.id === id)?.name
      const logs = await listManualOpsFor(d, sId)
      if (seq !== loadSeq.current) return // a newer date / shift was picked meanwhile
      setRows(buildOpRows(logs, (row) => suggestManualStep(m.routes.get(row.product_id) ?? [], opName(row.operation_id))))
      setDirty(false)
    } catch (e) {
      if (seq !== loadSeq.current) return
      setLoadError(dbErrorMessage(e, 'Could not load entries.'))
    } finally {
      if (seq === loadSeq.current) {
        setLoadedFor(`${d}|${sId}`)
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    if (masters && shiftId) load(date, shiftId, masters)
  }, [date, shiftId, masters, load])

  const lookups = useMemo(() => {
    if (!masters) return null
    const active = (list) => list.filter((r) => r.is_active !== false)
    return {
      shift: masters.shifts.find((s) => s.id === shiftId),
      shiftOptions: activeShifts(masters.shifts),
      routes: masters.routes,
      productsById: new Map(masters.products.map((p) => [p.id, p])),
      operationsById: new Map(masters.operations.map((o) => [o.id, o])),
      employeeOptions: toOptions(masters.employees, 'code'),
      productOptions: toOptions(masters.products, 'part_no', null),
      operationOptions: toOptions(masters.operations, 'name', null),
      rejectionOptions: active(masters.reasons).filter((r) => r.reason_type === 'REJECTION').map((r) => ({ value: r.id, label: r.reason })),
    }
  }, [masters, shiftId])

  // Add-new from a row's Operation picker: create (or reuse) the master row, add it to the list, pick it.
  async function addOperation(rowKey, name) {
    const op = await findOrCreateOperation(name, masters.operations)
    setMasters((m) => ({ ...m, operations: [...m.operations.filter((o) => o.id !== op.id), op].sort((a, b) => a.name.localeCompare(b.name)) }))
    edit(rowKey, 'operation_id', op.id)
  }

  // Add-new from a row's Rejection reason picker (type REJECTION), same pattern.
  async function addReason(rowKey, name) {
    const reason = await findOrCreateReason(name, 'REJECTION', masters.reasons)
    setMasters((m) => ({ ...m, reasons: withReason(m.reasons, reason) }))
    edit(rowKey, 'rejection_reason_id', reason.id)
  }

  function guardDiscard() {
    return !dirty || window.confirm('You have unsaved changes. Discard them?')
  }
  function changeDate(next) {
    if (next && next !== date && guardDiscard()) setDate(next)
  }
  function changeShift(next) {
    if (next && next !== shiftId && guardDiscard()) setShiftId(next)
  }

  function edit(key, field, value) {
    // Part or operation change -> the matching MANUAL step of the part's route.
    const withStep = (r) => {
      if (field !== 'product_id' && field !== 'operation_id') return {}
      const next = { ...r, [field]: value }
      return { step_no: suggestManualStep(lookups.routes.get(next.product_id) ?? [], lookups.operationsById.get(next.operation_id)?.name) }
    }
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value, ...withStep(r) } : r)))
    setStatus((s) => (s[key] ? { ...s, [key]: undefined } : s))
    setDirty(true)
  }
  function addRow() {
    setRows((rs) => [...rs, emptyOpRow()])
  }
  function removeNewRow(key) {
    setRows((rs) => rs.filter((r) => r.key !== key))
  }

  // Stock for "available at step" warnings, without these rows' saved versions.
  function checkAll() {
    const onScreen = new Set(rows.filter((r) => r.id).map((r) => r.id))
    return checkOpRows(rows, {
      routes: masters.routes,
      stockCtx: stockContext({ routes: masters.routes, prodLogs: masters.stockProd, manualLogs: stockManual.filter((l) => !onScreen.has(l.id)), dispatches: masters.dispatches, receipts: masters.receipts }),
    })
  }

  function handleSaveAll() {
    setBanner(null)
    const checked = checkAll()
    setStatus(Object.fromEntries(checked.map((c) => [c.row.key, { errors: c.errors, warnings: c.warnings }])))
    if (checked.length === 0) return setBanner({ tone: 'error', message: 'Nothing to save: every row is empty.' })
    const bad = checked.filter((c) => c.errors.length)
    if (bad.length) return setBanner({ tone: 'error', message: `${bad.length} row(s) have errors -- fix the rows marked in red, then Save all again.` })
    if (checked.some((c) => c.warnings.length)) return setConfirm(checked.filter((c) => c.warnings.length))
    return saveRows(checked)
  }

  async function saveRows(checked) {
    setSaving(true)
    const userId = await getCurrentUserId().catch(() => null)
    const failures = {}
    const saved = {}
    for (const { row } of checked) {
      try {
        const payload = toOpPayload(row, date, shiftId)
        saved[row.key] = row.id ? await updateManualOp(row.id, payload) : await insertManualOp(payload, userId)
      } catch (e) {
        failures[row.key] = dbErrorMessage(e)
      }
    }
    setRows((rs) => rs.map((r) => (saved[r.key] ? { ...opRowFromLog(saved[r.key]), key: r.key } : r)))
    setStatus((s) => {
      const next = { ...s }
      for (const key of Object.keys(saved)) next[key] = undefined
      for (const [key, message] of Object.entries(failures)) next[key] = { ...(s[key] ?? {}), saveError: message }
      return next
    })
    const failed = Object.keys(failures).length
    const ok = Object.keys(saved).length
    setBanner(failed ? { tone: 'error', message: `${ok} row(s) saved, ${failed} failed -- see the rows marked in red.` } : { tone: 'success', message: `${ok} row(s) saved for ${date} (${lookups.shift?.name ?? ''} shift).` })
    setDirty(failed > 0)
    setSaving(false)
    listManualForStock()
      .then(setStockManual)
      .catch(() => {})
  }

  const summary = useMemo(() => opsSummary(rows, (id) => lookups?.operationsById.get(id)?.name ?? '?'), [rows, lookups])
  const ro = !canWrite

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Manual Operations" subtitle={canWrite ? 'Employee-wise manual work per date and shift' : 'Read-only access'} />
      <ConfirmDialog
        open={Boolean(confirm)}
        tone="notice"
        title="Please check these entries"
        confirmLabel="Save anyway"
        cancelLabel="Go back"
        body={
          <span className="block max-h-64 space-y-1.5 overflow-y-auto">
            {confirm?.map(({ row, warnings }) => (
              <span key={row.key} className="block">
                <strong>{lookups?.productsById.get(row.product_id)?.part_no}</strong>
                {warnings.map((w) => (
                  <span key={w} className="block">• {w}</span>
                ))}
              </span>
            ))}
          </span>
        }
        onConfirm={() => saveRows(checkAll())}
        onClose={() => setConfirm(null)}
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[#D5E3F4] bg-white px-4 py-2">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Date
          <input type="date" aria-label="Entry date" className="rounded border border-slate-300 px-2 py-1 text-sm" value={date} max={todayISO()} onChange={(e) => changeDate(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Shift
          <select aria-label="Shift" className="rounded border border-slate-300 px-2 py-1 text-sm" value={shiftId} onChange={(e) => changeShift(e.target.value)} disabled={!lookups}>
            {lookups?.shiftOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        {canWrite && (
          <button type="button" onClick={handleSaveAll} disabled={saving || loading || !lookups} className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg bg-brandblue px-4 text-[13.5px] font-medium text-white shadow-sm hover:bg-brandnavy disabled:opacity-60">
            <Save size={16} /> {saving ? 'Saving...' : 'Save all'}
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-page p-3">
        <Banner tone="error" message={loadError} />
        {banner && <Banner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} />}

        {masters && !shiftId ? (
          <p className="text-sm text-slate-500">No active shifts. Add one in Masters → Shift Master.</p>
        ) : loading || !lookups ? (
          !loadError && <p className="text-sm text-slate-500">Loading...</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[1100px] table-fixed text-xs">
                <colgroup>
                  <col className="w-[190px]" /><col className="w-[130px]" /><col className="w-[140px]" /><col className="w-[130px]" /><col className="w-[110px]" /><col className="w-[64px]" />
                  <col className="w-[58px]" /><col className="w-[130px]" /><col className="w-[52px]" /><col className="min-w-[110px]" />
                </colgroup>
                <thead className="bg-brandsky text-left text-brandnavy">
                  <tr>
                    {HEADERS.map((h, i) => (
                      <th key={h} className={`px-1.5 py-2 font-semibold leading-tight ${i === 0 ? `${STICKY} z-20 bg-brandsky` : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const st = status[row.key]
                    const problems = [...(st?.errors ?? []), ...(st?.saveError ? [st.saveError] : [])]
                    return (
                      <RowGroup key={row.key} problems={problems} warnings={st?.warnings ?? []}>
                        <tr className={`border-t border-slate-200 ${problems.length ? 'bg-red-50' : ''}`}>
                          <td className={`${STICKY} px-1.5 py-1 ${problems.length ? 'bg-red-50' : 'bg-white'}`}>
                            <div className="flex items-center gap-1">
                              <div className="min-w-0 flex-1"><SearchableSelect aria-label="Employee" options={lookups.employeeOptions} value={row.employee_id} disabled={ro} onChange={(e) => edit(row.key, 'employee_id', e.target.value)} /></div>
                              {canWrite && !row.id && (
                                <button type="button" onClick={() => removeNewRow(row.key)} aria-label="Remove row" title="Remove this unsaved row" className="shrink-0 rounded px-1 text-[13px] leading-none text-red-700 hover:bg-red-50">×</button>
                              )}
                            </div>
                          </td>
                          <td className="px-1.5 py-1"><SearchableSelect aria-label="Part No" options={lookups.productOptions} value={row.product_id} disabled={ro} onChange={(e) => edit(row.key, 'product_id', e.target.value)} /></td>
                          <td className="truncate px-1.5 py-1 text-slate-700" data-testid="part-name">{lookups.productsById.get(row.product_id)?.name ?? ''}</td>
                          <td className="px-1.5 py-1"><SelectAddNew aria-label="Operation" options={lookups.operationOptions} value={row.operation_id} disabled={ro} onChange={(e) => edit(row.key, 'operation_id', e.target.value)} onAdd={canAddOperation ? (name) => addOperation(row.key, name) : undefined} /></td>
                          <td className="px-1.5 py-1"><StepSelect route={lookups.routes.get(row.product_id)} value={row.step_no} disabled={ro} onChange={(v) => edit(row.key, 'step_no', v)} /></td>
                          <td className="px-1.5 py-1"><input aria-label="Qty done" type="number" min="0" className={NUM} value={row.qty_done} disabled={ro} onChange={(e) => edit(row.key, 'qty_done', e.target.value)} /></td>
                          <td className="px-1.5 py-1"><input aria-label="Rejected" type="number" min="0" className={NUM} value={row.rejected_qty} disabled={ro} onChange={(e) => edit(row.key, 'rejected_qty', e.target.value)} /></td>
                          <td className="px-1.5 py-1"><SelectAddNew aria-label="Rejection reason" options={lookups.rejectionOptions} value={row.rejection_reason_id} disabled={ro} onChange={(e) => edit(row.key, 'rejection_reason_id', e.target.value)} onAdd={canAddOperation ? (name) => addReason(row.key, name) : undefined} /></td>
                          <td className="px-1.5 py-1"><input aria-label="Hours" type="number" step="0.5" min="0" max="24" className={NUM} value={row.hours} disabled={ro} onChange={(e) => edit(row.key, 'hours', e.target.value)} /></td>
                          <td className="px-1.5 py-1"><input aria-label="Remarks" className={CELL} value={row.remarks} disabled={ro} onChange={(e) => edit(row.key, 'remarks', e.target.value)} /></td>
                        </tr>
                      </RowGroup>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {canWrite && (
              <button type="button" onClick={addRow} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
                <Plus size={14} /> Add row
              </button>
            )}

            <section aria-label="Day summary" className="rounded-lg border border-slate-200 bg-white p-3">
              <h2 className="mb-2 text-sm font-semibold text-brandnavy">Day summary — {date}, {lookups.shift?.name} shift</h2>
              <dl className="mb-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Stat label="Qty done" value={fmt(summary.qtyDone)} />
                <Stat label="Rejected" value={fmt(summary.rejected)} />
              </dl>
              {summary.byOperation.length > 0 && (
                <table className="text-xs">
                  <thead className="text-left text-slate-500">
                    <tr><th className="pr-6 font-medium">Operation</th><th className="pr-6 text-right font-medium">Qty done</th><th className="text-right font-medium">Rejected</th></tr>
                  </thead>
                  <tbody>
                    {summary.byOperation.map((o) => (
                      <tr key={o.operation_id}><td className="pr-6">{o.name}</td><td className="pr-6 text-right">{fmt(o.qtyDone)}</td><td className="text-right">{fmt(o.rejected)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {rows.every(isOpRowEmpty) && <p className="text-sm text-slate-500">No entries for this shift yet.</p>}
            </section>
          </>
        )}
      </div>
    </div>
  )
}

function RowGroup({ children, problems, warnings = [] }) {
  return (
    <>
      {children}
      {(problems.length > 0 || warnings.length > 0) && (
        <tr>
          <td colSpan={HEADERS.length} className="px-2 pb-1.5 text-[11px]">
            {problems.map((p) => (
              <span key={p} role="alert" className="mr-3 inline-block text-red-700">✕ {p}</span>
            ))}
            {problems.length === 0 && warnings.map((w) => (
              <span key={w} className="mr-3 inline-block text-amber-700">⚠ {w}</span>
            ))}
          </td>
        </tr>
      )}
    </>
  )
}

/** The part's MANUAL route steps; '—' when it has none. */
function StepSelect({ route = [], value, disabled, onChange }) {
  const steps = stepsOfType(route, 'MANUAL')
  const known = steps.some((s) => String(s.step_no) === String(value))
  return (
    <select aria-label="Step" className={CELL} value={value ?? ''} disabled={disabled || (steps.length === 0 && !value)} onChange={(e) => onChange(e.target.value)}>
      <option value="">{steps.length ? 'Select...' : '—'}</option>
      {value && !known && <option value={value}>{value} (not a manual step)</option>}
      {steps.map((s) => (
        <option key={s.step_no} value={String(s.step_no)}>{s.step_no} – {s.operation}</option>
      ))}
    </select>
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
