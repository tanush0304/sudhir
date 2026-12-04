import { useEffect, useState } from 'react'
import { MapPin, Plus } from 'lucide-react'
import FormSection from '../../components/FormSection'
import Banner from '../../components/Banner'
import { listDeliveryAddresses, createDeliveryAddress, updateDeliveryAddress } from '../../data/queries/deliveryAddresses'
import { dbErrorMessage } from '../../utils/dbErrors'
import { EMPTY_DELIVERY_ADDRESS, deliveryAddressProblem, deliveryAddressPayload, sortAddresses } from './deliveryAddressRules'

const INPUT = 'w-full rounded border px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-brandblue/30 disabled:bg-slate-50'
const FIELDS = [
  { key: 'label', label: 'Label', required: true },
  { key: 'address', label: 'Address', wide: true },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'pincode', label: 'Pincode' },
  { key: 'country', label: 'Country' },
  { key: 'gstin', label: 'GSTIN' },
]

/**
 * Customer Master card "Delivery Addresses" ("customer delivery addresses",
 * sql/014): many per customer, one default, Deactivate instead of Delete.
 * Has its own Save (the master's toolbar Save doesn't touch it). Shown for
 * a saved customer only.
 */
export default function DeliveryAddressesSection({ customerId, mode, canWrite, number }) {
  const [rows, setRows] = useState([])
  const [editing, setEditing] = useState(null) // null | { id?, ...fields }
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const saved = mode !== 'new' && Boolean(customerId)

  useEffect(() => {
    setEditing(null)
    setError(null)
    if (!saved) {
      setRows([])
      return undefined
    }
    let live = true
    listDeliveryAddresses(customerId)
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(dbErrorMessage(e, 'Could not load delivery addresses.')))
    return () => {
      live = false
    }
  }, [customerId, saved])

  function startAdd() {
    setError(null)
    setEditing({ ...EMPTY_DELIVERY_ADDRESS, is_default: !rows.some((r) => r.is_default && r.is_active) })
  }
  function startEdit(row) {
    setError(null)
    const f = { id: row.id }
    for (const k of Object.keys(EMPTY_DELIVERY_ADDRESS)) f[k] = row[k] ?? EMPTY_DELIVERY_ADDRESS[k]
    setEditing(f)
  }
  const set = (k, v) => setEditing((e) => ({ ...e, [k]: v }))

  async function save() {
    const problem = deliveryAddressProblem(editing, rows)
    if (problem) {
      setError(problem.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const payload = deliveryAddressPayload(editing, customerId)
      if (editing.id) await updateDeliveryAddress(editing.id, payload)
      else await createDeliveryAddress(payload)
      setRows(await listDeliveryAddresses(customerId))
      setEditing(null)
    } catch (e) {
      setError(dbErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormSection icon={MapPin} title={`${number ? `${number}. ` : ''}Delivery Addresses`} subtitle="Ship-to addresses for this customer; one default" columns={1}>
      <div className="basis-full space-y-2 text-xs" aria-label="Delivery addresses">
        {!saved ? (
          <p className="text-slate-500">Save the customer first, then add its delivery addresses.</p>
        ) : (
          <>
            <Banner tone="error" message={error} onClose={() => setError(null)} />
            {rows.length === 0 ? (
              <p className="text-slate-500">No delivery addresses yet.</p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-slate-600">
                    <th className="py-1 pr-2">Label</th>
                    <th className="py-1 pr-2">Address</th>
                    <th className="py-1 pr-2">City</th>
                    <th className="py-1 pr-2">State</th>
                    <th className="py-1 pr-2">Pincode</th>
                    <th className="py-1 pr-2">GSTIN</th>
                    <th className="py-1 pr-2">Default</th>
                    <th className="py-1 pr-2">Status</th>
                    {canWrite && <th className="py-1" />}
                  </tr>
                </thead>
                <tbody>
                  {sortAddresses(rows).map((r) => (
                    <tr key={r.id} className={`border-t border-slate-100 ${r.is_active ? '' : 'text-slate-400'}`}>
                      <td className="py-1 pr-2 font-medium">{r.label}</td>
                      <td className="py-1 pr-2">{r.address}</td>
                      <td className="py-1 pr-2">{r.city}</td>
                      <td className="py-1 pr-2">{r.state}</td>
                      <td className="py-1 pr-2">{r.pincode}</td>
                      <td className="py-1 pr-2">{r.gstin}</td>
                      <td className="py-1 pr-2">{r.is_default ? 'Yes' : ''}</td>
                      <td className="py-1 pr-2">{r.is_active ? 'Active' : 'Inactive'}</td>
                      {canWrite && (
                        <td className="py-1">
                          <button type="button" onClick={() => startEdit(r)} className="rounded px-1.5 text-brandblue hover:bg-sky-50">Edit</button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {canWrite && editing && (
              <div className="rounded border border-slate-200 bg-slate-50 p-2" role="group" aria-label="Delivery address form">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {FIELDS.map((f) => (
                    <label key={f.key} className={`flex flex-col gap-0.5 ${f.wide ? 'sm:col-span-2' : ''}`}>
                      <span className="text-slate-600">{f.label}{f.required && <span className="text-red-600"> *</span>}</span>
                      <input aria-label={`Address ${f.label}`} className={INPUT} value={editing[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                    </label>
                  ))}
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" aria-label="Default address" checked={Boolean(editing.is_default)} onChange={(e) => set('is_default', e.target.checked)} /> Default
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" aria-label="Address active" checked={editing.is_active !== false} onChange={(e) => set('is_active', e.target.checked)} /> Active
                  </label>
                </div>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={busy} onClick={save} className="rounded bg-brandblue px-3 py-1 text-white disabled:opacity-50">Save address</button>
                  <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded border border-slate-300 px-3 py-1 text-slate-700">Cancel</button>
                </div>
              </div>
            )}

            {canWrite && !editing && (
              <button type="button" onClick={startAdd} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50">
                <Plus size={12} /> Add address
              </button>
            )}
          </>
        )}
      </div>
    </FormSection>
  )
}
