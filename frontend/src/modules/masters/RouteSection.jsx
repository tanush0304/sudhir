import { useEffect, useState } from 'react'
import { Route, Plus, Trash2, Save, ArrowUp, ArrowDown } from 'lucide-react'
import FormSection from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import Banner from '../../components/Banner'
import { listRouteSteps, createRouteStep, updateRouteStep, deleteRouteStep } from '../../data/queries/products'
import { dbErrorMessage } from '../../utils/dbErrors'
import { STEP_TYPES, STEP_TYPE_LABELS } from '../route/stageStock'
import { nextStepNo, routeStepError, routeStepPayload, operationOptions, swapPlan } from '../route/routeRules'

const INPUT = 'w-full rounded border px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30 disabled:bg-slate-50'
const TYPE_OPTIONS = STEP_TYPES.map((t) => ({ value: t, label: STEP_TYPE_LABELS[t] }))
const sortRows = (rows) => [...rows].sort((a, b) => (Number(a.step_no) || 0) - (Number(b.step_no) || 0))

/**
 * Product route ("product route steps", sql/009) under the Product form:
 * ordered steps, each MACHINE / MANUAL / JOBWORK with its operation and a
 * default machine (MACHINE) or vendor (JOBWORK). Each row saves on its own;
 * arrows swap a step with its neighbour. No rows = simple in-house product.
 */
export default function RouteSection({ productId, canWrite, machineOptions, vendorOptions, operations = [], processes = [], number }) {
  const [steps, setSteps] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!productId) {
      setSteps([])
      return undefined
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    listRouteSteps(productId)
      .then((rows) => !cancelled && setSteps(rows.map((r) => ({ ...r, dirty: false }))))
      .catch((e) => !cancelled && setError(dbErrorMessage(e)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [productId])

  function edit(index, key, value) {
    setSteps((rows) => rows.map((r, i) => (i === index ? { ...r, [key]: value, ...(key === 'step_type' ? { operation: '' } : {}), dirty: true } : r)))
  }

  function addRow() {
    setSteps((rows) => [...rows, { id: null, step_no: String(nextStepNo(rows)), step_type: '', operation: '', default_machine_id: '', default_vendor_id: '', dirty: true }])
  }

  async function saveRow(index) {
    const row = steps[index]
    const message = routeStepError(row, steps.filter((_, i) => i !== index))
    if (message) {
      setError(message)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const saved = row.id ? await updateRouteStep(row.id, routeStepPayload(row)) : await createRouteStep({ ...routeStepPayload(row), product_id: productId })
      setSteps((rows) => sortRows(rows.map((r, i) => (i === index ? { ...saved, dirty: false } : r))))
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function removeRow(index) {
    const row = steps[index]
    if (row.id && !window.confirm(`Remove step ${row.step_no} (${row.operation}) from the route? Entries already saved against it keep their step number.`)) return
    setBusy(true)
    setError(null)
    try {
      if (row.id) await deleteRouteStep(row.id)
      setSteps((rows) => rows.filter((_, i) => i !== index))
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function move(index, dir) {
    const plan = swapPlan(steps, index, dir)
    if (!plan) return
    if (!window.confirm('Swap these two steps? Production entries, manual entries and DCs refer to step numbers -- only reorder before entries exist for these steps.')) return
    setBusy(true)
    setError(null)
    try {
      for (const u of plan) await updateRouteStep(u.id, { step_no: u.step_no })
      setSteps(sortRows((await listRouteSteps(productId)).map((r) => ({ ...r, dirty: false }))))
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const anyDirty = steps.some((s) => s.dirty)
  return (
    <FormSection icon={Route} title={`${number ? `${number}. ` : ''}Route`} subtitle="Steps in order: machine / manual / job work. No steps = simple in-house product" columns={1}>
      <div className="basis-full space-y-2">
        <Banner tone="error" message={error} onClose={() => setError(null)} />
        {!productId ? (
          <p className="text-xs text-slate-500">Save the product first, then add its route.</p>
        ) : loading ? (
          <p className="text-xs text-slate-500">Loading...</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-600">
                <th className="w-16 py-1 pr-2">Step</th>
                <th className="w-28 py-1 pr-2">Type</th>
                <th className="py-1 pr-2">Operation</th>
                <th className="py-1 pr-2">Default Machine / Vendor</th>
                {canWrite && <th className="w-36 py-1" />}
              </tr>
            </thead>
            <tbody>
              {steps.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-2 text-slate-500">No route (simple in-house product).</td>
                </tr>
              )}
              {steps.map((row, i) => (
                <tr key={row.id ?? `new-${i}`} className="border-t border-slate-100">
                  <td className="py-1 pr-2">
                    <input aria-label="Step No" type="number" min="1" className={INPUT} value={row.step_no ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'step_no', e.target.value)} />
                  </td>
                  <td className="py-1 pr-2">
                    <select aria-label="Step type" className={INPUT} value={row.step_type ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'step_type', e.target.value)}>
                      <option value="">Select...</option>
                      {TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1 pr-2">
                    <SearchableSelect aria-label="Operation" options={operationOptions(row.step_type, { operations, processes }, row.operation)} value={row.operation ?? ''} disabled={!canWrite || !row.step_type} onChange={(e) => edit(i, 'operation', e.target.value)} placeholder={row.step_type ? 'Select...' : 'Pick type first'} />
                  </td>
                  <td className="py-1 pr-2">
                    {row.step_type === 'MACHINE' ? (
                      <SearchableSelect aria-label="Default Machine" options={machineOptions} value={row.default_machine_id ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'default_machine_id', e.target.value)} />
                    ) : row.step_type === 'JOBWORK' ? (
                      <SearchableSelect aria-label="Default Vendor" options={vendorOptions} value={row.default_vendor_id ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'default_vendor_id', e.target.value)} />
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  {canWrite && (
                    <td className="py-1">
                      <div className="flex gap-0.5">
                        <button type="button" title="Move up" aria-label="Move step up" disabled={busy || anyDirty || i === 0} onClick={() => move(i, -1)} className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={14} /></button>
                        <button type="button" title="Move down" aria-label="Move step down" disabled={busy || anyDirty || i === steps.length - 1} onClick={() => move(i, 1)} className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={14} /></button>
                        <button type="button" title="Save step" aria-label="Save step" disabled={busy || !row.dirty} onClick={() => saveRow(i)} className="rounded p-1.5 text-brandblue hover:bg-slate-100 disabled:opacity-40"><Save size={15} /></button>
                        <button type="button" title="Remove step" aria-label="Remove step" disabled={busy} onClick={() => removeRow(i)} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 size={15} /></button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {productId && canWrite && !loading && (
          <button type="button" onClick={addRow} disabled={busy} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50">
            <Plus size={14} /> Add step
          </button>
        )}
      </div>
    </FormSection>
  )
}
