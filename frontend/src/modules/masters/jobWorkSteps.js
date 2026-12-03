/** Next free step number: one past the highest existing step (1 when none). */
export function nextStepNo(rows) {
  return rows.reduce((max, r) => Math.max(max, Number(r.step_no) || 0), 0) + 1
}

/** Message for an invalid job-work step row, or null. `others` = the product's other steps. */
export function jobWorkStepError(row, others = []) {
  const n = Number(row.step_no)
  if (!Number.isInteger(n) || n <= 0) return 'Step No must be a whole number greater than 0.'
  if (n > 32767) return 'Step No is too large.'
  if (!String(row.process ?? '').trim()) return 'Process is required.'
  if (others.some((o) => Number(o.step_no) === n)) return `Step No ${n} already exists for this product.`
  return null
}
