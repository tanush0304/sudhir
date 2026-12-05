import { describe, it, expect } from 'vitest'
import { routeStepError, routeStepPayload } from './routeRules'

const jw = { step_no: 1, step_type: 'JOBWORK', operation: 'Plating' }
describe('job work lead time on a route step (sql/017)', () => {
  it('saved only on JOBWORK steps, blank = null', () => {
    expect(routeStepPayload({ ...jw, lead_time_days: '7' }).lead_time_days).toBe(7)
    expect(routeStepPayload({ ...jw, lead_time_days: '' }).lead_time_days).toBeNull()
    expect(routeStepPayload({ ...jw, step_type: 'MACHINE', lead_time_days: '7' }).lead_time_days).toBeNull()
  })
  it('whole days 0..365', () => {
    expect(routeStepError({ ...jw, lead_time_days: '0' })).toBeNull()
    expect(routeStepError({ ...jw, lead_time_days: '1.5' })).toMatch(/whole number of days/)
    expect(routeStepError({ ...jw, lead_time_days: '-1' })).toMatch(/whole number of days/)
    expect(routeStepError({ ...jw, lead_time_days: '400' })).toMatch(/whole number of days/)
  })
})
