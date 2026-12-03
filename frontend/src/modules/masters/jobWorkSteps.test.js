import { describe, expect, it } from 'vitest'
import { nextStepNo, jobWorkStepError } from './jobWorkSteps'

describe('job work steps', () => {
  it('numbers the next step after the highest', () => {
    expect(nextStepNo([])).toBe(1)
    expect(nextStepNo([{ step_no: 1 }, { step_no: 3 }])).toBe(4)
  })
  it('validates step no, process and duplicates', () => {
    expect(jobWorkStepError({ step_no: '0', process: 'Plating' })).toMatch(/greater than 0/)
    expect(jobWorkStepError({ step_no: '1.5', process: 'Plating' })).toMatch(/whole number/)
    expect(jobWorkStepError({ step_no: '1', process: '  ' })).toBe('Process is required.')
    expect(jobWorkStepError({ step_no: '2', process: 'HT' }, [{ step_no: 2 }])).toMatch(/already exists/)
    expect(jobWorkStepError({ step_no: '2', process: 'HT' }, [{ step_no: 1 }])).toBeNull()
  })
})
