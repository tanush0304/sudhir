import { describe, it, expect, vi, beforeEach } from 'vitest'

// Fake PostgREST: each view holds `rows`; range(a, b) returns at most 1000
// rows (like the real server cap), so a single request would be truncated.
const db = vi.hoisted(() => ({ rows: {}, calls: [] }))
vi.mock('../../lib/supabaseClient', () => {
  const builder = (view) => {
    const filters = []
    const order = []
    const b = {
      select: () => b,
      eq: (c, v) => (filters.push((r) => r[c] === v), b),
      gte: (c, v) => (filters.push((r) => r[c] >= v), b),
      lte: (c, v) => (filters.push((r) => r[c] <= v), b),
      gt: (c, v) => (filters.push((r) => r[c] > v), b),
      order: (c) => (order.push(c), b),
      range: async (from, to) => {
        db.calls.push({ view, from, to, order: [...order] })
        const all = (db.rows[view] ?? []).filter((r) => filters.every((f) => f(r)))
        return { data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }
      },
    }
    return b
  }
  return { supabase: { from: (view) => builder(view) } }
})

import { readView, listReportRows, VIEW_KEYS } from './views'
import { kpis } from '../../modules/dashboard/dashboardRules'

const day = (i) => `2026-11-${String((i % 28) + 1).padStart(2, '0')}`

beforeEach(() => {
  db.rows = {}
  db.calls = []
})

describe('view reads page through every row', () => {
  it('reads 2,500 rows in three pages, ordered by the view key', async () => {
    db.rows.v_stage_stock = Array.from({ length: 2500 }, (_, i) => ({ product_id: `p${i}`, step_no: 1, available: 1 }))
    const rows = await readView('v_stage_stock')
    expect(rows).toHaveLength(2500)
    expect(db.calls.map((c) => c.from)).toEqual([0, 1000, 2000])
    expect(db.calls[0].order).toEqual(VIEW_KEYS.v_stage_stock)
  })

  it('dashboard totals are correct past 1,000 rows (not one truncated page)', async () => {
    const n = 2345
    db.rows.v_internal_quality = Array.from({ length: n }, (_, i) => ({ day: day(i), customer_id: 'c1', product_id: 'p1', source: 'MACHINE', machine_id: 'm1', step_no: 1, taken_in: 10, started: 10, rejected: 1 }))
    db.rows.v_fi_quality = Array.from({ length: 1500 }, (_, i) => ({ day: day(i), customer_id: 'c1', product_id: 'p1', inspected: 2, rejected: 1 }))
    db.rows.v_customer_quality = Array.from({ length: 1001 }, (_, i) => ({ day: day(i), customer_id: 'c1', product_id: 'p1', invoiced: 1, complained: i === 0 ? 1 : 0 }))
    db.rows.v_downtime = Array.from({ length: 1200 }, (_, i) => ({ day: day(i), customer_id: 'c1', product_id: 'p1', machine_id: 'm1', downtime_min: 1 }))
    const data = await listReportRows({ from: '2026-11-01', to: '2026-11-30', customerId: 'c1', productId: '' })
    const k = kpis(data)
    expect(k.produced).toBe(n * 10)
    expect(k.rejected).toBe(n)
    expect(k.internalPpm).toBe(100000)
    expect(k.inspected).toBe(3000)
    expect(k.invoiced).toBe(1001)
    expect(k.customerPpm).toBe(Math.round((1 / 1001) * 1e6))
    expect(k.downtimeMin).toBe(1200)
  })

  it('applies the date / customer filters in the query', async () => {
    db.rows.v_fi_quality = [
      { day: '2026-10-31', customer_id: 'c1', product_id: 'p1', inspected: 5 },
      { day: '2026-11-01', customer_id: 'c1', product_id: 'p1', inspected: 7 },
      { day: '2026-11-02', customer_id: 'c2', product_id: 'p1', inspected: 9 },
    ]
    const data = await listReportRows({ from: '2026-11-01', to: '2026-11-30', customerId: 'c1', productId: '' })
    expect(data.fi.map((r) => r.inspected)).toEqual([7])
  })

  it('rejects an unknown view', () => {
    expect(() => readView('nope')).toThrow(/Unknown view/)
  })
})
