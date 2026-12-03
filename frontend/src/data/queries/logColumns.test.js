import { describe, it, expect, vi } from 'vitest'

// Insert / update read the row back; without step_no the saved row lost its
// step on screen and the next Save all was blocked ("Step is required").
const selects = []
const chain = {
  insert: () => chain,
  update: () => chain,
  eq: () => chain,
  select: (cols) => {
    selects.push(cols)
    return chain
  },
  single: async () => ({ data: {}, error: null }),
}
vi.mock('../../lib/supabaseClient', () => ({ supabase: { from: () => chain } }))

import { insertLog, updateLog } from './productionLogs'
import { insertManualOp, updateManualOp } from './manualOperationLogs'

describe('log queries read step_no back', () => {
  it.each([
    ['insertLog', () => insertLog({}, 'u')],
    ['updateLog', () => updateLog('id', {})],
    ['insertManualOp', () => insertManualOp({}, 'u')],
    ['updateManualOp', () => updateManualOp('id', {})],
  ])('%s', async (_, call) => {
    selects.length = 0
    await call()
    expect(selects[0]).toMatch(/\bstep_no\b/)
  })
})
