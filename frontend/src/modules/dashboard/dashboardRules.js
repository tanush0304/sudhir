import { overdueFirst } from '../jobWork/jobWorkRules'
// Pure rules for Reports & Dashboard. Input = day-grain rows of the sql/013
// report views, already limited in the query to the date range + customer
// + product (data/queries/views.listReportRows). The machine filter is
// applied here, because it only means something for machine rows.
//
// Formulas (PPM = rejects ÷ base × 1,000,000; null when the base is 0):
//   Produced       = pieces started: production at each product's FIRST route
//                    step (all production when there is no route; pre-route
//                    production when the first step isn't MACHINE).
//                    v_internal_quality.started -- multi-step routes are not
//                    double counted.
//   Rejected       = all machine rejects (every step) + all manual rejects
//   Internal PPM   = Rejected ÷ Produced
//   Stage-wise PPM = stage rejects ÷ stage taken_in (tooltip)
//   FI PPM         = FI rejected ÷ FI inspected
//   Vendor PPM     = vendor rejected ÷ pieces returned (received + vendor rejected)
//   Customer PPM   = complaint qty ÷ invoiced qty (all complaints, OPEN + CLOSED)
//   Downtime       = Σ downtime minutes
//
// Machine filter: internal rows of that machine only (manual rows drop out),
// downtime of that machine, PRODUCTION reasons of that machine (MANUAL / FI
// reasons drop out). FI, vendor and customer figures don't depend on a machine.

const n = (v) => Number(v) || 0
const sum = (rows, key) => rows.reduce((s, r) => s + n(r[key]), 0)

/** Rejects ÷ base × 1,000,000, rounded; null when base is 0. */
export function ppm(rejects, base) {
  return n(base) > 0 ? Math.round((n(rejects) / n(base)) * 1_000_000) : null
}

const iso = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m, d))
  return dt.toISOString().slice(0, 10)
}

export const PRESETS = [
  { key: 'this-month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
  { key: 'this-quarter', label: 'This quarter' },
  { key: 'this-fy', label: 'This FY' },
]

/** { from, to } for a preset, from today's 'YYYY-MM-DD'. Quarters are
 * calendar quarters (Jan–Mar, Apr–Jun, ... -- the same as FY quarters);
 * FY = 1 Apr – 31 Mar. */
export function presetRange(key, today) {
  const [y, m] = today.split('-').map(Number)
  const mi = m - 1
  if (key === 'last-month') return { from: iso(y, mi - 1, 1), to: iso(y, mi, 0) }
  if (key === 'this-quarter') {
    const q = Math.floor(mi / 3) * 3
    return { from: iso(y, q, 1), to: iso(y, q + 3, 0) }
  }
  if (key === 'this-fy') {
    const fy = mi >= 3 ? y : y - 1
    return { from: iso(fy, 3, 1), to: iso(fy + 1, 3, 0) }
  }
  return { from: iso(y, mi, 1), to: iso(y, mi + 1, 0) }
}

/** The view rows with the machine filter applied (see header). */
export function applyMachine(data, machineId) {
  if (!machineId) return data
  return {
    ...data,
    internal: data.internal.filter((r) => r.source === 'MACHINE' && r.machine_id === machineId),
    reasons: data.reasons.filter((r) => r.source === 'PRODUCTION' && r.machine_id === machineId),
    downtime: data.downtime.filter((r) => r.machine_id === machineId),
  }
}

/** KPI figures for the (filtered) rows. */
export function kpis({ internal = [], fi = [], vendor = [], customer = [], downtime = [] }) {
  const produced = sum(internal, 'started')
  const rejected = sum(internal, 'rejected')
  const inspected = sum(fi, 'inspected')
  const fiRejected = sum(fi, 'rejected')
  const returned = sum(vendor, 'received') + sum(vendor, 'vendor_rejected')
  const vendorRejected = sum(vendor, 'vendor_rejected')
  const invoiced = sum(customer, 'invoiced')
  const complained = sum(customer, 'complained')
  return {
    produced,
    rejected,
    internalPpm: ppm(rejected, produced),
    inspected,
    fiRejected,
    fiPpm: ppm(fiRejected, inspected),
    returned,
    vendorRejected,
    vendorPpm: ppm(vendorRejected, returned),
    invoiced,
    complained,
    customerPpm: ppm(complained, invoiced),
    downtimeMin: sum(downtime, 'downtime_min'),
  }
}

/**
 * Stage-wise PPM = stage rejects ÷ stage taken_in. By route step when one
 * product is picked (stepLabel(stepNo) names it), else by stage type
 * (Machine / Manual). [{ key, label, takenIn, rejected, ppm }]
 */
export function stagePpm(internal = [], { byStep = false, stepLabel = (no) => `Step ${no}` } = {}) {
  const groups = new Map()
  for (const r of internal) {
    const key = byStep ? `${r.step_no ?? ''}|${r.source}` : r.source
    const label = byStep ? (r.step_no === null || r.step_no === undefined ? `Pre-route (${r.source === 'MANUAL' ? 'manual' : 'machine'})` : stepLabel(r.step_no)) : r.source === 'MANUAL' ? 'Manual' : 'Machine'
    const g = groups.get(key) ?? { key, label, step: n(r.step_no), source: r.source, takenIn: 0, rejected: 0 }
    g.takenIn += n(r.taken_in)
    g.rejected += n(r.rejected)
    groups.set(key, g)
  }
  return [...groups.values()]
    .sort((a, b) => a.step - b.step || a.source.localeCompare(b.source))
    .map(({ key, label, takenIn, rejected }) => ({ key, label, takenIn, rejected, ppm: ppm(rejected, takenIn) }))
}

/** PPM per month: [{ month, internal, fi, vendor, customer }] (null = no base that month). */
export function ppmTrend({ internal = [], fi = [], vendor = [], customer = [] }) {
  const months = new Map()
  const at = (m) => {
    const k = String(m).slice(0, 7)
    if (!months.has(k)) months.set(k, { started: 0, rejected: 0, inspected: 0, fiRejected: 0, returned: 0, vendorRejected: 0, invoiced: 0, complained: 0 })
    return months.get(k)
  }
  for (const r of internal) {
    const t = at(r.month)
    t.started += n(r.started)
    t.rejected += n(r.rejected)
  }
  for (const r of fi) {
    const t = at(r.month)
    t.inspected += n(r.inspected)
    t.fiRejected += n(r.rejected)
  }
  for (const r of vendor) {
    const t = at(r.month)
    t.returned += n(r.received) + n(r.vendor_rejected)
    t.vendorRejected += n(r.vendor_rejected)
  }
  for (const r of customer) {
    const t = at(r.month)
    t.invoiced += n(r.invoiced)
    t.complained += n(r.complained)
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, t]) => ({
      month,
      internal: ppm(t.rejected, t.started),
      fi: ppm(t.fiRejected, t.inspected),
      vendor: ppm(t.vendorRejected, t.returned),
      customer: ppm(t.complained, t.invoiced),
    }))
}

