import { masterApi } from './masterTable'
import { monthLabel } from '../../modules/customerOrders/poSummaryRules'

// "customer schedules": id, customer_id, product_id, po_no, month (first day), scheduled_qty.
// unique (customer_id, product_id, month). No is_active column, so no
// deactivate -- rows are edited, not removed (delete is admin-only under RLS).
const base = masterApi('customer schedules', {
  select: '*, customer:"customers master"(code, name), product:"products master"(part_no, name)',
  order: 'month',
  decorate: (row) => ({
    ...row,
    customer_label: row.customer ? `${row.customer.code} – ${row.customer.name}` : '',
    product_label: row.product ? `${row.product.part_no} – ${row.product.name}` : '',
    month_label: monthLabel(row.month),
  }),
})

export const customerSchedulesApi = { list: base.list, create: base.create, update: base.update }
