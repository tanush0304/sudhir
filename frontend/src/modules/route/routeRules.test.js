import { describe, expect, it } from 'vitest'
import { nextStepNo, routeStepError, routeStepPayload, operationOptions, swapPlan, suggestMachineStep, suggestManualStep, entryStepError } from './routeRules'

const route = [
  { id: 'a', step_no: 1, step_type: 'MACHINE', operation: 'Turning', default_machine_id: 'm1' },
  { id: 'b', step_no: 2, step_type: 'MACHINE', operation: 'Milling', default_machine_id: 'm2' },
  { id: 'c', step_no: 3, step_type: 'MANUAL', operation: 'Deburring' },
  { id: 'd', step_no: 4, step_type: 'MANUAL', operation: 'Marking' },
  { id: 'e', step_no: 5, step_type: 'JOBWORK', operation: 'Plating', default_vendor_id: 'v1' },
]

describe('route editing', () => {
  it('next step number', () => {
    expect(nextStepNo([])).toBe(1)
    expect(nextStepNo(route)).toBe(6)
  })
  it('validates step no, type, operation, duplicates', () => {
    expect(routeStepError({ step_no: '0', step_type: 'MACHINE', operation: 'x' })).toMatch(/greater than 0/)
    expect(routeStepError({ step_no: '1', step_type: '', operation: 'x' })).toBe('Pick a step type.')
    expect(routeStepError({ step_no: '1', step_type: 'MANUAL', operation: ' ' })).toBe('Operation is required.')
    expect(routeStepError({ step_no: '2', step_type: 'MANUAL', operation: 'x' }, route)).toMatch(/already exists/)
    expect(routeStepError({ step_no: '6', step_type: 'JOBWORK', operation: 'HT' }, route)).toBeNull()
  })
  it('payload keeps default machine only for MACHINE, vendor only for JOBWORK', () => {
    expect(routeStepPayload({ step_no: '2', step_type: 'MANUAL', operation: ' Deburr ', default_machine_id: 'm1', default_vendor_id: 'v1' })).toEqual({ step_no: 2, step_type: 'MANUAL', operation: 'Deburr', default_machine_id: null, default_vendor_id: null })
    expect(routeStepPayload({ step_no: 1, step_type: 'MACHINE', operation: 'T', default_machine_id: 'm1', default_vendor_id: 'v1' }).default_machine_id).toBe('m1')
    expect(routeStepPayload({ step_no: 1, step_type: 'JOBWORK', operation: 'P', default_vendor_id: 'v1' }).default_vendor_id).toBe('v1')
  })
  it('operation options by type, keeping an old value visible', () => {
    const lists = { operations: ['Turning', 'Deburring'], processes: ['Plating'] }
    expect(operationOptions('MACHINE', lists, '').map((o) => o.value)).toEqual(['Turning', 'Deburring'])
    expect(operationOptions('JOBWORK', lists, '').map((o) => o.value)).toEqual(['Plating'])
    expect(operationOptions('JOBWORK', lists, 'Blackening')[0]).toEqual({ value: 'Blackening', label: 'Blackening (not in Job Work Master)' })
  })
  it('move up/down swaps step numbers via a temporary one', () => {
    expect(swapPlan(route, 1, -1)).toEqual([{ id: 'b', step_no: 6 }, { id: 'a', step_no: 2 }, { id: 'b', step_no: 1 }])
    expect(swapPlan(route, 0, -1)).toBeNull()
    expect(swapPlan(route, 4, 1)).toBeNull()
  })
})

describe('step on entry screens', () => {
  it('machine step: the one defaulting to this machine, else the first machine step', () => {
    expect(suggestMachineStep(route, 'm2')).toBe('2')
    expect(suggestMachineStep(route, 'm9')).toBe('1')
    expect(suggestMachineStep([], 'm1')).toBe('')
  })
  it('manual step: matching operation, else the first manual step', () => {
    expect(suggestManualStep(route, 'marking')).toBe('4')
    expect(suggestManualStep(route, 'Polish')).toBe('3')
    expect(suggestManualStep(route.slice(0, 2), 'Marking')).toBe('')
  })
  it('step required and of the right type only when the route has such steps', () => {
    expect(entryStepError(route, 'MACHINE', '')).toMatch(/Step is required/)
    expect(entryStepError(route, 'MACHINE', '3')).toBe("Pick one of this product's machine steps.")
    expect(entryStepError(route, 'MANUAL', '4')).toBeNull()
    expect(entryStepError([], 'MANUAL', '')).toBeNull()
  })
})
