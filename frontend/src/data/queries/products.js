import { supabase } from '../../lib/supabaseClient'
import { masterApi } from './masterTable'

// "products master": id, part_no, name, customer_id, raw_material,
// lot_size, is_active (cycle time lives in "cycle time master", sql/006). The customer is embedded for the list.
export const productsApi = masterApi('products master', {
  select: '*, customer:"customers master"(code, name)',
  order: 'part_no',
  decorate: (row) => ({ ...row, customer_label: row.customer ? `${row.customer.code} – ${row.customer.name}` : '' }),
})

const ROUTE = 'product route steps'
const ROUTE_COLS = 'id, product_id, step_no, step_type, operation, default_machine_id, default_vendor_id, is_active'

/** Route of one product (sql/009), in step order. No rows = simple in-house product. */
export async function listRouteSteps(productId) {
  const { data, error } = await supabase.from(ROUTE).select(ROUTE_COLS).eq('product_id', productId).order('step_no')
  if (error) throw error
  return data
}

export async function createRouteStep(payload) {
  const { data, error } = await supabase.from(ROUTE).insert(payload).select(ROUTE_COLS).single()
  if (error) throw error
  return data
}

export async function updateRouteStep(id, payload) {
  const { data, error } = await supabase.from(ROUTE).update(payload).eq('id', id).select(ROUTE_COLS).single()
  if (error) throw error
  return data
}

/** Real delete (admin only under RLS). Logs / DCs keep their step_no. */
export async function deleteRouteStep(id) {
  const { error } = await supabase.from(ROUTE).delete().eq('id', id)
  if (error) throw error
}
