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

/**
 * Swap two neighbouring steps' numbers (move up / down). Returns the updates
 * to make in order -- via a temporary number, since (product, step_no) is
 * unique -- or null when the move isn't possible.
 * rows: saved steps sorted by step_no.
 */
export function swapPlan(rows, index, dir) {
  const j = index + dir
  if (j < 0 || j >= rows.length || !rows[index]?.id || !rows[j]?.id) return null
  const a = rows[index]
  const b = rows[j]
  const temp = nextStepNo(rows)
  return [
    { id: a.id, step_no: temp },
    { id: b.id, step_no: Number(a.step_no) },
    { id: a.id, step_no: Number(b.step_no) },
  ]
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
