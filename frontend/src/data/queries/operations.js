import { masterApi } from './masterTable'

// "operations master" (sql/007_shifts_manual_ops.sql): id, name, description, is_active
export const operationsApi = masterApi('operations master', { order: 'name' })

/**
 * Add-new from an operation picker (admin only: RLS on "operations master"
 * is admin write). Reuses a row with the same name (case-insensitive),
 * reactivating it if it was deactivated; otherwise creates one.
 */
export async function findOrCreateOperation(name, rows = []) {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ')
  if (!clean) throw new Error('Enter an operation name.')
  const hit = rows.find((r) => String(r.name ?? '').trim().toLowerCase() === clean.toLowerCase())
  if (hit) return hit.is_active === false ? operationsApi.update(hit.id, { is_active: true }) : hit
  return operationsApi.create({ name: clean, is_active: true })
}
