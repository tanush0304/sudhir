import { masterApi } from './masterTable'

// "cycle time master" (sql/006_cycle_time_master.sql): id, product_id,
// machine_id, cycle_time_min (sql/017; was cycle_time_sec), is_active; unique (product_id, machine_id).
export const cycleTimesApi = masterApi('cycle time master', {
  select: '*, product:"products master"(part_no, name), machine:"machines master"(code, name)',
  order: 'created_at',
  decorate: (row) => ({
    ...row,
    part_no: row.product?.part_no ?? '',
    part_name: row.product?.name ?? '',
    machine_label: row.machine ? [row.machine.code, row.machine.name].filter(Boolean).join(' – ') : '',
  }),
})
