import { describe, it, expect } from 'vitest'
import { isOverdue, daysOverdue, overdueFirst } from './jobWorkRules'

describe('overdue at vendor (sql/017)', () => {
  it('days out MORE than lead time, with pending', () => {
    expect(isOverdue({ pending: 5, age_days: 8, lead_time_days: 7 })).toBe(true)
    expect(isOverdue({ pending: 5, age_days: 7, lead_time_days: 7 })).toBe(false)
    expect(isOverdue({ pending: 0, age_days: 30, lead_time_days: 7 })).toBe(false)
    expect(isOverdue({ pending: 5, age_days: 30, lead_time_days: null })).toBe(false)
    expect(isOverdue({ pending: 5, age_days: 30, lead_time_days: '' })).toBe(false)
    expect(isOverdue({ pending: 5, days_at_vendor: 3, lead_time_days: 0 })).toBe(true)
    expect(daysOverdue({ pending: 5, age_days: 10, lead_time_days: 7 })).toBe(3)
    expect(daysOverdue({ pending: 5, age_days: 5, lead_time_days: 7 })).toBe(0)
  })
  it('sorts overdue first, then oldest', () => {
    const rows = [
      { dc_no: 'A', pending: 1, age_days: 40, lead_time_days: null },
      { dc_no: 'B', pending: 1, age_days: 9, lead_time_days: 7 },
      { dc_no: 'C', pending: 1, age_days: 20, lead_time_days: 10 },
      { dc_no: 'D', pending: 1, age_days: 50, lead_time_days: 60 },
    ]
    expect([...rows].sort(overdueFirst).map((r) => r.dc_no)).toEqual(['C', 'B', 'D', 'A'])
  })
})