/**
 * Rejection Pareto: qty per reason (largest first) with cumulative %.
 * source: '' (all) | 'PRODUCTION' | 'MANUAL' | 'FI'. Reasons past `top`
 * are folded into "Others" (kept last).
 */
export function pareto(reasons = [], { source = '', top = 10 } = {}) {
  const byReason = new Map()
  for (const r of reasons) {
    if (source && r.source !== source) continue
    const k = r.reason ?? 'Not given'
    byReason.set(k, (byReason.get(k) ?? 0) + n(r.qty))
  }
  let list = [...byReason.entries()].filter(([, q]) => q > 0).map(([reason, qty]) => ({ reason, qty })).sort((a, b) => b.qty - a.qty || a.reason.localeCompare(b.reason))
  if (list.length > top) {
    const others = list.slice(top).reduce((s, x) => s + x.qty, 0)
    list = [...list.slice(0, top), { reason: 'Others', qty: others }]
  }
  const total = list.reduce((s, x) => s + x.qty, 0)
  let run = 0
  return list.map((x) => {
    run += x.qty
    return { ...x, cumPct: total ? Math.round((run / total) * 1000) / 10 : 0 }
  })
}

/** Open DCs (pending > 0) for the customer / product filters: overdue first
 * (isOverdue, shared with Jobwork), then oldest. */
export function pendingAtVendor(rows = [], { customerId = '', productId = '' } = {}) {
  return rows
    .filter((r) => n(r.pending) > 0 && (!customerId || r.customer_id === customerId) && (!productId || r.product_id === productId))
    .sort(overdueFirst)
}

/** Lot alerts for the customer / product filters. */
export const filterLotAlerts = (rows = [], { customerId = '', productId = '' } = {}) =>
  rows.filter((r) => (!customerId || r.customer_id === customerId) && (!productId || r.product_id === productId))

/** Schedules whose month falls in the date range (by month), for the customer / product filters. */
export function schedulesInRange(schedules = [], { from, to, customerId = '', productId = '' }) {
  const fromM = from ? `${from.slice(0, 7)}-01` : ''
  const toM = to ? `${to.slice(0, 7)}-01` : ''
  return schedules.filter((s) => {
    const m = `${String(s.month).slice(0, 7)}-01`
    return (!fromM || m >= fromM) && (!toM || m <= toM) && (!customerId || s.customer_id === customerId) && (!productId || s.product_id === productId)
  })
}

/** "12 h 05 m" from minutes. */
export function formatMinutes(min) {
  const m = Math.round(n(min))
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`
}
