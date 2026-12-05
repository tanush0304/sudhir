import { supabase } from '../../lib/supabaseClient'

// Link tables from sql/014_masters_parity.sql:
//   "vendor job work types"  vendor_id  -> "job work master"(id)  as job_work_id
//   "machine operations"     machine_id -> "operations master"(id) as operation_id
// Saved as a whole: the owner's links are deleted, then the picked ones
// inserted (admin-only screens; RLS write = admin).

async function listLinkIds(table, ownerCol, ownerId, targetCol) {
  const { data, error } = await supabase.from(table).select(targetCol).eq(ownerCol, ownerId)
  if (error) throw error
  return data.map((r) => r[targetCol])
}

async function replaceLinks(table, ownerCol, ownerId, targetCol, targetIds) {
  const { error: delErr } = await supabase.from(table).delete().eq(ownerCol, ownerId)
  if (delErr) throw delErr
  const ids = [...new Set(targetIds)]
  if (!ids.length) return
  const { error } = await supabase.from(table).insert(ids.map((id) => ({ [ownerCol]: ownerId, [targetCol]: id })))
  if (error) throw error
}

export const listVendorJobWorkIds = (vendorId) => listLinkIds('vendor job work types', 'vendor_id', vendorId, 'job_work_id')
export const setVendorJobWorkIds = (vendorId, ids) => replaceLinks('vendor job work types', 'vendor_id', vendorId, 'job_work_id', ids)
export const listMachineOperationIds = (machineId) => listLinkIds('machine operations', 'machine_id', machineId, 'operation_id')
export const setMachineOperationIds = (machineId, ids) => replaceLinks('machine operations', 'machine_id', machineId, 'operation_id', ids)

/** Every vendor's job work type names: Map<vendorId, string[]> (report scope fallback). */
export async function listAllVendorJobWorkNames() {
  const { data, error } = await supabase.from('vendor job work types').select('vendor_id, job:"job work master"(process)')
  if (error) throw error
  const out = new Map()
  for (const r of data ?? []) {
    if (!r.job?.process) continue
    out.set(r.vendor_id, [...(out.get(r.vendor_id) ?? []), r.job.process].sort())
  }
  return out
}
