import { describe, it, expect } from 'vitest'
import { EMPTY_DELIVERY_ADDRESS, deliveryAddressProblem, deliveryAddressPayload, sortAddresses } from './deliveryAddressRules'

const form = (patch) => ({ ...EMPTY_DELIVERY_ADDRESS, label: 'Plant 1', ...patch })

describe('deliveryAddressProblem', () => {
  it('label required, max 60, unique per customer ignoring case (not against itself)', () => {
    expect(deliveryAddressProblem(form({ label: ' ' })).field).toBe('label')
    expect(deliveryAddressProblem(form({ label: 'x'.repeat(61) })).error).toMatch(/60/)
    expect(deliveryAddressProblem(form({ label: 'plant 1 ' }), [{ id: 'a1', label: 'Plant 1' }]).error).toMatch(/already exists/)
    expect(deliveryAddressProblem(form({ id: 'a1' }), [{ id: 'a1', label: 'Plant 1' }])).toBeNull()
  })
  it('pincode, GSTIN, default must be active', () => {
    expect(deliveryAddressProblem(form({ pincode: '12345' })).field).toBe('pincode')
    expect(deliveryAddressProblem(form({ gstin: 'BAD' })).field).toBe('gstin')
    expect(deliveryAddressProblem(form({ is_default: true, is_active: false })).field).toBe('is_default')
    expect(deliveryAddressProblem(form({ pincode: '600001', gstin: '33aaaaa0000a1z5' }))).toBeNull()
  })
})

describe('deliveryAddressPayload / sortAddresses', () => {
  it('trims, nulls blanks, normalizes pincode + GSTIN; inactive is never default', () => {
    expect(deliveryAddressPayload(form({ label: ' Plant 1 ', pincode: '600 001', gstin: '33aaaaa0000a1z5', is_default: true, is_active: false }), 'c1')).toEqual({
      customer_id: 'c1', label: 'Plant 1', address: null, city: null, state: null, pincode: '600001', country: null, gstin: '33AAAAA0000A1Z5', is_default: false, is_active: false,
    })
  })
  it('default first, then active, then label', () => {
    const rows = [{ label: 'B', is_default: false, is_active: true }, { label: 'A', is_default: false, is_active: false }, { label: 'C', is_default: true, is_active: true }]
    expect(sortAddresses(rows).map((r) => r.label)).toEqual(['C', 'B', 'A'])
  })
})
