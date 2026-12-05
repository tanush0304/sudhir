// Pure rules for the Production Log grid ("production logs", sql/001_init.sql).
// One grid row = one (entry_date, shift_id, machine_id, product_id, step_no) record.
// step_no = the product's MACHINE route step (sql/009); stock: route/stageStock.js.

import { overAvailableWarnings } from '../route/stageStock'
import { entryStepError } from '../route/routeRules'

// Fields a person types in. machine_id / product_id / step_no / shift_hours are
// pre-filled, so they don't make a row "filled" on their own.
const ENTRY_FIELDS = ['operator_id', 'lunch_min', 'produced_qty', 'rejected_qty', 'rejection_reason_id', 'downtime_min', 'downtime_reason_id', 'remarks']

let nextKey = 0
const newKey = () => `row-${++nextKey}`

const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const num = (v) => (blank(v) ? 0 : Number(v))

/** A fresh grid row for a machine, product pre-filled from its default. */
export function emptyRow(machine, productId = machine.default_product_id ?? '', shiftHours = '8', stepNo = '') {
  return {
    key: newKey(),
    id: null,
    machine_id: machine.id,
    product_id: productId ?? '',
    step_no: stepNo ?? '',
    operator_id: '',
    shift_hours: shiftHours,
    lunch_min: '',
    produced_qty: '',
    rejected_qty: '',
    rejection_reason_id: '',
    downtime_min: '',
    downtime_reason_id: '',
    remarks: '',
  }
}

/** A grid row from a saved "production logs" record (numbers as strings for inputs). */
export function rowFromLog(log) {
  const s = (v) => (v === null || v === undefined ? '' : String(v))
  return {
    key: newKey(),
    id: log.id,
    machine_id: log.machine_id,
    product_id: s(log.product_id),
    step_no: s(log.step_no),
    operator_id: s(log.operator_id),
    shift_hours: s(log.shift_hours),
    lunch_min: s(log.lunch_min),
    produced_qty: s(log.produced_qty),
    rejected_qty: s(log.rejected_qty),
    rejection_reason_id: s(log.rejection_reason_id),
    downtime_min: s(log.downtime_min),
    downtime_reason_id: s(log.downtime_reason_id),
    remarks: s(log.remarks),
  }
}

/** Grid for a date: saved rows first (grouped by machine, machine order),
 * then one empty row for every active machine that has none. Saved rows for
 * machines no longer active are still shown, so nothing saved is hidden. */
export function buildGrid(machines, logs, shiftHours = '8', suggestStep = () => '') {
  const rows = []
  const byMachine = new Map()
  const machineById = new Map(machines.map((m) => [m.id, m]))
  for (const log of logs) {
    if (!byMachine.has(log.machine_id)) byMachine.set(log.machine_id, [])
    const row = rowFromLog(log)
    // Saved before routes (no step): suggest one, so re-saving assigns it.
    if (!row.step_no && machineById.has(log.machine_id)) row.step_no = suggestStep(machineById.get(log.machine_id), row.product_id) ?? ''
    byMachine.get(log.machine_id).push(row)
  }
  for (const m of machines) {
    const saved = byMachine.get(m.id)
    if (saved) rows.push(...saved)
    else if (m.is_active !== false) rows.push(emptyRow(m, undefined, shiftHours, suggestStep(m, m.default_product_id ?? '')))
    byMachine.delete(m.id)
  }
  for (const saved of byMachine.values()) rows.push(...saved)
  return rows
}

/** True when nobody has typed anything in a new row -- it is skipped on save.
 * Saved rows (with an id) are never "empty": they are always re-saved. */
export function isRowEmpty(row) {
  if (row.id) return false
  return ENTRY_FIELDS.every((k) => blank(row[k]) || (k.endsWith('_qty') || k.endsWith('_min') ? num(row[k]) === 0 : false))
}

/** Planned run minutes: shift minutes minus lunch and downtime. */
export function runMinutes(row) {
  return num(row.shift_hours) * 60 - num(row.lunch_min) - num(row.downtime_min)
}

/** Max pieces in the run time at the product's cycle time; null when the
 * product has no cycle time. Never negative. */
