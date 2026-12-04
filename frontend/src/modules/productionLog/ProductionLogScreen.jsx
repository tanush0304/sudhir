import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Save, AlertTriangle } from 'lucide-react'
import PageHeader from '../../components/PageHeader'
import SearchableSelect from '../../components/SearchableSelect'
import SelectAddNew from '../../components/SelectAddNew'
import Banner from '../../components/Banner'
import ConfirmDialog from '../../components/ConfirmDialog'
import { machinesApi } from '../../data/queries/machines'
import { productsApi } from '../../data/queries/products'
import { cycleTimesApi } from '../../data/queries/cycleTimes'
import { employeesApi } from '../../data/queries/employees'
import { reasonsApi, findOrCreateReason, withReason } from '../../data/queries/reasons'
import { shiftsApi } from '../../data/queries/shifts'
import { listLogsForShift, insertLog, updateLog } from '../../data/queries/productionLogs'
import { listAllRouteSteps, listProductionForStock, listManualForStock, listDispatches, listReceipts } from '../../data/queries/jobWork'
import { routesByProduct, stockContext, stepsOfType } from '../route/stageStock'
import { suggestMachineStep } from '../route/routeRules'
import { getCurrentUserId } from '../../data/queries/currentUser'
import { dbErrorMessage } from '../../utils/dbErrors'
import { canWrite as canWriteModule } from '../../utils/constants'
import { todayISO } from '../../utils/dates'
import { toOptions } from '../../utils/masterOptions'
import { buildGrid, emptyRow, isRowEmpty, checkGrid, cycleTimeLookup, toPayload, rowFromLog, daySummary, missingMachines, yesterdayISO, activeShifts, defaultShift, shiftHoursFor } from './productionLogRules'

const CELL = 'w-full min-w-0 rounded border border-slate-300 px-1.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30 disabled:bg-slate-50 disabled:text-slate-600'
const NUM = `${CELL} text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`
// Frozen first column: stays put while the rest of the grid scrolls sideways.
const STICKY = 'sticky left-0 z-10 shadow-[1px_0_0_0_#e2e8f0]'
const COLUMNS = ['Machine', 'Product', 'Step', 'Operator', 'Shift hrs', 'Lunch min', 'Produced', 'Rejected', 'Rejection reason', 'Downtime min', 'Downtime reason', 'Remarks']
const fmt = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('en-IN'))

