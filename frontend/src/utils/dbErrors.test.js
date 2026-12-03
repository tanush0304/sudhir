import { describe, expect, it } from 'vitest'
import { dbErrorMessage, isQtyLimitError, friendlyDbMessage } from './dbErrors'

// The 036 guard messages, one per screen / save path (text as the DB raises it).
const DB_REFUSALS = {
  'RM Issue': 'Quantity issued (60) is more than the current stock of TEST-RM01 (50)',
  'RM Receipt edit': 'Quantity received can be lowered to at least 40 -- the rest of TEST-RM01 has already been issued',
  'WIP Receipt': 'WIP receipt qty (12) is more than the quantity available to receive from this stage (10)',
  'WIP Receipt edit': 'WIP receipt qty can be lowered to at least 3 -- the rest has already been issued from WIP',
  'WIP Issue': 'WIP issue qty (9) is more than the WIP balance of this stage (5)',
  'FG Receipt': 'FG receipt qty (5) is more than the quantity that can be received (2): 2 by production (last stage accepted - FG received), 1512 by order (order qty - FG received)',
  'FG Receipt edit': 'FG receipt qty can be lowered to at least 2 -- the rest has already been dispatched',
  'FG Dispatch (stock)': 'Dispatch qty (3) is more than the FG stock of PRD-018 (2)',
  'FG Dispatch (order)': 'Dispatch qty (20) is more than the remaining order quantity (10)',
  'Production log start': 'Planned qty (40) is more than the quantity available for this stage (30)',
}

describe('DB quantity refusals (036) are shown as the DB wrote them', () => {
  it.each(Object.entries(DB_REFUSALS))('%s', (_screen, message) => {
    const error = { code: '23514', message }
    expect(isQtyLimitError(error)).toBe(true)
    expect(dbErrorMessage(error)).toBe(message)
  })

  it('a bare permission error is translated; others pass through; empty -> fallback', () => {
    expect(dbErrorMessage({ code: '42501', message: 'permission denied for table wip transactions' })).toBe('You do not have permission to make this change.')
    expect(dbErrorMessage({ code: '42501', message: 'Only a supervisor or admin can edit a stock transaction' })).toBe('Only a supervisor or admin can edit a stock transaction')
    expect(dbErrorMessage(new Error('network down'))).toBe('network down')
    expect(dbErrorMessage({}, 'Could not save the receipt.')).toBe('Could not save the receipt.')
    expect(isQtyLimitError({ code: '42501' })).toBe(false)
  })
})


describe('friendlyDbMessage', () => {
  it('PRD cancel refusal -> plain text with that PRD number', () => {
    expect(friendlyDbMessage('PRD PRD-009 has started (2 row(s) in "production logs") and cannot be cancelled'))
      .toBe("PRD-009 can't be cancelled: production has already started on it. Only PRDs with no production entries can be cancelled.")
    expect(friendlyDbMessage('PRD-009 has started (3 row(s) in "production logs") and cannot be cancelled'))
      .toBe("PRD-009 can't be cancelled: production has already started on it. Only PRDs with no production entries can be cancelled.")
  })
  it('raw permission / duplicate key / network / login messages', () => {
    expect(friendlyDbMessage('permission denied for table "customer orders"')).toBe('You do not have permission to make this change.')
    // RLS refusal (e.g. an operator write to a master)
    expect(friendlyDbMessage('new row violates row-level security policy for table "customers master"')).toBe('You do not have permission to make this change.')
    expect(dbErrorMessage({ code: '42501', message: 'new row violates row-level security policy for table "quality master"' })).toBe('You do not have permission to make this change.')
    expect(friendlyDbMessage('duplicate key value violates unique constraint "customers_pkey"')).toBe('This record already exists (a value that must be unique is already used).')
    expect(friendlyDbMessage('Failed to fetch')).toBe("Can't reach the server -- check your connection and try again.")
    expect(friendlyDbMessage('Invalid login credentials')).toBe('Invalid username or password')
  })
  it('unknown and guard messages pass through unchanged', () => {
    const guard = 'Quantity issued (60) is more than the current stock of TEST-RM01 (50)'
    expect(friendlyDbMessage(guard)).toBe(guard)
    expect(friendlyDbMessage('')).toBe('')
    expect(dbErrorMessage({ message: 'PRD-012 has started (1 row(s) in "production logs") and cannot be cancelled' })).toMatch(/^PRD-012 can't be cancelled/)
  })
})

describe('unique violations (23505) name the field and value', () => {
  it.each([
    ['Key (part_no)=(PART-001) already exists.', 'Part No PART-001 already exists.'],
    ['Key (code)=(CUST-A) already exists.', 'Code CUST-A already exists.'],
    ['Key (reason_type, reason)=(REJECTION, Damage) already exists.', 'Reason Damage already exists.'],
    ['Key (product_id, step_no)=(9f1c, 2) already exists.', 'Step No 2 already exists.'],
  ])('%s', (details, expected) => {
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "x"', details })).toBe(expected)
  })
  it('falls back to the generic text when details are missing', () => {
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "x"' })).toMatch(/already exists/)
  })
})

describe('cycle time master duplicate (product + machine)', () => {
  it('reads as a sentence', () => {
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key', details: 'Key (product_id, machine_id)=(p1, m1) already exists.' }))
      .toBe('This product already has a cycle time on this machine -- edit that one instead.')
  })
})
