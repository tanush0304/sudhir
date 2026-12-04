import { describe, it, expect } from 'vitest'
import { reorderRows, nextDocNo, qtyError, stockMap, lowStockRows, checkReceipt, checkIssue, toReceiptPayload, toIssuePayload, filterMovements, rawMaterialError, checkSupplierLinks, swatchColour, RM_TYPES } from './rmRules'

const materialsById = new Map([
  ['rm1', { id: 'rm1', rm_code: 'EN8-D50', uom: 'Kg', is_active: true }],
  ['rm2', { id: 'rm2', rm_code: 'OLD-1', uom: 'Kg', is_active: false }],
])
const suppliersById = new Map([
  ['s1', { id: 's1', code: 'SUP-1', is_active: true }],
  ['s2', { id: 's2', code: 'SUP-2', is_active: false }],
])
const stock = stockMap([{ raw_material_id: 'rm1', opening: '10', received: '100.5', issued: '60', balance: '50.5', min_stock: '20', below_min: false, is_active: true }])
const today = '2026-12-04'
const receipt = (p = {}) => ({ grn_no: 'GRN-0002', grn_date: '2026-12-01', supplier_id: 's1', raw_material_id: 'rm1', qty: '25', ...p })
const issue = (p = {}) => ({ issue_no: 'ISS-0002', issue_date: '2026-12-01', raw_material_id: 'rm1', qty: '50.5', ...p })
const rctx = { existingNos: new Set(['grn-0001']), materialsById, suppliersById, today }
const ictx = { existingNos: new Set(['iss-0001']), materialsById, stock, today }
const first = (errs) => errs[0]?.message

describe('nextDocNo', () => {
  it('follows the highest PREFIX-n (any case, other numbers ignored)', () => {
    expect(nextDocNo('GRN', [])).toBe('GRN-0001')
    expect(nextDocNo('GRN', ['GRN-0009', 'grn-0010', 'GRN-A1', 'X-99'])).toBe('GRN-0011')
    expect(nextDocNo('ISS', ['ISS-12345'])).toBe('ISS-12346')
  })
})

describe('qtyError', () => {
  it('> 0, at most 3 decimals', () => {
    expect(qtyError('')).toMatch(/required/)
    expect(qtyError('0')).toMatch(/greater than 0/)
    expect(qtyError('-1')).toBeTruthy()
    expect(qtyError('1.2345')).toMatch(/3 decimals/)
    expect(qtyError('1.234')).toBeNull()
    expect(qtyError('12')).toBeNull()
  })
})

describe('stock', () => {
  it('stockMap turns view strings into numbers', () => {
    expect(stock.get('rm1')).toMatchObject({ opening: 10, received: 100.5, issued: 60, balance: 50.5, min_stock: 20 })
  })
  it('lowStockRows: active, below min, biggest shortfall first', () => {
    const rows = lowStockRows([
      { raw_material_id: 'a', rm_code: 'A', balance: 40, min_stock: 50, below_min: true, is_active: true },
      { raw_material_id: 'b', rm_code: 'B', balance: 5, min_stock: 50.5, below_min: true, is_active: true },
      { raw_material_id: 'c', rm_code: 'C', balance: 0, min_stock: 10, below_min: true, is_active: false },
      { raw_material_id: 'd', rm_code: 'D', balance: 100, min_stock: 10, below_min: false, is_active: true },
    ])
    expect(rows.map((r) => [r.rm_code, r.shortfall])).toEqual([['B', 45.5], ['A', 10]])
  })
})