export default function ProductionLogScreen({ role }) {
  const canWrite = canWriteModule('production', role)
  const canAddReason = canWriteModule('masters', role) // reasons master: admin write (RLS)
  const [date, setDate] = useState(yesterdayISO)
  const [shiftId, setShiftId] = useState('')
  const [stockProd, setStockProd] = useState([]) // all dates' production logs (stock columns), refreshed after save
  const [masters, setMasters] = useState(null) // { machines, products, employees, reasons }
  const [rows, setRows] = useState([])
  const [dirty, setDirty] = useState(false)
  const [fetching, setLoading] = useState(true)
  // date|shift whose rows are in the grid: until it matches the picked
  // date / shift the screen counts as loading, so the old date's rows are
  // never shown (or edited) under the new date's heading.
  const [loadedFor, setLoadedFor] = useState('')
  const loadSeq = useRef(0)
  const loading = fetching || loadedFor !== `${date}|${shiftId}`
  const [loadError, setLoadError] = useState(null)
  const [status, setStatus] = useState({}) // row key -> { errors, warnings, saveError }
  const [banner, setBanner] = useState(null) // { tone, message }
  const [confirm, setConfirm] = useState(null) // checked rows waiting for warning confirmation
  const [saving, setSaving] = useState(false)

  // Masters once; logs per date.
  useEffect(() => {
    Promise.all([
      machinesApi.list(), productsApi.list(), employeesApi.list(), reasonsApi.list(), cycleTimesApi.list(), shiftsApi.list(),
      listAllRouteSteps(), listProductionForStock(), listManualForStock(), listDispatches(), listReceipts(),
    ])
      .then(([machines, products, employees, reasons, cycleTimes, shifts, routeSteps, stockProd, stockManual, dispatches, receipts]) => {
        setMasters({ machines, products, employees, reasons, cycleTimes, shifts, routes: routesByProduct(routeSteps), stockManual, dispatches, receipts })
        setStockProd(stockProd)
        setShiftId(defaultShift(shifts)?.id ?? '')
        if (!defaultShift(shifts)) setLoading(false)
      })
      .catch((e) => {
        setLoadError(dbErrorMessage(e, 'Could not load masters.'))
        setLoading(false)
      })
  }, [])

  // Rows saved before shifts existed (no shift) show under the default shift.
  const loadDate = useCallback(async (d, sId, m) => {
    const seq = ++loadSeq.current
    setLoading(true)
    setLoadError(null)
    setStatus({})
    setBanner(null)
    try {
      const shift = m.shifts.find((x) => x.id === sId)
      const logs = await listLogsForShift(d, sId, { includeUnassigned: sId === defaultShift(m.shifts)?.id })
      if (seq !== loadSeq.current) return // a newer date / shift was picked meanwhile
      setRows(buildGrid(m.machines, logs, shiftHoursFor(shift), (machine, productId) => suggestMachineStep(m.routes.get(productId) ?? [], machine.id)))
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
    if (masters && shiftId) loadDate(date, shiftId, masters)
  }, [date, shiftId, masters, loadDate])

  const lookups = useMemo(() => {
    if (!masters) return null
    const active = (list) => list.filter((r) => r.is_active !== false)
    return {
      shift: masters.shifts.find((x) => x.id === shiftId),
      routes: masters.routes,
      shiftOptions: activeShifts(masters.shifts),
      machinesById: new Map(masters.machines.map((m) => [m.id, m])),
      employeesById: new Map(masters.employees.map((e) => [e.id, e])),
      productsById: new Map(masters.products.map((p) => [p.id, p])),
      cycleTimes: cycleTimeLookup(masters.cycleTimes),
      productOptions: toOptions(masters.products, 'part_no'),
      operatorOptions: toOptions(masters.employees, 'code'),
      rejectionOptions: active(masters.reasons).filter((r) => r.reason_type === 'REJECTION').map((r) => ({ value: r.id, label: r.reason })),
      downtimeOptions: active(masters.reasons).filter((r) => r.reason_type === 'DOWNTIME').map((r) => ({ value: r.id, label: r.reason })),
    }
  }, [masters, shiftId])

  function changeDate(next) {
    if (!next || next === date) return
    if (dirty && !window.confirm('You have unsaved changes for this date. Discard them?')) return
    setDate(next)
  }

  function changeShift(next) {
    if (!next || next === shiftId) return
    if (dirty && !window.confirm('You have unsaved changes for this shift. Discard them?')) return
    setShiftId(next)
  }

  // Add-new from a row's reason picker: create (or reuse) the reason with this type, pick it.
  async function addReason(rowKey, field, type, name) {
    const reason = await findOrCreateReason(name, type, masters.reasons)
    setMasters((m) => ({ ...m, reasons: withReason(m.reasons, reason) }))
    edit(rowKey, field, reason.id)
  }

  function edit(key, field, value) {
    // A new product brings its default MACHINE step for this machine.
    const withStep = (r) => (field === 'product_id' ? { step_no: suggestMachineStep(lookups.routes.get(value) ?? [], r.machine_id) } : {})
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value, ...withStep(r) } : r)))
    setStatus((s) => (s[key] ? { ...s, [key]: undefined } : s))
    setDirty(true)
  }

  function addProduct(row) {
    const machine = lookups.machinesById.get(row.machine_id)
    const fresh = emptyRow(machine, '', shiftHoursFor(lookups.shift), '')
    setRows((rs) => {
      const i = rs.findLastIndex((r) => r.machine_id === row.machine_id)
      return [...rs.slice(0, i + 1), fresh, ...rs.slice(i + 1)]
    })
    setDirty(true)
  }

  function removeNewRow(key) {
    setRows((rs) => rs.filter((r) => r.key !== key))
  }

  // Stock for "available at step" warnings, without this grid's saved rows.
  function stockOptions() {
    const inGrid = new Set(rows.filter((r) => r.id).map((r) => r.id))
    return {
      routes: masters.routes,
      stockCtx: stockContext({
        routes: masters.routes,
        prodLogs: stockProd.filter((l) => !inGrid.has(l.id)),
        manualLogs: masters.stockManual,
        dispatches: masters.dispatches,
        receipts: masters.receipts,
      }),
    }
  }

  function handleSaveAll() {
    setBanner(null)
    const checked = checkGrid(rows, lookups.machinesById, lookups.cycleTimes, lookups.employeesById, stockOptions())
    const nextStatus = Object.fromEntries(checked.map((c) => [c.row.key, { errors: c.errors, warnings: c.warnings }]))
    setStatus(nextStatus)
    if (checked.length === 0) {
      setBanner({ tone: 'error', message: 'Nothing to save: every row is empty.' })
      return
    }
    const bad = checked.filter((c) => c.errors.length)
    if (bad.length) {
      setBanner({ tone: 'error', message: `${bad.length} row(s) have errors -- fix the rows marked in red, then Save all again.` })
      return
    }
    if (checked.some((c) => c.warnings.length)) setConfirm(checked.filter((c) => c.warnings.length))
    else return saveRows(checked)
  }

  async function saveRows(checked) {
    setSaving(true)
    const userId = await getCurrentUserId().catch(() => null)
    const failures = {}
    const savedByKey = {}
    // One request per row so each failure can be shown on its own row.
    for (const { row } of checked) {
      try {
        const payload = toPayload(row, date, shiftId)
        savedByKey[row.key] = row.id ? await updateLog(row.id, payload) : await insertLog(payload, userId)
      } catch (e) {
        failures[row.key] = dbErrorMessage(e)
      }
    }
    setRows((rs) => rs.map((r) => (savedByKey[r.key] ? { ...rowFromLog(savedByKey[r.key]), key: r.key } : r)))
    setStatus((s) => {
      const next = { ...s }
      for (const key of Object.keys(savedByKey)) next[key] = undefined
      for (const [key, message] of Object.entries(failures)) next[key] = { ...(s[key] ?? {}), saveError: message }
      return next
    })
    const failed = Object.keys(failures).length
    const ok = Object.keys(savedByKey).length
    setBanner(failed ? { tone: 'error', message: `${ok} row(s) saved, ${failed} failed -- see the rows marked in red.` } : { tone: 'success', message: `${ok} row(s) saved for ${date} (${lookups.shift?.name ?? ''} shift).` })
    setDirty(failed > 0)
    setSaving(false)
    // Refresh stock so later dates / shifts see what was just saved.
    listProductionForStock()
      .then(setStockProd)
      .catch(() => {})
  }

  const summary = useMemo(() => daySummary(rows), [rows])
  const missing = useMemo(() => (masters ? missingMachines(masters.machines, rows) : []), [masters, rows])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Production Data Entry" subtitle={canWrite ? 'Daily machine-wise entry' : 'Read-only access'} />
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
                <strong>{machineLabel(lookups, row)}</strong>
                {warnings.map((w) => (
                  <span key={w} className="block">• {w}</span>
                ))}
              </span>
            ))}
          </span>
        }
        onConfirm={() => saveRows(checkGrid(rows, lookups.machinesById, lookups.cycleTimes, lookups.employeesById, stockOptions()))}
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
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">No active machines. Add machines in Masters → Machines.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[1230px] table-fixed text-xs">
              <colgroup>
                <col className="w-[128px]" /><col className="w-[180px]" /><col className="w-[110px]" /><col className="w-[150px]" /><col className="w-[52px]" /><col className="w-[52px]" />
                <col className="w-[64px]" /><col className="w-[58px]" /><col className="w-[130px]" /><col className="w-[60px]" /><col className="w-[130px]" /><col className="min-w-[110px]" />
              </colgroup>
              <thead className="bg-brandsky text-left text-brandnavy">
                <tr>
                  {COLUMNS.map((h, i) => (
                    <th key={h} className={`px-1.5 py-2 font-semibold leading-tight ${i === 0 ? `${STICKY} z-20 bg-brandsky` : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const machine = lookups.machinesById.get(row.machine_id)
                  const firstOfMachine = i === 0 || rows[i - 1].machine_id !== row.machine_id
                  const st = status[row.key]
                  const problems = [...(st?.errors ?? []), ...(st?.saveError ? [st.saveError] : [])]
                  const ro = !canWrite
                  return (
                    <RowGroup key={row.key} problems={problems} warnings={st?.warnings ?? []}>
                      <tr className={`${firstOfMachine ? 'border-t border-slate-200' : ''} ${problems.length ? 'bg-red-50' : isRowEmpty(row) ? '' : 'bg-white'}`}>
                        <td className={`${STICKY} px-1.5 py-1 font-medium text-slate-800 ${problems.length ? 'bg-red-50' : 'bg-white'}`}>
                          <div className="flex items-center justify-between gap-1">
                            <span className="min-w-0 truncate">
                              {firstOfMachine ? machine?.code ?? '?' : <span className="pl-2 font-normal text-slate-400">↳ changeover</span>}
                              {machine?.is_active === false && firstOfMachine && <span className="block text-[10px] font-normal text-slate-500">(inactive)</span>}
                            </span>
                            {canWrite && firstOfMachine && (
                              <button type="button" onClick={() => addProduct(row)} aria-label="Add product" className="inline-flex shrink-0 items-center rounded border border-slate-300 p-0.5 text-slate-700 hover:bg-slate-50" title="Add a second product for this machine (changeover)">
                                <Plus size={12} />
                              </button>
                            )}
                            {canWrite && !firstOfMachine && !row.id && (
                              <button type="button" onClick={() => removeNewRow(row.key)} className="shrink-0 rounded px-1 text-[11px] font-normal text-red-700 hover:bg-red-50">Remove</button>
                            )}
                          </div>
                        </td>
                        <td className="px-1.5 py-1">
                          <SearchableSelect aria-label="Product" options={lookups.productOptions} value={row.product_id} disabled={ro} onChange={(e) => edit(row.key, 'product_id', e.target.value)} />
                        </td>
                        <td className="px-1.5 py-1">
                          <StepSelect route={lookups.routes.get(row.product_id)} value={row.step_no} disabled={ro} onChange={(v) => edit(row.key, 'step_no', v)} />
                        </td>
                        <td className="px-1.5 py-1">
                          <SearchableSelect aria-label="Operator" options={lookups.operatorOptions} value={row.operator_id} disabled={ro} onChange={(e) => edit(row.key, 'operator_id', e.target.value)} />
                        </td>
                        <td className="px-1.5 py-1"><input aria-label="Shift hours" type="number" step="0.5" min="0" max="24" className={NUM} value={row.shift_hours} disabled={ro} onChange={(e) => edit(row.key, 'shift_hours', e.target.value)} /></td>
                        <td className="px-1.5 py-1"><input aria-label="Lunch min" type="number" min="0" className={NUM} value={row.lunch_min} disabled={ro} onChange={(e) => edit(row.key, 'lunch_min', e.target.value)} /></td>
                        <td className="px-1.5 py-1"><input aria-label="Produced" type="number" min="0" className={NUM} value={row.produced_qty} disabled={ro} onChange={(e) => edit(row.key, 'produced_qty', e.target.value)} /></td>
                        <td className="px-1.5 py-1"><input aria-label="Rejected" type="number" min="0" className={NUM} value={row.rejected_qty} disabled={ro} onChange={(e) => edit(row.key, 'rejected_qty', e.target.value)} /></td>
                        <td className="px-1.5 py-1">
                          <SelectAddNew aria-label="Rejection reason" options={lookups.rejectionOptions} value={row.rejection_reason_id} disabled={ro} onChange={(e) => edit(row.key, 'rejection_reason_id', e.target.value)} onAdd={canAddReason ? (name) => addReason(row.key, 'rejection_reason_id', 'REJECTION', name) : undefined} />
                        </td>
                        <td className="px-1.5 py-1"><input aria-label="Downtime min" type="number" min="0" className={NUM} value={row.downtime_min} disabled={ro} onChange={(e) => edit(row.key, 'downtime_min', e.target.value)} /></td>
                        <td className="px-1.5 py-1">
                          <SelectAddNew aria-label="Downtime reason" options={lookups.downtimeOptions} value={row.downtime_reason_id} disabled={ro} onChange={(e) => edit(row.key, 'downtime_reason_id', e.target.value)} onAdd={canAddReason ? (name) => addReason(row.key, 'downtime_reason_id', 'DOWNTIME', name) : undefined} />
                        </td>
                        <td className="px-1.5 py-1"><input aria-label="Remarks" className={CELL} value={row.remarks} disabled={ro} onChange={(e) => edit(row.key, 'remarks', e.target.value)} /></td>
                      </tr>
                    </RowGroup>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {lookups && shiftId && !loading && (
          <div className="grid gap-3 lg:grid-cols-[2fr_3fr]">
            <section aria-label="Day summary" className="rounded-lg border border-slate-200 bg-white p-3">
              <h2 className="mb-2 text-sm font-semibold text-brandnavy">Day summary — {date}, {lookups.shift?.name} shift</h2>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Stat label="Produced" value={fmt(summary.produced)} />
                <Stat label="Rejected" value={fmt(summary.rejected)} />
                <Stat label="Internal PPM" value={fmt(summary.ppm)} />
                <Stat label="Downtime (min)" value={fmt(summary.downtime)} />
              </dl>
            </section>
            <section aria-label="Missing entries" className="rounded-lg border border-slate-200 bg-white p-3">
              <h2 className="mb-2 text-sm font-semibold text-brandnavy">Missing entries</h2>
              {missing.length === 0 ? (
                <p className="text-sm text-green-700">Every active machine has an entry for this shift.</p>
              ) : (
                <p className="text-sm text-amber-800">
                  <AlertTriangle size={14} className="mr-1 inline" />
                  {missing.length} machine(s) with no entry: {missing.map((m) => m.code).join(', ')}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

/** The product's MACHINE route steps; '—' when it has none. */
function StepSelect({ route = [], value, disabled, onChange }) {
  const steps = stepsOfType(route, 'MACHINE')
  const known = steps.some((s) => String(s.step_no) === String(value))
  return (
    <select aria-label="Step" className={CELL} value={value ?? ''} disabled={disabled || (steps.length === 0 && !value)} onChange={(e) => onChange(e.target.value)}>
      <option value="">{steps.length ? 'Select...' : '—'}</option>
      {value && !known && <option value={value}>{value} (not a machine step)</option>}
      {steps.map((s) => (
        <option key={s.step_no} value={String(s.step_no)}>{s.step_no} – {s.operation}</option>
      ))}
    </select>
  )
}

function machineLabel(lookups, row) {
  const m = lookups?.machinesById.get(row.machine_id)
  const p = lookups?.productsById.get(row.product_id)
  return [m?.code, p?.part_no].filter(Boolean).join(' / ')
}

// A grid row plus, under it, its errors (red) and warnings (amber).
function RowGroup({ children, problems, warnings }) {
  return (
    <>
      {children}
      {(problems.length > 0 || warnings.length > 0) && (
        <tr>
          <td colSpan={COLUMNS.length} className="px-2 pb-1.5 text-[11px]">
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

function Stat({ label, value }) {
  return (
    <div className="rounded bg-slate-50 px-2 py-1.5">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="text-base font-semibold text-slate-800">{value}</dd>
    </div>
  )
}
