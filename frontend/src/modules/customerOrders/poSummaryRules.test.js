import { describe, expect, it } from 'vitest'
import { monthStart, monthLabel, dispatchedByMonth, poStatus, poSummary, duplicateSchedule, productsForCustomer, filterSchedules } from './poSummaryRules'
import { dbErrorMessage } from '../../utils/dbErrors'
import { processOptions } from '../masters/JobWorkStepsSection'

const TODAY = new Date(2026, 11, 3) // 3 Dec 2026
const sched = (over) => ({ id: 's', customer_id: 'c1', product_id: 'p1', month: '2026-12-01', scheduled_qty: 1000, ...over })

describe('months', () => {
  it('month start from a date string, month string or Date', () => {
    expect(monthStart('2026-12-17')).toBe('2026-12-01')
    expect(monthStart('2026-12')).toBe('2026-12-01')
    expect(monthStart(TODAY)).toBe('2026-12-01')
    expect(monthStart('')).toBe('')
  })
  it('readable label', () => {
    expect(monthLabel('2026-12-01')).toMatch(/Dec.*2026/)
  })
})

describe('status', () => {
  it('Completed when balance <= 0 (even over-dispatched)', () => {
    expect(poStatus(0, '2026-11-01', TODAY)).toBe('Completed')
    expect(poStatus(-5, '2026-12-01', TODAY)).toBe('Completed')
  })
  it('Behind once the month is over with balance left', () => {
    expect(poStatus(10, '2026-11-01', TODAY)).toBe('Behind')
  })
  it('On track during the month and for future months', () => {
    expect(poStatus(10, '2026-12-01', TODAY)).toBe('On track')
    expect(poStatus(10, '2027-01-01', TODAY)).toBe('On track')
  })
})

describe('PO summary', () => {
  it('dispatched is 0 until invoices exist', () => {
    const [row] = poSummary([sched()], { today: TODAY })
    expect(row).toMatchObject({ scheduled: 1000, dispatched: 0, balance: 1000, status: 'On track' })
  })
  it('plugs in dispatched lines by customer + product + month', () => {
    const dispatched = dispatchedByMonth([
      { customer_id: 'c1', product_id: 'p1', date: '2026-11-05', qty: 600 },
      { customer_id: 'c1', product_id: 'p1', date: '2026-11-28', qty: 400 },
      { customer_id: 'c1', product_id: 'p1', date: '2026-12-02', qty: 50 },
      { customer_id: 'c2', product_id: 'p1', date: '2026-11-05', qty: 999 },
    ])
    const rows = poSummary([sched({ id: 'a', month: '2026-11-01' }), sched({ id: 'b' }), sched({ id: 'c', month: '2026-10-01', scheduled_qty: 10 })], { dispatched, today: TODAY })
    expect(rows.map((r) => [r.id, r.dispatched, r.balance, r.status])).toEqual([
      ['b', 50, 950, 'On track'],
      ['a', 1000, 0, 'Completed'],
      ['c', 0, 10, 'Behind'],
    ])
  })
})

describe('schedule rules', () => {
  const records = [sched({ id: 'x' })]
  it('duplicate = same customer + product + month as another row', () => {
    expect(duplicateSchedule(sched({ id: null }), records)).toBe(true)
    expect(duplicateSchedule(sched({ id: null, month: '2027-01-01' }), records)).toBe(false)
    expect(duplicateSchedule(sched({ id: 'x' }), records)).toBe(false) // editing itself
  })
  it("product list = that customer's active products (+ the current one)", () => {
    const products = [
      { id: 'p1', customer_id: 'c1' },
      { id: 'p2', customer_id: 'c1', is_active: false },
      { id: 'p3', customer_id: 'c2' },
    ]
    expect(productsForCustomer(products, 'c1').map((p) => p.id)).toEqual(['p1'])
    expect(productsForCustomer(products, 'c1', 'p2').map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(productsForCustomer(products, '')).toEqual([])
  })
  it('filters by customer and month', () => {
    const rows = [sched({ id: 'a' }), sched({ id: 'b', customer_id: 'c2' }), sched({ id: 'c', month: '2026-11-01' })]
    expect(filterSchedules(rows, { customerId: 'c1' }).map((r) => r.id)).toEqual(['a', 'c'])
    expect(filterSchedules(rows, { month: '2026-12' }).map((r) => r.id)).toEqual(['a', 'b'])
  })
  it('the DB duplicate error reads as a sentence', () => {
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key', details: 'Key (customer_id, product_id, month)=(c1, p1, 2026-12-01) already exists.' }))
      .toBe('This customer already has a schedule for this product and month -- edit that one instead.')
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key', details: 'Key (process)=(Plating) already exists.' })).toBe('Process Plating already exists.')
  })
})

describe('job-work step process dropdown', () => {
  it('lists active Job Work Master processes, keeping an old value visible', () => {
    expect(processOptions(['Plating', 'Heat treatment'], 'Plating').map((o) => o.value)).toEqual(['Plating', 'Heat treatment'])
    expect(processOptions(['Plating'], 'Blackening')[0]).toEqual({ value: 'Blackening', label: 'Blackening (not in Job Work Master)' })
  })
})