describe('checkReceipt', () => {
  it('a good GRN passes', () => expect(checkReceipt(receipt(), rctx)).toEqual([]))
  it('blocks', () => {
    expect(first(checkReceipt(receipt({ grn_no: ' ' }), rctx))).toBe('GRN No is required.')
    expect(first(checkReceipt(receipt({ grn_no: ' grn-0001 ' }), rctx))).toMatch(/already exists/)
    expect(first(checkReceipt(receipt({ grn_no: 'G'.repeat(31) }), rctx))).toMatch(/30 characters/)
    expect(first(checkReceipt(receipt({ grn_date: '2026-12-05' }), rctx))).toMatch(/future/)
    expect(first(checkReceipt(receipt({ grn_date: '' }), rctx))).toMatch(/Date is required/)
    expect(first(checkReceipt(receipt({ raw_material_id: '' }), rctx))).toMatch(/Raw material is required/)
    expect(first(checkReceipt(receipt({ raw_material_id: 'rm2' }), rctx))).toMatch(/inactive/)
    expect(first(checkReceipt(receipt({ qty: '0' }), rctx))).toMatch(/greater than 0/)
    expect(first(checkReceipt(receipt({ supplier_id: '' }), rctx))).toBe('Supplier is required.')
    expect(first(checkReceipt(receipt({ supplier_id: 's2' }), rctx))).toMatch(/supplier is inactive/)
  })
})

describe('checkIssue', () => {
  it('qty up to the balance passes (decimals exact)', () => {
    expect(checkIssue(issue(), ictx)).toEqual([])
  })
  it('qty above the balance is blocked with the stock', () => {
    expect(first(checkIssue(issue({ qty: '50.501' }), ictx))).toBe('Quantity issued (50.501) is more than the current stock of EN8-D50 (50.5 Kg).')
  })
  it('an RM with no stock row has 0', () => {
    const ctx = { ...ictx, materialsById: new Map([...materialsById, ['rm3', { id: 'rm3', rm_code: 'NEW', is_active: true }]]) }
    expect(first(checkIssue(issue({ raw_material_id: 'rm3', qty: '1' }), ctx))).toMatch(/current stock of NEW \(0\)/)
  })
  it('duplicate issue no', () => expect(first(checkIssue(issue({ issue_no: 'ISS-0001' }), ictx))).toMatch(/already exists/))
})

describe('payloads', () => {
  it('trims, blanks -> null, qty -> number', () => {
    expect(toReceiptPayload(receipt({ grn_no: ' GRN-0002 ', supplier_doc_no: ' ', heat_no: 'H-7 ', received_by: '', remarks: '' }))).toEqual({
      grn_no: 'GRN-0002', grn_date: '2026-12-01', supplier_id: 's1', supplier_doc_no: null, raw_material_id: 'rm1', qty: 25, heat_no: 'H-7', received_by: null, remarks: null,
    })
    expect(toIssuePayload(issue({ product_id: 'p1', machine_id: '', issued_by: 'e1', remarks: ' ok ' }))).toEqual({
      issue_no: 'ISS-0002', issue_date: '2026-12-01', raw_material_id: 'rm1', qty: 50.5, product_id: 'p1', machine_id: null, issued_by: 'e1', remarks: 'ok',
    })
  })
})

describe('filterMovements', () => {
  const rows = [
    { id: 1, grn_no: 'GRN-1', grn_date: '2026-11-01', raw_material_id: 'rm1', supplier_id: 's1', heat_no: 'H1' },
    { id: 2, grn_no: 'GRN-2', grn_date: '2026-12-01', raw_material_id: 'rm2', supplier_id: 's2', heat_no: 'H2' },
  ]
  const opts = { dateKey: 'grn_date', searchKeys: ['grn_no', 'heat_no'] }
  it('RM, supplier, date range, search', () => {
    expect(filterMovements(rows, { rawMaterialId: 'rm1' }, opts).map((r) => r.id)).toEqual([1])
    expect(filterMovements(rows, { supplierId: 's2' }, opts).map((r) => r.id)).toEqual([2])
    expect(filterMovements(rows, { from: '2026-11-15', to: '2026-12-31' }, opts).map((r) => r.id)).toEqual([2])
    expect(filterMovements(rows, { search: 'h1' }, opts).map((r) => r.id)).toEqual([1])
  })
})

