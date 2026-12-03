import { describe, expect, it } from 'vitest'
import { emptyOpRow, opRowFromLog, buildOpRows, isOpRowEmpty, opRowErrors, checkOpRows, toOpPayload, opsSummary } from './manualOpsRules'

const row = (over = {}) => ({ ...emptyOpRow(), employee_id: 'e1', product_id: 'p1', operation_id: 'o1', qty_done: '100', ...over })

describe('rows', () => {
  it('saved rows load as strings; no saved rows = one empty row', () => {
    const r = opRowFromLog({ id: 'x', employee_id: 'e1', product_id: 'p1', operation_id: 'o1', qty_done: 5, rejected_qty: 0, hours: 1.5, remarks: null })
    expect(r).toMatchObject({ id: 'x', qty_done: '5', rejected_qty: '0', hours: '1.5', remarks: '', rejection_reason_id: '' })
    expect(buildOpRows([])).toHaveLength(1)
    expect(buildOpRows([{ id: 'a' }, { id: 'b' }]).map((x) => x.id)).toEqual(['a', 'b'])
  })
  it('empty = new row with nothing typed; saved rows never empty', () => {
    expect(isOpRowEmpty(emptyOpRow())).toBe(true)
    expect(isOpRowEmpty({ ...emptyOpRow(), remarks: 'x' })).toBe(false)
    expect(isOpRowEmpty({ ...emptyOpRow(), id: 'x' })).toBe(false)
  })
})

describe('errors', () => {
  it('a valid row has none', () => {
    expect(opRowErrors(row())).toEqual([])
  })
  it('employee, part and operation required', () => {
    expect(opRowErrors({ ...emptyOpRow(), qty_done: '1' })).toEqual(['Employee is required.', 'Part No is required.', 'Operation is required.'])
  })
  it('whole non-negative quantities', () => {
    expect(opRowErrors(row({ qty_done: '-1' }))).toContain('Qty done must be a whole number, 0 or more.')
    expect(opRowErrors(row({ rejected_qty: '1.5' }))).toContain('Rejected must be a whole number, 0 or more.')
  })
  it('reason required only when rejected > 0', () => {
    expect(opRowErrors(row({ rejected_qty: '2' }))).toContain('Rejection reason is required when rejected > 0.')
    expect(opRowErrors(row({ rejected_qty: '2', rejection_reason_id: 'r1' }))).toEqual([])
    expect(opRowErrors(row({ rejected_qty: '0' }))).toEqual([])
  })
  it('hours optional, 0-24, one decimal', () => {
    expect(opRowErrors(row({ hours: '25' }))).toContain('Hours must be between 0 and 24.')
    expect(opRowErrors(row({ hours: '1.25' }))).toContain('Hours can have at most one decimal (e.g. 1.5).')
    expect(opRowErrors(row({ hours: '7.5' }))).toEqual([])
  })
  it('checkOpRows skips empty rows', () => {
    const checked = checkOpRows([emptyOpRow(), row(), { ...emptyOpRow(), qty_done: '3' }])
    expect(checked).toHaveLength(2)
    expect(checked[0].errors).toEqual([])
    expect(checked[1].errors.length).toBeGreaterThan(0)
  })
})

describe('payload and summary', () => {
  it('types numbers, blanks -> null / 0; reason dropped when nothing rejected', () => {
    expect(toOpPayload(row({ remarks: ' ok ', rejection_reason_id: 'r1' }), '2026-12-03', 's1')).toEqual({
      entry_date: '2026-12-03', shift_id: 's1', employee_id: 'e1', product_id: 'p1', operation_id: 'o1',
      qty_done: 100, rejected_qty: 0, rejection_reason_id: null, hours: null, remarks: 'ok', step_no: null,
    })
    expect(toOpPayload(row({ rejected_qty: '3', rejection_reason_id: 'r1', hours: '2.5' }), 'd', 's')).toMatchObject({ rejected_qty: 3, rejection_reason_id: 'r1', hours: 2.5 })
  })
  it('totals and per-operation split', () => {
    const names = { o1: 'Deburring', o2: 'Marking' }
    const s = opsSummary([row({ qty_done: '100', rejected_qty: '2' }), row({ operation_id: 'o2', qty_done: '50' }), row({ qty_done: '30', rejected_qty: '1' }), emptyOpRow()], (id) => names[id])
    expect(s.qtyDone).toBe(180)
    expect(s.rejected).toBe(3)
    expect(s.byOperation).toEqual([
      { operation_id: 'o1', name: 'Deburring', qtyDone: 130, rejected: 3 },
      { operation_id: 'o2', name: 'Marking', qtyDone: 50, rejected: 0 },
    ])
  })
})

describe('route step', () => {
  const routes = new Map([['p1', [{ step_no: 1, step_type: 'MACHINE', operation: 'Turning' }, { step_no: 2, step_type: 'MANUAL', operation: 'Deburring' }]]])
  it('step required and must be a manual step when the route has some', () => {
    expect(checkOpRows([row()], { routes })[0].errors).toContain('Step is required (this product has manual steps on its route).')
    expect(checkOpRows([row({ step_no: '1' })], { routes })[0].errors).toContain("Pick one of this product's manual steps.")
    expect(checkOpRows([row({ step_no: '2' })], { routes })[0].errors).toEqual([])
  })
  it('old rows without a step get the suggested one', () => {
    expect(buildOpRows([{ id: 'a', product_id: 'p1', step_no: null }], () => '2')[0].step_no).toBe('2')
  })
})
