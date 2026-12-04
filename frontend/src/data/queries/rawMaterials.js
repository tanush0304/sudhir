import { supabase } from '../../lib/supabaseClient'
import { masterApi } from './masterTable'
import { listRmStock } from './views'

// "raw materials master" (sql/015_raw_materials.sql): id, rm_code, name,
// grade, dia_mm, inner_dia_mm, category, rm_type, colour_code, length_m,
// width, thickness, uom, rm_source, opening_stock, min_stock, is_active.
const base = masterApi('raw materials master', { order: 'rm_code' })

/** Stock columns from v_rm_stock, merged into each list row (display only:
 * MasterFormScreen saves only the form's own fields). */
export function withStock(rows, stockRows) {
  const byId = new Map(stockRows.map((s) => [s.raw_material_id, s]))
  return rows.map((r) => {
    const s = byId.get(r.id)
    return {
      ...r,
      received: s ? Number(s.received) : 0,
      issued: s ? Number(s.issued) : 0,
      balance: s ? Number(s.balance) : Number(r.opening_stock ?? 0),
      below_min: Boolean(s?.below_min),
      has_movements: Boolean(s && (Number(s.received) > 0 || Number(s.issued) > 0)),
    }
  })
}

export const rawMaterialsApi = {
  ...base,
  async list() {
    const [rows, stock] = await Promise.all([base.list(), listRmStock()])
    return withStock(rows, stock)
  },
}

/** Plain RM rows (no stock), for dropdowns. */
export const listRawMaterials = () => base.list()

// "raw material suppliers": price + lead time per supplier. Saved as a whole
// (delete, then insert the rows on the form), like the 014 link tables.
const LINKS = 'raw material suppliers'

export async function listRmSupplierLinks(rawMaterialId) {
  const { data, error } = await supabase.from(LINKS).select('id, supplier_id, price, lead_time_days').eq('raw_material_id', rawMaterialId).order('created_at')
  if (error) throw error
  return data
}

export async function setRmSupplierLinks(rawMaterialId, rows) {
  const { error: delErr } = await supabase.from(LINKS).delete().eq('raw_material_id', rawMaterialId)
  if (delErr) throw delErr
  if (!rows.length) return
  const { error } = await supabase.from(LINKS).insert(rows.map((r) => ({ raw_material_id: rawMaterialId, ...r })))
  if (error) throw error
}
