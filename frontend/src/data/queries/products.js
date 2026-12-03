import { supabase } from '../../lib/supabaseClient'
import { masterApi } from './masterTable'

// "products master": id, part_no, name, customer_id, raw_material,
// lot_size, is_active (cycle time lives in "cycle time master", sql/006). The customer is embedded for the list.
export const productsApi = masterApi('products master', {
  select: '*, customer:"customers master"(code, name)',
  order: 'part_no',
  decorate: (row) => ({ ...row, customer_label: row.customer ? `${row.customer.code} – ${row.customer.name}` : '' }),
})

const STEPS = 'product job work steps'

/** Job-work steps of one product, in step order. No rows = fully in-house. */
export async function listJobWorkSteps(productId) {
  const { data, error } = await supabase
    .from(STEPS)
    .select('id, product_id, step_no, process, default_vendor_id')
    .eq('product_id', productId)
    .order('step_no')
  if (error) throw error
  return data
}

export async function createJobWorkStep(payload) {
  const { data, error } = await supabase.from(STEPS).insert(payload).select().single()
  if (error) throw error
  return data
}

export async function updateJobWorkStep(id, payload) {
  const { error } = await supabase.from(STEPS).update(payload).eq('id', id)
  if (error) throw error
}

/** Steps have no is_active column, so removing one is a real delete (admin only under RLS). */
export async function deleteJobWorkStep(id) {
  const { error } = await supabase.from(STEPS).delete().eq('id', id)
  if (error) throw error
}
