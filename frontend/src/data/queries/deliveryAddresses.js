import { supabase } from '../../lib/supabaseClient'

// "customer delivery addresses" (sql/014_masters_parity.sql): many per
// customer, one default, deactivate instead of delete.
const TABLE = 'customer delivery addresses'
const COLS = 'id, customer_id, label, address, city, state, pincode, country, gstin, is_default, is_active'

export async function listDeliveryAddresses(customerId) {
  const { data, error } = await supabase.from(TABLE).select(COLS).eq('customer_id', customerId).order('label')
  if (error) throw error
  return data
}

/** Making one address the default clears the old default first (one default per customer). */
async function clearDefault(customerId, exceptId) {
  let q = supabase.from(TABLE).update({ is_default: false }).eq('customer_id', customerId).eq('is_default', true)
  if (exceptId) q = q.neq('id', exceptId)
  const { error } = await q
  if (error) throw error
}

export async function createDeliveryAddress(payload) {
  if (payload.is_default) await clearDefault(payload.customer_id, null)
  const { data, error } = await supabase.from(TABLE).insert(payload).select(COLS).single()
  if (error) throw error
  return data
}

export async function updateDeliveryAddress(id, payload) {
  if (payload.is_default) await clearDefault(payload.customer_id, id)
  const { data, error } = await supabase.from(TABLE).update(payload).eq('id', id).select(COLS).single()
  if (error) throw error
  return data
}
