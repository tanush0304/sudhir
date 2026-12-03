// Readable text for an error from a save. The database guards (031-036)
// raise clear messages -- a 23514 quantity refusal includes the max, e.g.
// "Quantity issued (60) is more than the current stock of TEST-RM01 (50)" --
// so those are shown exactly as the DB wrote them. A bare PostgreSQL
// "permission denied for ..." (a missing grant / RLS) and the few raw
// messages in FRIENDLY below are translated.
export function dbErrorMessage(error, fallback = 'Could not save.') {
  const message = typeof error === 'string' ? error : error?.message ?? ''
  if (error?.code === '42501' && /^permission denied/i.test(message)) {
    return PERMISSION_TEXT
  }
  if (error?.code === '23505') return uniqueViolationMessage(error?.details) ?? friendlyDbMessage(message)
  return message ? friendlyDbMessage(message) : fallback
}

const PERMISSION_TEXT = 'You do not have permission to make this change.'

// Raw database / network messages users should not see verbatim -> plain
// wording. Explicit list only; anything else passes through unchanged (the
// 031-036 guard messages are already readable). The Banner keeps the raw
// text as a "Details" tooltip.
const FRIENDLY = [
  [/^(?:PRD\s+)?(PRD-\d+)\s+has started \(\d+ row\(s\) in "production logs"\) and cannot be cancelled/i,
    (m) => `${m[1]} can't be cancelled: production has already started on it. Only PRDs with no production entries can be cancelled.`],
  [/^permission denied for (table|relation|sequence|view|function)\b/i, () => PERMISSION_TEXT],
  // an RLS refusal (e.g. a write the user's role may not make) reads the same way
  [/violates row-level security policy/i, () => PERMISSION_TEXT],
  [/^duplicate key value violates unique constraint/i, () => 'This record already exists (a value that must be unique is already used).'],
  [/^(Failed to fetch|NetworkError|Load failed|TypeError: Failed to fetch)/i, () => "Can't reach the server -- check your connection and try again."],
  [/^Invalid login credentials$/i, () => 'Invalid username or password'],
  [/^invalid input syntax for type/i, () => 'Please enter a valid number.'],
  [/out of range for type (integer|smallint|bigint|numeric)/i, () => 'That number is too large.'],
  [/violates foreign key constraint/i, () => "This record is used elsewhere (e.g. in orders, batches or routes) and can't be deleted."],
]

/** Friendly text for a known raw message; unknown messages are returned as is. */
export function friendlyDbMessage(text) {
  const raw = String(text ?? '')
  for (const [re, make] of FRIENDLY) {
    const m = raw.match(re)
    if (m) return make(m)
  }
  return raw
}

/** True when the database refused a quantity over its limit (036 guards, 031/033 jobwork). */
export const isQtyLimitError = (error) => error?.code === '23514'

/** True when PostgREST reports a column that doesn't exist (schema drift). */
export function isMissingColumnError(error) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''}`
  return error?.code === '42703' || error?.code === 'PGRST204' || /column .*does not exist|could not find the .* column/i.test(text)
}

// Column names in unique constraints -> the label users see on the forms.
const UNIQUE_LABELS = {
  code: 'Code',
  part_no: 'Part No',
  name: 'Name',
  employee_code: 'Employee Code',
  'reason_type, reason': 'Reason',
  'product_id, step_no': 'Step No',
  process: 'Process',
  // whole-message entries: (values) => text
  'product_id, machine_id': () => 'This product already has a cycle time on this machine -- edit that one instead.',
  'entry_date, shift_id, machine_id, product_id': () => 'This machine already has a row for this product on this date and shift.',
  'entry_date, shift_id, machine_id, product_id, step_no': () => 'This machine already has a row for this product and step on this date and shift.',
  'customer_id, product_id, month': () => 'This customer already has a schedule for this product and month -- edit that one instead.',
}

/** "Part No PART-001 already exists." from a 23505's details
 * ('Key (part_no)=(PART-001) already exists.'); null when it can't be parsed. */
export function uniqueViolationMessage(details) {
  const m = String(details ?? '').match(/^Key \((.+?)\)=\((.+?)\) already exists/)
  if (!m) return null
  const [, cols, value] = m
  const label = UNIQUE_LABELS[cols] ?? cols.replace(/_/g, ' ')
  if (typeof label === 'function') return label(value)
  // composite keys: show only the last value (e.g. the reason text, the step no)
  const shown = cols.includes(',') ? value.split(',').pop().trim() : value
  return `${label} ${shown} already exists.`
}
