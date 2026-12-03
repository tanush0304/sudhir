import { supabase } from '../../lib/supabaseClient'

/**
 * list / create / update / deactivate for a master table keyed by uuid `id`.
 * Table names contain spaces and are used exactly as in sql/001_init.sql.
 * No hard delete: masters are deactivated (is_active = false) to keep history.
 * Supabase errors are thrown as-is so dbErrorMessage can read code/details.
 */
export function masterApi(table, { select = '*', order = 'name', decorate = (row) => row } = {}) {
  // `status` is display-only (list pill + search "inactive"); never saved.
  const withStatus = (row) => decorate({ ...row, status: row.is_active === false ? 'Inactive' : 'Active' })
  return {
    async list() {
      const { data, error } = await supabase.from(table).select(select).order(order)
      if (error) throw error
      return data.map(withStatus)
    },
    async create(payload) {
      const { data, error } = await supabase.from(table).insert(payload).select(select).single()
      if (error) throw error
      return withStatus(data)
    },
    async update(id, payload) {
      const { data, error } = await supabase.from(table).update(payload).eq('id', id).select(select).single()
      if (error) throw error
      return withStatus(data)
    },
    async deactivate(id, isActive = false) {
      const { error } = await supabase.from(table).update({ is_active: isActive }).eq('id', id)
      if (error) throw error
    },
  }
}
