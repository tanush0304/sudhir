import { supabase } from '../../lib/supabaseClient'
import { masterApi } from './masterTable'
import { fetchAll } from './jobWork'

// "products master": id, part_no, name, customer_id, raw_material_id (sql/015;
// the old free-text raw_material is kept but not shown), lot_size, is_active
// (cycle time lives in "cycle time master", sql/006). Customer and raw
// material are embedded for the list.
export const productsApi = masterApi('products master', {
  select: '*, customer:"customers master"(code, name), rm:"raw materials master"(rm_code, name)',
  order: 'part_no',
  decorate: (row) => ({
    ...row,
    customer_label: row.customer ? `${row.customer.code} – ${row.customer.name}` : '',
    raw_material_label: row.rm ? `${row.rm.rm_code} – ${row.rm.name}` : '',
  }),
})

const ROUTE = 'product route steps'
const ROUTE_COLS = 'id, product_id, step_no, step_type, operation, default_machine_id, default_vendor_id, lead_time_days, is_active'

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

/** Renumber a product's route in one transaction (sql/010): orderIds = all
 * its step ids in the new order. Refused when a used step would move. */
export async function reorderRouteSteps(productId, orderIds) {
  const { error } = await supabase.rpc('reorder_route_steps', { p_product_id: productId, p_order: orderIds })
  if (error) throw error
}

/** Step numbers of a product already used by production logs, manual
 * operation logs or outward DCs (they can't be renumbered / removed). */
export async function listUsedStepNos(productId) {
  const used = new Set()
  for (const table of ['production logs', 'manual operation logs', 'job order dispatch']) {
    const rows = await fetchAll(() => supabase.from(table).select('step_no').eq('product_id', productId).not('step_no', 'is', null).order('step_no'))
    for (const r of rows) used.add(Number(r.step_no))
  }
  return used
}

/** Everything the route card needs for one product (sql/017): product with
 * customer + raw material, its route, machines and its cycle times. */
export async function getRouteCardData(productId) {
  const [product, steps, machines, cycleTimes] = await Promise.all([
    supabase.from('products master').select('id, part_no, name, raw_material, customer:"customers master"(code, name), rm:"raw materials master"(rm_code, name)').eq('id', productId).single(),
    supabase.from(ROUTE).select(ROUTE_COLS).eq('product_id', productId).order('step_no'),
    supabase.from('machines master').select('id, code, name'),
    supabase.from('cycle time master').select('product_id, machine_id, cycle_time_min, is_active').eq('product_id', productId),
  ])
  for (const r of [product, steps, machines, cycleTimes]) if (r.error) throw r.error
  return { product: product.data, steps: steps.data ?? [], machines: machines.data ?? [], cycleTimes: cycleTimes.data ?? [] }
}