export function capacity(row, cycleTimeMin) {
  const ct = Number(cycleTimeMin)
  if (!cycleTimeMin || !Number.isFinite(ct) || ct <= 0) return null
  // Tiny epsilon: 0.1 min stored as 0.1 must give 4800 in 480 min, not 4799.
  return Math.max(0, Math.floor(runMinutes(row) / ct + 1e-9))
}

function wholeNumberError(value, label) {
  if (blank(value)) return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0) return `${label} must be a whole number, 0 or more.`
  if (n > 2147483647) return `${label} is too large.`
  return null
}

/**
 * Blocking problems for one filled row (messages), checked before save.
 * `others` = the other filled rows of the same date (duplicate check).
 */
export function rowErrors(row, others = []) {
  const errors = []
  if (blank(row.product_id)) errors.push('Product is required.')
  const sh = Number(row.shift_hours)
  if (blank(row.shift_hours) || !Number.isFinite(sh) || sh < 0 || sh > 24) errors.push('Shift hours must be between 0 and 24.')
  else if (Math.round(sh * 10) !== sh * 10) errors.push('Shift hours can have at most one decimal (e.g. 8.5).')
  for (const [k, label] of [['lunch_min', 'Lunch (min)'], ['produced_qty', 'Produced'], ['rejected_qty', 'Rejected'], ['downtime_min', 'Downtime (min)']]) {
    const e = wholeNumberError(row[k], label)
    if (e) errors.push(e)
  }
  if (num(row.rejected_qty) > 0 && blank(row.rejection_reason_id)) errors.push('Rejection reason is required when rejected > 0.')
  if (num(row.downtime_min) > 0 && blank(row.downtime_reason_id)) errors.push('Downtime reason is required when downtime > 0.')
  if (!blank(row.product_id) && others.some((o) => o.machine_id === row.machine_id && o.product_id === row.product_id && String(o.step_no ?? '') === String(row.step_no ?? ''))) {
    errors.push('This machine already has a row for this product and step on this date and shift.')
  }
  return errors
}

/** Active "cycle time master" rows as Map<"productId|machineId", minutes>. */
export function cycleTimeLookup(rows) {
  return new Map(rows.filter((r) => r.is_active !== false).map((r) => [`${r.product_id}|${r.machine_id}`, Number(r.cycle_time_min)]))
}

/** Cycle time (min) for the row's product on the row's machine, from
 * cycleTimes = Map<"productId|machineId", minutes> (active "cycle time master"
 * rows); undefined when there is none -- then no capacity warning. */
export function cycleTimeFor(cycleTimes, row) {
  return cycleTimes?.get(`${row.product_id}|${row.machine_id}`)
}

/**
 * Non-blocking warnings for one filled row (user confirms to continue).
 * machine: { default_product_id }; cycleTimeMin: this product on this machine (or undefined).
 */
export function rowWarnings(row, machine, cycleTimeMin) {
  const warnings = []
  if (machine?.default_product_id && row.product_id && row.product_id !== machine.default_product_id) {
    warnings.push("Product differs from the machine's default product.")
  }
  if (num(row.rejected_qty) > num(row.produced_qty)) warnings.push('Rejected is more than produced.')
  const cap = capacity(row, cycleTimeMin)
  if (cap !== null && num(row.produced_qty) > cap) warnings.push(`Produced is more than capacity (${cap}).`)
  if (num(row.downtime_min) + num(row.lunch_min) > num(row.shift_hours) * 60) warnings.push('Downtime + lunch is more than the shift minutes.')
  return warnings
}

/** DB payload for a filled row (blank optional values -> null, numbers typed). */
export function toPayload(row, entryDate, shiftId) {
  const orNull = (v) => (blank(v) ? null : v)
  return {
    entry_date: entryDate,
    shift_id: shiftId,
    machine_id: row.machine_id,
    product_id: row.product_id,
    step_no: blank(row.step_no) ? null : Number(row.step_no),
    operator_id: orNull(row.operator_id),
    shift_hours: Number(row.shift_hours),
    lunch_min: num(row.lunch_min),
    produced_qty: num(row.produced_qty),
    rejected_qty: num(row.rejected_qty),
    rejection_reason_id: orNull(row.rejection_reason_id),
    downtime_min: num(row.downtime_min),
    downtime_reason_id: orNull(row.downtime_reason_id),
    remarks: orNull(typeof row.remarks === 'string' ? row.remarks.trim() : row.remarks),
  }
}

