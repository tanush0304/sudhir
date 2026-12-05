// Route card (client's Job Route Card Master sheet) + cycle time in minutes
// (sql/017). Pure logic, shared by the print (PDF) and CSV export.

/** Cycle time (min) as typed in Cycle Time Master: > 0, at most 2 decimals.
 * Values migrated from seconds may carry 4 decimals; they are only shown. */
export function cycleMinError(value) {
  const text = String(value ?? '').trim()
  if (text === '') return null
  if (!/^\d*\.?\d{0,2}$/.test(text)) return 'Cycle Time (min) can have at most 2 decimals (e.g. 1.5).'
  return null
}

/** "1.5", "0.8333", "2" -- no trailing zeros; '' when blank. */
export function formatCycleMin(value) {
  if (value === null || value === undefined || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  return String(Math.round(n * 10000) / 10000)
}

/** Map<process name, default lead time days> from "job work master" rows
 * (active, with a default set). */
export function leadTimeByProcess(rows = []) {
  return new Map(
    rows
      .filter((r) => r.is_active !== false && r.default_lead_time_days !== null && r.default_lead_time_days !== undefined && r.default_lead_time_days !== '')
      .map((r) => [r.process, Number(r.default_lead_time_days)]),
  )
}

const label = (codeName) => (codeName ? [codeName.code ?? codeName.rm_code, codeName.name].filter(Boolean).join(' – ') : '')

/**
 * Route card for one product.
 * product: { part_no, name, raw_material, customer: {code, name}, rm: {rm_code, name} }
 * steps: "product route steps" rows; machines: [{id, code, name}];
 * cycleTimes: "cycle time master" rows (product_id, machine_id, cycle_time_min, is_active).
 * Returns { header, rows } -- active steps in step order.
 */
export function buildRouteCard(product, steps = [], machines = [], cycleTimes = []) {
  const machineById = new Map(machines.map((m) => [m.id, m]))
  const ct = new Map(cycleTimes.filter((c) => c.is_active !== false && c.product_id === product.id).map((c) => [c.machine_id, c.cycle_time_min]))
  const header = {
    part_no: product.part_no ?? '',
    part_name: product.name ?? '',
    customer: label(product.customer),
    raw_material: label(product.rm) || (product.raw_material ?? ''),
  }
  const rows = steps
    .filter((s) => s.is_active !== false)
    .sort((a, b) => Number(a.step_no) - Number(b.step_no))
    .map((s) => {
      const machine = s.step_type === 'MACHINE' ? machineById.get(s.default_machine_id) : null
      return {
        step_no: s.step_no,
        machine: s.step_type === 'JOBWORK' ? 'Job Order' : s.step_type === 'MANUAL' ? 'Manual' : machine ? label(machine) : '—',
        process: s.operation ?? '',
        cycle_time_min: machine ? formatCycleMin(ct.get(machine.id)) : '',
        lead_time_days: s.step_type === 'JOBWORK' && s.lead_time_days !== null && s.lead_time_days !== undefined ? String(s.lead_time_days) : '',
      }
    })
  return { header, rows }
}

export const ROUTE_CARD_COLUMNS = [
  { key: 'step_no', label: 'Stage No' },
  { key: 'machine', label: 'Machine' },
  { key: 'process', label: 'Type of Process' },
  { key: 'cycle_time_min', label: 'Cycle Time (min)' },
  { key: 'lead_time_days', label: 'Job work Lead time (days)' },
]

/** Extra empty columns on the blank shop-floor copy. */
export const BLANK_COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'qty', label: 'Qty' },
  { key: 'sign', label: 'Sign' },
]

export const HEADER_FIELDS = [
  ['part_no', 'Part No'],
  ['part_name', 'Part Name'],
  ['customer', 'Customer'],
  ['raw_material', 'Raw Material'],
]

/** CSV text: header lines, blank line, then the table. */
export function routeCardCsvLines({ header, rows }, csvField) {
  const head = HEADER_FIELDS.map(([k, l]) => [csvField(l), csvField(header[k])].join(','))
  const table = [ROUTE_CARD_COLUMNS.map((c) => csvField(c.label)).join(','), ...rows.map((r) => ROUTE_CARD_COLUMNS.map((c) => csvField(r[c.key])).join(','))]
  return [csvField('Job Route Card'), ...head, '', ...table].join('\n')
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

/** Print-ready HTML (browser "Save as PDF"). blank = shop-floor copy with
 * empty Date / Qty / Sign columns and taller rows. */
export function routeCardHtml({ header, rows }, { blank = false } = {}) {
  const cols = blank ? [...ROUTE_CARD_COLUMNS, ...BLANK_COLUMNS] : ROUTE_CARD_COLUMNS
  const info = HEADER_FIELDS.map(([k, l]) => `<div class="cell"><span>${esc(l)}</span><b>${esc(header[k]) || '—'}</b></div>`).join('')
  const body = rows.length
    ? rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c.key])}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols.length}">No active route steps.</td></tr>`
  return `<!DOCTYPE html><html><head><title>Route card ${esc(header.part_no)}</title>
<style>
body{font-family:Arial,sans-serif;padding:20px;color:#0f172a}
h1{font-size:16px;margin:0 0 10px}
.info{display:grid;grid-template-columns:repeat(2,1fr);border:1px solid #64748b;border-bottom:0;margin-bottom:0}
.cell{border-bottom:1px solid #64748b;padding:5px 8px;font-size:12px}.cell:nth-child(odd){border-right:1px solid #64748b}
.cell span{color:#475569;margin-right:8px}
table{width:100%;border-collapse:collapse;font-size:12px}
th,td{border:1px solid #64748b;padding:5px 8px;text-align:left}
th{background:#eef2f7}
${blank ? 'td{height:28px}' : ''}
</style></head><body>
<h1>Job Route Card${blank ? ' (shop floor)' : ''}</h1>
<div class="info">${info}</div>
<table><thead><tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>
<script>window.onload=()=>window.print()</script>
</body></html>`
}
