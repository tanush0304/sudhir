import { describe, it, expect } from 'vitest'
import { checkFormat } from './masterValidation'

describe('checkFormat (optional identifier fields)', () => {
  it('blank is fine', () => {
    for (const k of ['gstin', 'pan', 'pincode', 'email', 'ifsc']) expect(checkFormat(k, '  ')).toEqual({ value: '', error: null })
  })
  it('GSTIN: upper-cased, spaces removed, pattern checked', () => {
    expect(checkFormat('gstin', ' 33aaaaa0000a1z5 ')).toEqual({ value: '33AAAAA0000A1Z5', error: null })
    expect(checkFormat('gstin', '33AAAAA0000A1Y5', 'GSTIN No').error).toMatch(/GSTIN No: enter a valid 15-character GSTIN/)
  })
  it('PAN, IFSC', () => {
    expect(checkFormat('pan', 'abcde1234f').value).toBe('ABCDE1234F')
    expect(checkFormat('pan', 'ABCD1234F').error).toBeTruthy()
    expect(checkFormat('ifsc', 'sbin0001234').value).toBe('SBIN0001234')
    expect(checkFormat('ifsc', 'SBIN1001234').error).toBeTruthy() // 5th char must be 0
  })
  it('pincode 6 digits, email', () => {
    expect(checkFormat('pincode', '600 001').value).toBe('600001')
    expect(checkFormat('pincode', '60001', 'Pincode').error).toBe('Pincode must be 6 digits.')
    expect(checkFormat('email', 'a@b.co').error).toBeNull()
    expect(checkFormat('email', 'a@b').error).toBeTruthy()
    expect(checkFormat('email', 'a b@c.com').error).toBeTruthy()
  })
})
