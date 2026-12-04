import { masterApi } from './masterTable'

// "reasons master": id, reason_type ('REJECTION' | 'DOWNTIME'), reason, is_active
export const REASON_TYPES = ['REJECTION', 'DOWNTIME']

export const reasonsApi = masterApi('reasons master', { order: 'reason' })

/**
 * Add-new from a reason picker (admin only: RLS on "reasons master" is admin
 * write). Reuses a row with the same type and name (case-insensitive),
 * reactivating it if it was deactivated; otherwise creates one.
 */
export async function findOrCreateReason(name, type, rows = []) {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ')
  if (!clean) throw new Error('Enter a reason.')
  if (!REASON_TYPES.includes(type)) throw new Error(`Unknown reason type ${type}.`)
  const hit = rows.find((r) => r.reason_type === type && String(r.reason ?? '').trim().toLowerCase() === clean.toLowerCase())
  if (hit) return hit.is_active === false ? reasonsApi.update(hit.id, { is_active: true }) : hit
  return reasonsApi.create({ reason_type: type, reason: clean, is_active: true })
}

/** `rows` with `reason` added or replaced, in name order. */
export const withReason = (rows, reason) => [...rows.filter((r) => r.id !== reason.id), reason].sort((a, b) => String(a.reason).localeCompare(String(b.reason)))
