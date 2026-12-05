// Pure rules for editing a product route (Product Master → Route) and for
// picking a step on the entry screens.

import { STEP_TYPES, stepsOfType } from './stageStock'

/** Next free step number: one past the highest (1 when none). */
export function nextStepNo(rows) {
  return rows.reduce((max, r) => Math.max(max, Number(r.step_no) || 0), 0) + 1
}

/** Message for an invalid route row, or null. `others` = the product's other steps. */
export function routeStepError(row, others = []) {
  const n = Number(row.step_no)
  if (!Number.isInteger(n) || n <= 0) return 'Step No must be a whole number greater than 0.'
  if (n > 32767) return 'Step No is too large.'
  if (!STEP_TYPES.includes(row.step_type)) return 'Pick a step type.'
  if (!String(row.operation ?? '').trim()) return 'Operation is required.'
  if (others.some((o) => Number(o.step_no) === n)) return `Step No ${n} already exists for this product.`
  if (row.step_type === 'JOBWORK') {
    const lt = String(row.lead_time_days ?? '').trim()
    if (lt !== '' && (!/^\d+$/.test(lt) || Number(lt) > 365)) return 'Lead time must be a whole number of days, 0 to 365.'
  }
  return null
}

/** DB payload: default machine only for MACHINE, default vendor only for JOBWORK. */
export function routeStepPayload(row) {
  return {
    step_no: Number(row.step_no),
    step_type: row.step_type,
    operation: String(row.operation).trim(),
    default_machine_id: row.step_type === 'MACHINE' ? row.default_machine_id || null : null,
    default_vendor_id: row.step_type === 'JOBWORK' ? row.default_vendor_id || null : null,
    lead_time_days: row.step_type === 'JOBWORK' && String(row.lead_time_days ?? '').trim() !== '' ? Number(row.lead_time_days) : null,
  }
}

/** Dropdown values for a row's operation: Operations Master names for
 * MACHINE / MANUAL, Job Work Master processes for JOBWORK, plus the row's
 * current value if it is no longer in that list. */
export function operationOptions(type, { operations = [], processes = [] }, current) {
  const list = type === 'JOBWORK' ? processes : operations
  const source = type === 'JOBWORK' ? 'Job Work Master' : 'Operations Master'
  const opts = list.map((p) => ({ value: p, label: p }))
  if (current && !list.includes(current)) opts.unshift({ value: current, label: `${current} (not in ${source})` })
  return opts
}

// ---- steps already in use (sql/010) -------------------------------------
// A step is "used" once a production log, manual operation log or outward DC
// carries its step_no. Used steps keep their number and type for good; retire
// them with is_active = false. The same checks run in the database.

const usedMsg = (no) => `Step ${no} already has production / manual entries or DCs`

/** New order of step ids after moving row `index` up (-1) or down (+1); null when it can't move. */
export function moveOrder(rows, index, dir) {
  const j = index + dir
  if (j < 0 || j >= rows.length || rows.some((r) => !r.id)) return null
  const ids = rows.map((r) => r.id)
  ;[ids[index], ids[j]] = [ids[j], ids[index]]
  return ids
}

/** New step_no per id for an order: the existing numbers (sorted) handed out
 * in the new order, so steps that don't move keep their number. */
export function reorderNumbers(rows, orderIds) {
  const numbers = rows.map((r) => Number(r.step_no)).sort((a, b) => a - b)
  return new Map(orderIds.map((id, i) => [id, numbers[i]]))
}

/** Message when the reorder would renumber a used step, else null. */
export function reorderError(rows, orderIds, used) {
  const next = reorderNumbers(rows, orderIds)
  const moved = rows.find((r) => next.get(r.id) !== Number(r.step_no) && used.has(Number(r.step_no)))
  return moved ? `${usedMsg(moved.step_no)} and can't move -- only steps without entries can be reordered.` : null
}

/** Message when an edit changes a used step's number or type, else null.
 * saved = the row as stored; row = the edited row. */
export function usedStepEditError(saved, row, used) {
  if (!saved || !used.has(Number(saved.step_no))) return null
  if (Number(row.step_no) !== Number(saved.step_no) || row.step_type !== saved.step_type) {
    return `${usedMsg(saved.step_no)}: its number and type can't change -- set it inactive and add a new step instead.`
  }
  return null
}

/** Message when deleting a used step, else null. */
export function deleteStepError(row, used) {
  return row?.id && used.has(Number(row.step_no)) ? `${usedMsg(row.step_no)} and can't be removed -- set it inactive instead.` : null
}

/** A NEW (or renumbered unused) step must come after every used step (adding at the end is always
 * fine; slipping a step in before a used one would change where its pieces come from). */
export function newStepPositionError(row, used) {
  if (row.id || used.size === 0) return null
  const lastUsed = Math.max(...used)
  return Number(row.step_no) > lastUsed ? null : `New steps must come after step ${lastUsed} (the last step with entries).`
}

/** Default MACHINE step for a machine + product: the step whose default
 * machine is this machine, else the product's first MACHINE step, else ''. */
export function suggestMachineStep(route, machineId) {
  const steps = stepsOfType(route, 'MACHINE')
  const s = steps.find((x) => x.default_machine_id === machineId) ?? steps[0]
  return s ? String(s.step_no) : ''
}

/** Default MANUAL step: the one whose operation matches, else the first MANUAL step, else ''. */
export function suggestManualStep(route, operationName) {
  const steps = stepsOfType(route, 'MANUAL')
  const name = String(operationName ?? '').trim().toLowerCase()
  const s = (name && steps.find((x) => String(x.operation).trim().toLowerCase() === name)) || steps[0]
  return s ? String(s.step_no) : ''
}

/** Error for a row's step on an entry screen, or null: required (and of the
 * right type) when the product's route has steps of that type. */
export function entryStepError(route, type, stepNo) {
  const steps = stepsOfType(route, type)
  if (steps.length === 0) return null
  const label = type === 'MACHINE' ? 'machine' : type === 'MANUAL' ? 'manual' : 'job-work'
  if (stepNo === '' || stepNo === null || stepNo === undefined) return `Step is required (this product has ${label} steps on its route).`
  if (!steps.some((s) => Number(s.step_no) === Number(stepNo))) return `Pick one of this product's ${label} steps.`
  return null
}
