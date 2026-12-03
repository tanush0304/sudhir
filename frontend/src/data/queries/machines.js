import { masterApi } from './masterTable'

// "machines master": id, code, name, machine_type, default_product_id, is_active
export const machinesApi = masterApi('machines master', {
  select: '*, default_product:"products master"(part_no, name)',
  order: 'code',
  decorate: (row) => ({ ...row, default_product_label: row.default_product ? `${row.default_product.part_no} – ${row.default_product.name}` : '' }),
})
