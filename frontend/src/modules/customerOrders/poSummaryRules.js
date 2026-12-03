// Pure rules for Customer Orders ("customer schedules", sql/001_init.sql):
// one row per customer + product + month (month = first day, YYYY-MM-01).

/** 'YYYY-MM-01' for a date string or Date (local calendar). */
export function monthStart(value) {
  if (!value) return ''
  if (typeof value === 'string') return `${value.slice(0, 7)}-01`
  const p = (n) => String(n).padStart(2, '0')
  return `${value.getFullYear()}-${p(value.getMonth() + 1)}-01`
}

/** "Dec 2026" for 'YYYY-MM-01'. */
export function monthLabel(month) {
  if (!month) return ''
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' })
}

const key = (customerId, productId, month) => `${customerId}|${productId}|${monthStart(month)}`

/**
 * Dispatched qty per customer + product + month.
 * `lines`: [{ customer_id, product_id, date, qty }] -- e.g. invoice items with
 * their invoice's customer and date. Invoices aren't built yet, so callers
 * pass [] today and every month shows 0 dispatched.
 */
export function dispatchedByMonth(lines = []) {
  const totals = new Map()
  for (const l of lines) {
    const k = key(l.customer_id, l.product_id, l.date)
    totals.set(k, (totals.get(k) ?? 0) + (Number(l.qty) || 0))
  }
  return totals
}

/**
 * Status of one month's schedule:
 *   Completed  balance <= 0
 *   Behind     the month is over (today is in a later month) and balance > 0
 *   On track   otherwise
 */
export function poStatus(balance, month, today) {
  if (balance <= 0) return 'Completed'
  return monthStart(today) > monthStart(month) ? 'Behind' : 'On track'
}

/**
 * PO Summary rows: one per customer + product + month that has a schedule.
 * scheduled = the schedule's qty, dispatched from `dispatched` (dispatchedByMonth),
 * balance = scheduled - dispatched. Sorted by month (newest first), then customer, part.
 */
export function poSummary(schedules, { dispatched = new Map(), today = new Date() } = {}) {
  return schedules
    .map((s) => {
      const scheduled = Number(s.scheduled_qty) || 0
      const done = dispatched.get(key(s.customer_id, s.product_id, s.month)) ?? 0
      const balance = scheduled - done
      return {
        ...s,
        month: monthStart(s.month),
        month_label: monthLabel(monthStart(s.month)),
        scheduled,
        dispatched: done,
        balance,
        status: poStatus(balance, s.month, today),
      }
    })
    .sort((a, b) => b.month.localeCompare(a.month) || String(a.customer_label ?? '').localeCompare(String(b.customer_label ?? '')) || String(a.product_label ?? '').localeCompare(String(b.product_label ?? '')))
}

/** Duplicate check before save: same customer + product + month as another schedule. */
export function duplicateSchedule(form, records) {
  const k = key(form.customer_id, form.product_id, form.month)
  return records.some((r) => r.id !== form.id && key(r.customer_id, r.product_id, r.month) === k)
}

/** Products a customer can be scheduled for: that customer's products (active,
 * plus the current value so an existing schedule still shows its product). */
export function productsForCustomer(products, customerId, currentProductId = '') {
  if (!customerId) return []
  return products.filter((p) => p.customer_id === customerId && (p.is_active !== false || p.id === currentProductId))
}

/** List filter: customer and/or month ('YYYY-MM' or 'YYYY-MM-01'). */
export function filterSchedules(rows, { customerId = '', month = '' }) {
  const m = month ? monthStart(month) : ''
  return rows.filter((r) => (!customerId || r.customer_id === customerId) && (!m || monthStart(r.month) === m))
}
