// Pure rules for Production → Manual Operations ("manual operation logs",
// sql/007_shifts_manual_ops.sql). One grid row = one saved record; rows are
// per date + shift. step_no = the product's MANUAL route step (sql/009);
// stock: route/stageStock.js.

import { overAvailableWarnings } from '../route/stageStock'
import { entryStepError } from '../route/routeRules'

const ENTRY_FIELDS = ['employee_id', 'product_id', 'operation_id', 'qty_done', 'rejected_qty', 'rejection_reason_id', 'hours', 'remarks']

let nextKey = 0
const newKey = () => `op-${++nextKey}`

const blank = (v) => v === null || v === undefined || String(v).trim() === ''
const num = (v) => (blank(v) ? 0 : Number(v))
const str = (v) => (v === null || v === undefined ? '' : String(v))

/** A fresh, empty row. */
export function emptyOpRow() {
  return { key: newKey(), id: null, employee_id: '', product_id: '', operation_id: '', step_no: '', qty_done: '', rejected_qty: '', rejection_reason_id: '', hours: '', remarks: '' }
}

/** A row from a saved record (numbers as strings for inputs). */
export function opRowFromLog(log) {
  return {
    key: newKey(),
    id: log.id,
    employee_id: str(log.employee_id),
    product_id: str(log.product_id),
    operation_id: str(log.operation_id),
    step_no: str(log.step_no),
    qty_done: str(log.qty_done),
    rejected_qty: str(log.rejected_qty),
    rejection_reason_id: str(log.rejection_reason_id),
    hours: str(log.hours),
    remarks: str(log.remarks),
  }
}

/** Saved rows for the date + shift, or one empty row when there are none.
 * Rows saved before routes (no step) get suggestStep(row), so re-saving assigns it. */
export function buildOpRows(logs, suggestStep = () => '') {
  if (!logs.length) return [emptyOpRow()]
  return logs.map((log) => {
    const row = opRowFromLog(log)
    if (!row.step_no) row.step_no = suggestStep(row) ?? ''
    return row
  })
}

/** New row nobody has typed in: skipped on save. Saved rows are never empty. */
export function isOpRowEmpty(row) {
  if (row.id) return false
  return ENTRY_FIELDS.every((k) => blank(row[k]))
}

function wholeNumberError(value, label) {
  if (blank(value)) return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0) return `${label} must be a whole number, 0 or more.`
  if (n > 2147483647) return `${label} is too large.`
  return null
}

/** Blocking problems for one filled row. */
export function opRowErrors(row) {
  const errors = []
  if (blank(row.employee_id)) errors.push('Employee is required.')
  if (blank(row.product_id)) errors.push('Part No is required.')
  if (blank(row.operation_id)) errors.push('Operation is required.')
  for (const [k, label] of [['qty_done', 'Qty done'], ['rejected_qty', 'Rejected']]) {
    const e = wholeNumberError(row[k], label)
    if (e) errors.push(e)
  }
  if (num(row.rejected_qty) > 0 && blank(row.rejection_reason_id)) errors.push('Rejection reason is required when rejected > 0.')
  if (!blank(row.hours)) {
    const h = Number(row.hours)
    if (!Number.isFinite(h) || h < 0 || h > 24) errors.push('Hours must be between 0 and 24.')
    else if (Math.round(h * 10) !== h * 10) errors.push('Hours can have at most one decimal (e.g. 1.5).')
  }
  return errors
}

/** Filled rows with their errors and warnings: [{ row, errors, warnings }].
 * routes: Map<productId, route steps> -- step required / must be a MANUAL
 * step when the product has some. stockCtx: route/stageStock context WITHOUT
 * these rows' saved versions -- warns when qty done is more than available. */
export function checkOpRows(rows, { routes, stockCtx } = {}) {
  const filled = rows.filter((r) => !isOpRowEmpty(r))
  const overUse = stockCtx
    ? overAvailableWarnings(
        stockCtx,
        filled.map((r) => ({ key: r.key, product_id: r.product_id, step_no: r.step_no, qty: num(r.qty_done), log: { product_id: r.product_id, step_no: r.step_no, qty_done: num(r.qty_done), rejected_qty: num(r.rejected_qty) } })),
        'Qty done',
        'manualLogs'
      )
    : new Map()
  return filled.map((row) => {
    const stepError = routes && !blank(row.product_id) ? entryStepError(routes.get(row.product_id) ?? [], 'MANUAL', row.step_no) : null
    return { row, errors: [...opRowErrors(row), ...(stepError ? [stepError] : [])], warnings: overUse.has(row.key) ? [overUse.get(row.key)] : [] }
  })
}

/** DB payload for a filled row. */
export function toOpPayload(row, entryDate, shiftId) {
  const orNull = (v) => (blank(v) ? null : v)
  return {
    entry_date: entryDate,
    shift_id: shiftId,
    employee_id: row.employee_id,
    product_id: row.product_id,
    operation_id: row.operation_id,
    step_no: blank(row.step_no) ? null : Number(row.step_no),
    qty_done: num(row.qty_done),
    rejected_qty: num(row.rejected_qty),
    rejection_reason_id: num(row.rejected_qty) > 0 ? orNull(row.rejection_reason_id) : null,
    hours: blank(row.hours) ? null : Number(row.hours),
    remarks: orNull(typeof row.remarks === 'string' ? row.remarks.trim() : row.remarks),
  }
}

/** Totals over filled rows, plus per operation (in first-seen order).
 * operationName(id) gives the label for an operation id. */
export function opsSummary(rows, operationName = (id) => id) {
  const filled = rows.filter((r) => !isOpRowEmpty(r))
  const byOp = new Map()
  let qtyDone = 0
  let rejected = 0
  for (const r of filled) {
    qtyDone += num(r.qty_done)
    rejected += num(r.rejected_qty)
    if (blank(r.operation_id)) continue
    const o = byOp.get(r.operation_id) ?? { operation_id: r.operation_id, name: operationName(r.operation_id), qtyDone: 0, rejected: 0 }
    o.qtyDone += num(r.qty_done)
    o.rejected += num(r.rejected_qty)
    byOp.set(r.operation_id, o)
  }
  return { qtyDone, rejected, byOperation: [...byOp.values()] }
}
