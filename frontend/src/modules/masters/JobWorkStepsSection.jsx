import { useEffect, useState } from 'react'
import { Truck, Plus, Trash2, Save } from 'lucide-react'
import FormSection from '../../components/FormSection'
import SearchableSelect from '../../components/SearchableSelect'
import Banner from '../../components/Banner'
import { listJobWorkSteps, createJobWorkStep, updateJobWorkStep, deleteJobWorkStep } from '../../data/queries/products'
import { dbErrorMessage } from '../../utils/dbErrors'
import { nextStepNo, jobWorkStepError } from './jobWorkSteps'

const INPUT = 'w-full rounded border px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30 disabled:bg-slate-50'

/**
 * Inline "product job work steps" table under the Product form. Each row saves
 * on its own. No rows = the product is fully in-house. Only shown once the
 * product exists (steps need its id).
 */
/** Process dropdown values: the active job-work master processes, plus the
 * row's current value if it is no longer in that list (old / deactivated). */
export function processOptions(processes, current) {
  const list = processes.map((p) => ({ value: p, label: p }))
  if (current && !processes.includes(current)) list.unshift({ value: current, label: `${current} (not in Job Work Master)` })
  return list
}

export default function JobWorkStepsSection({ productId, canWrite, vendorOptions, processes = [], number }) {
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
    listJobWorkSteps(productId)
      .then((rows) => !cancelled && setSteps(rows.map((r) => ({ ...r, dirty: false }))))
      .catch((e) => !cancelled && setError(dbErrorMessage(e)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [productId])

  function edit(index, key, value) {
    setSteps((rows) => rows.map((r, i) => (i === index ? { ...r, [key]: value, dirty: true } : r)))
  }

  function addRow() {
    setSteps((rows) => [...rows, { id: null, step_no: String(nextStepNo(rows)), process: '', default_vendor_id: '', dirty: true }])
  }

  async function saveRow(index) {
    const row = steps[index]
    const message = jobWorkStepError(row, steps.filter((_, i) => i !== index))
    if (message) {
      setError(message)
      return
    }
    const payload = {
      step_no: Number(row.step_no),
      process: row.process.trim(),
      default_vendor_id: row.default_vendor_id || null,
    }
    setBusy(true)
    setError(null)
    try {
      if (row.id) {
        await updateJobWorkStep(row.id, payload)
        setSteps((rows) => rows.map((r, i) => (i === index ? { ...r, ...payload, dirty: false } : r)))
      } else {
        const created = await createJobWorkStep({ ...payload, product_id: productId })
        setSteps((rows) => rows.map((r, i) => (i === index ? { ...created, dirty: false } : r)))
      }
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function removeRow(index) {
    const row = steps[index]
    setBusy(true)
    setError(null)
    try {
      if (row.id) await deleteJobWorkStep(row.id)
      setSteps((rows) => rows.filter((_, i) => i !== index))
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormSection icon={Truck} title={`${number ? `${number}. ` : ''}Job Work Steps`} subtitle="No steps = fully in-house" columns={1}>
      <div className="basis-full space-y-2">
        <Banner tone="error" message={error} onClose={() => setError(null)} />
        {!productId ? (
          <p className="text-xs text-slate-500">Save the product first, then add its job-work steps.</p>
        ) : loading ? (
          <p className="text-xs text-slate-500">Loading...</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-600">
                <th className="w-20 py-1 pr-2">Step No</th>
                <th className="py-1 pr-2">Process</th>
                <th className="py-1 pr-2">Default Vendor</th>
                {canWrite && <th className="w-24 py-1" />}
              </tr>
            </thead>
            <tbody>
              {steps.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-2 text-slate-500">Fully in-house (no job-work steps).</td>
                </tr>
              )}
              {steps.map((row, i) => (
                <tr key={row.id ?? `new-${i}`} className="border-t border-slate-100">
                  <td className="py-1 pr-2">
                    <input aria-label="Step No" type="number" min="1" className={INPUT} value={row.step_no ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'step_no', e.target.value)} />
                  </td>
                  <td className="py-1 pr-2">
                    <SearchableSelect aria-label="Process" options={processOptions(processes, row.process)} value={row.process ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'process', e.target.value)} placeholder={processes.length ? 'Select...' : 'Add processes in Job Work Master'} />
                  </td>
                  <td className="py-1 pr-2">
                    <SearchableSelect aria-label="Default Vendor" options={vendorOptions} value={row.default_vendor_id ?? ''} disabled={!canWrite} onChange={(e) => edit(i, 'default_vendor_id', e.target.value)} />
                  </td>
                  {canWrite && (
                    <td className="py-1">
                      <div className="flex gap-1">
                        <button type="button" title="Save step" aria-label="Save step" disabled={busy || !row.dirty} onClick={() => saveRow(i)} className="rounded p-1.5 text-brandblue hover:bg-slate-100 disabled:opacity-40">
                          <Save size={15} />
                        </button>
                        <button type="button" title="Remove step" aria-label="Remove step" disabled={busy} onClick={() => removeRow(i)} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40">
                          <Trash2 size={15} />
                        </button>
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