describe('rawMaterialError (master)', () => {
  const records = [{ id: 'rm1', rm_code: 'EN8-D50', uom: 'Kg', has_movements: true }, { id: 'rm9', rm_code: 'NEW', uom: 'Kg', has_movements: false }]
  it('inner dia needs dia and must be smaller', () => {
    expect(rawMaterialError({ inner_dia_mm: '20', dia_mm: '' }, { mode: 'new', records })?.field).toBe('dia_mm')
    expect(rawMaterialError({ inner_dia_mm: '20', dia_mm: '20' }, { mode: 'new', records })?.field).toBe('inner_dia_mm')
    expect(rawMaterialError({ inner_dia_mm: '15', dia_mm: '20' }, { mode: 'new', records })).toBeNull()
  })
  it('stock figures: 3 decimals', () => {
    expect(rawMaterialError({ min_stock: '1.2345' }, { mode: 'new', records })?.field).toBe('min_stock')
  })
  it('UoM locked once the RM has receipts or issues', () => {
    expect(rawMaterialError({ id: 'rm1', uom: 'Nos' }, { mode: 'edit', records })?.error).toMatch(/UoM can't change/)
    expect(rawMaterialError({ id: 'rm1', uom: 'kg' }, { mode: 'edit', records })).toBeNull()
    expect(rawMaterialError({ id: 'rm9', uom: 'Nos' }, { mode: 'edit', records })).toBeNull()
  })
})

describe('checkSupplierLinks', () => {
  it('rows -> payload; blocks blank / duplicate supplier and bad numbers', () => {
    expect(checkSupplierLinks([{ supplier_id: 's1', price: '120.5', lead_time_days: '7' }, { supplier_id: 's2', price: '', lead_time_days: '' }])).toEqual({
      rows: [{ supplier_id: 's1', price: 120.5, lead_time_days: 7 }, { supplier_id: 's2', price: null, lead_time_days: null }],
    })
    expect(checkSupplierLinks([{ supplier_id: '' }]).error).toMatch(/pick a supplier/)
    expect(checkSupplierLinks([{ supplier_id: 's1' }, { supplier_id: 's1' }]).error).toMatch(/already listed/)
    expect(checkSupplierLinks([{ supplier_id: 's1', price: '-1' }]).error).toMatch(/Price/)
    expect(checkSupplierLinks([{ supplier_id: 's1', lead_time_days: '2.5' }]).error).toMatch(/whole number/)
  })
})

describe('options', () => {
  it('Round, Hexagonal, Tube first; swatches for the chart colours', () => {
    expect(RM_TYPES.slice(0, 3)).toEqual(['Round', 'Hexagonal', 'Tube'])
    expect(swatchColour(' Maroon ')).toBe('#7f1d1d')
    expect(swatchColour('Violet')).toBe('#cbd5e1')
  })
})

describe('reorderRows (RM Re-order Report)', () => {
  const stockRows = [
    { raw_material_id: 'a', rm_code: 'A', name: 'Alpha', balance: 400, min_stock: 500, below_min: true, is_active: true },
    { raw_material_id: 'b', rm_code: 'B', name: 'Beta', balance: 500, min_stock: 500, below_min: false, is_active: true }, // at minimum: not below
    { raw_material_id: 'c', rm_code: 'C', name: 'Gamma', balance: 10, min_stock: null, below_min: false, is_active: true },
    { raw_material_id: 'd', rm_code: 'D', name: 'Delta', balance: 0, min_stock: 50, below_min: true, is_active: false },
    { raw_material_id: 'e', rm_code: 'E', name: 'Eps', balance: 0.5, min_stock: 1000.25, below_min: true, is_active: true },
  ]
  const ids = (rows) => rows.map((r) => r.rm_code)
  it('default: active, strictly below minimum, biggest shortfall first', () => {
    const rows = reorderRows(stockRows)
    expect(ids(rows)).toEqual(['E', 'A'])
    expect(rows.map((r) => r.shortfall)).toEqual([999.75, 100])
  })
  it('all: status OK / No minimum, no shortfall', () => {
    const rows = reorderRows(stockRows, { belowOnly: false })
    expect(ids(rows)).toEqual(['E', 'A', 'B', 'C'])
    expect(rows.find((r) => r.rm_code === 'B')).toMatchObject({ status: 'OK', shortfall: null })
    expect(rows.find((r) => r.rm_code === 'C')).toMatchObject({ status: 'No minimum', shortfall: null })
  })
  it('include inactive + search', () => {
    expect(ids(reorderRows(stockRows, { includeInactive: true }))).toEqual(['E', 'A', 'D'])
    expect(ids(reorderRows(stockRows, { belowOnly: false, search: 'gam' }))).toEqual(['C'])
  })
})
