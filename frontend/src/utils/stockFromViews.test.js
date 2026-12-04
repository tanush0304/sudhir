import { describe, it, expect } from 'vitest'
import {
  stageStockMap,
  availableAtStepFromView,
  dcTotalsFromView,
  withoutReceipt,
  lotAlertsFromView,
  firstProductionMap,
  fiReceiptSources,
  fiInHouseMap,
  fgTotalsFromViews,
} from './stockFromViews'

describe('stage stock from v_stage_stock', () => {
  const map = stageStockMap([
    { product_id: 'p1', step_no: 1, available: null },
    { product_id: 'p1', step_no: 2, available: 300 },
    { product_id: 'p1', step_no: 3, available: -5 },
  ])
  it('available at a step; null = no limit or not on the route', () => {
    expect(availableAtStepFromView(map, 'p1', 1)).toBeNull()
    expect(availableAtStepFromView(map, 'p1', '2')).toBe(300)
    expect(availableAtStepFromView(map, 'p9', 2)).toBeNull()
    expect(availableAtStepFromView(map, 'p1', 3)).toBe(-5)
  })
  it('the DC being edited is added back at its own product + step only', () => {
    expect(availableAtStepFromView(map, 'p1', 2, { product_id: 'p1', step_no: 2, qty: 120 })).toBe(420)
    expect(availableAtStepFromView(map, 'p1', 2, { product_id: 'p1', step_no: 3, qty: 120 })).toBe(300)
  })
})

describe('DC pending from v_dc_pending', () => {
  const totals = dcTotalsFromView([{ dispatch_id: 'd1', received: 50, vendor_rejected: 5 }])
  it('totals per DC and the edited receipt left out', () => {
    expect(totals.get('d1')).toEqual({ received: 50, rejected: 5 })
    expect(withoutReceipt(totals, { dispatch_id: 'd1', received_qty: 20, vendor_reject_qty: 5 }).get('d1')).toEqual({ received: 30, rejected: 0 })
    expect(withoutReceipt(totals, null)).toBe(totals)
    expect(totals.get('d1')).toEqual({ received: 50, rejected: 5 }) // not mutated
  })
})

describe('lot alerts, first production', () => {
  it('maps rows to products', () => {
    const p1 = { id: 'p1', part_no: 'A' }
    expect(lotAlertsFromView([{ product_id: 'p1', step_no: 2, operation: 'Plating', available: '1200' }, { product_id: 'gone' }], new Map([['p1', p1]]))).toEqual([
      { product: p1, step: { step_no: 2, operation: 'Plating' }, available: 1200 },
    ])
    expect(firstProductionMap([{ product_id: 'p1', first_entry_date: '2026-11-01' }]).get('p1')).toBe('2026-11-01')
  })
})

describe('final inspection from views', () => {
  const receiptsById = new Map([['r1', { id: 'r1', dispatch_id: 'd1', receipt_date: '2026-11-01' }], ['r2', { id: 'r2', dispatch_id: 'd1', receipt_date: '2026-11-05' }]])
  const dispatchesById = new Map([['d1', { id: 'd1', dc_no: 'DC-1' }]])
  it('receipts with qty left for the product, newest first', () => {
    const rows = [
      { receipt_id: 'r1', dispatch_id: 'd1', product_id: 'p1', available: 10 },
      { receipt_id: 'r2', dispatch_id: 'd1', product_id: 'p1', available: 5 },
      { receipt_id: 'r3', dispatch_id: 'd1', product_id: 'p1', available: 0 },
      { receipt_id: 'r4', dispatch_id: 'd1', product_id: 'p2', available: 9 },
    ]
    expect(fiReceiptSources(rows, 'p1', receiptsById, dispatchesById).map((s) => [s.receipt.id, s.available])).toEqual([['r2', 5], ['r1', 10]])
    expect(fiReceiptSources(rows, '', receiptsById, dispatchesById)).toEqual([])
  })
  it('in-house available per product', () => {
    expect(fiInHouseMap([{ product_id: 'p2', available: 480 }]).get('p2')).toBe(480)
  })
})

describe('FG totals from views', () => {
  it('builds the invoiceRules fi / inv shapes', () => {
    const { fi, inv } = fgTotalsFromViews(
      [{ product_id: 'p1', fi_ok: 150, invoiced: 20 }],
      [{ receipt_id: 'r1', fi_ok: 50, invoiced: 20, first_fi_date: '2026-11-02' }]
    )
    expect(fi.byProduct.get('p1')).toBe(150)
    expect(inv.byProduct.get('p1')).toBe(20)
    expect(fi.byReceipt.get('r1')).toBe(50)
    expect(inv.byReceipt.get('r1')).toBe(20)
    expect(fi.firstFiByReceipt.get('r1')).toBe('2026-11-02')
  })
})