/** Same operator on two different machines in one date + shift:
 * false = warning (Save anyway), true = blocking error. */
export const OPERATOR_ON_TWO_MACHINES_BLOCKS = false

/** "<name> is already on <machine> this shift" for every OTHER machine where
 * the row's operator also has a filled row. Changeover rows of the same
 * machine don't count. `others` = the other filled rows of the date + shift. */
export function operatorClashes(row, others, machinesById, employeesById) {
  if (blank(row.operator_id)) return []
  const machineIds = [...new Set(others.filter((o) => o.operator_id === row.operator_id && o.machine_id !== row.machine_id).map((o) => o.machine_id))]
  const name = employeesById?.get(row.operator_id)?.name ?? 'This operator'
  return machineIds.map((id) => `${name} is already on ${machinesById?.get(id)?.code ?? 'another machine'} this shift.`)
}

/** Splits the grid into rows to save (filled) and checks them all.
 * Returns [{ row, errors, warnings }] for filled rows only.
 * routes: Map<productId, route steps> -- step required / must be a MACHINE
 * step when the product has some. stockCtx: route/stageStock context WITHOUT
 * this grid's saved rows -- warns when produced is more than available at
 * the step. */
export function checkGrid(rows, machinesById, cycleTimes, employeesById, { routes, stockCtx } = {}) {
  const filled = rows.filter((r) => !isRowEmpty(r))
  const overUse = stockCtx
    ? overAvailableWarnings(
        stockCtx,
        filled.map((r) => ({ key: r.key, product_id: r.product_id, step_no: r.step_no, qty: num(r.produced_qty), log: { product_id: r.product_id, step_no: r.step_no, produced_qty: num(r.produced_qty), rejected_qty: num(r.rejected_qty) } })),
        'Produced',
        'prodLogs'
      )
    : new Map()
  return filled.map((row) => {
    const others = filled.filter((o) => o !== row)
    const clashes = operatorClashes(row, others, machinesById, employeesById)
    const block = OPERATOR_ON_TWO_MACHINES_BLOCKS
    const stepError = routes && !blank(row.product_id) ? entryStepError(routes.get(row.product_id) ?? [], 'MACHINE', row.step_no) : null
    return {
      row,
      errors: [...rowErrors(row, others), ...(stepError ? [stepError] : []), ...(block ? clashes : [])],
      warnings: [...rowWarnings(row, machinesById.get(row.machine_id), cycleTimeFor(cycleTimes, row)), ...(overUse.has(row.key) ? [overUse.get(row.key)] : []), ...(block ? [] : clashes)],
    }
  })
}

/** Day totals over filled rows. PPM = rejected / produced * 1,000,000 (null when nothing produced). */
export function daySummary(rows) {
  const filled = rows.filter((r) => !isRowEmpty(r))
  const produced = filled.reduce((s, r) => s + num(r.produced_qty), 0)
  const rejected = filled.reduce((s, r) => s + num(r.rejected_qty), 0)
  const downtime = filled.reduce((s, r) => s + num(r.downtime_min), 0)
  return { produced, rejected, downtime, ppm: produced > 0 ? Math.round((rejected / produced) * 1_000_000) : null }
}

/** Active machines with no filled row for the date. */
export function missingMachines(machines, rows) {
  const has = new Set(rows.filter((r) => !isRowEmpty(r)).map((r) => r.machine_id))
  return machines.filter((m) => m.is_active !== false && !has.has(m.id))
}

/** Yesterday as YYYY-MM-DD in local time. */
export function yesterdayISO(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Active shifts, start-time order. */
export function activeShifts(shifts) {
  return shifts.filter((s) => s.is_active !== false).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))
}

/** Default shift: the active one named "Day", else the first active one; null when none. */
export function defaultShift(shifts) {
  const active = activeShifts(shifts)
  return active.find((s) => String(s.name).trim().toLowerCase() === 'day') ?? active[0] ?? null
}

/** Shift hours for a new row: the shift's regular hours (8 when unknown). */
export function shiftHoursFor(shift) {
  const h = Number(shift?.regular_hours)
  return Number.isFinite(h) && shift?.regular_hours !== null && shift?.regular_hours !== '' ? String(h) : '8'
}
