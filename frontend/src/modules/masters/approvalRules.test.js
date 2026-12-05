import { describe, it, expect } from 'vitest'
import { certStatus, daysToExpiry, certAlertRows, expiredCertWarning, approvalError, approvedListRows, approvedListHtml, isJobWorkVendor } from './approvalRules'

const today = '2026-12-05'

describe('certificate status (30 days, inclusive)', () => {
  it('expired / expiring / valid / no expiry', () => {
    expect(certStatus('2026-12-04', today)).toBe('Expired')
    expect(certStatus('2026-12-05', today)).toBe('Expiring')
    expect(certStatus('2027-01-04', today)).toBe('Expiring') // day 30
    expect(certStatus('2027-01-05', today)).toBe('Valid') // day 31
    expect(certStatus(null, today)).toBe('No expiry')
    expect(daysToExpiry('2026-12-01', today)).toBe(-4)
  })
  it('job-work vendor: JOBWORK or no type', () => {
    expect(isJobWorkVendor({ vendor_type: 'JOBWORK' })).toBe(true)
    expect(isJobWorkVendor({})).toBe(true)
    expect(isJobWorkVendor({ vendor_type: 'SERVICE' })).toBe(false)
  })
})

describe('bell rows', () => {
  it('active suppliers + vendors in alert, expired first then soonest', () => {
    const suppliers = [
      { id: 's1', name: 'Steel Co', cert_expiry_date: '2026-12-20' },
      { id: 's2', name: 'Old Co', cert_expiry_date: '2026-01-01', is_active: false },
      { id: 's3', name: 'Fine Co', cert_expiry_date: '2027-06-01' },
    ]
    const vendors = [{ id: 'v1', name: 'Platers', cert_expiry_date: '2026-11-30' }, { id: 'v2', name: 'Lab', cert_expiry_date: null }]
    const rows = certAlertRows(suppliers, vendors, today)
    expect(rows.map((r) => [r.party, r.id, r.cert_status])).toEqual([['Vendor', 'v1', 'Expired'], ['Supplier', 's1', 'Expiring']])
    expect(rows[0].days_left).toBe(-5)
  })
})

describe('save checks and warnings', () => {
  it('evaluation status required; expiry needs a certification', () => {
    expect(approvalError({ evaluation_status: '' }).field).toBe('evaluation_status')
    expect(approvalError({ evaluation_status: 'Pending', cert_expiry_date: '2027-01-01', certification: '' }).field).toBe('certification')
    expect(approvalError({ evaluation_status: 'Available' })).toBeNull()
  })
  it('expired certificate warns (expiring does not)', () => {
    expect(expiredCertWarning({ name: 'Platers', certification: 'ISO 9001:2015', cert_expiry_date: '2026-12-04' }, today, 'Vendor')[0]).toMatch(/Vendor Platers's certificate \(ISO 9001:2015\) expired on 2026-12-04/)
    expect(expiredCertWarning({ name: 'X', cert_expiry_date: '2026-12-20' }, today)).toEqual([])
    expect(expiredCertWarning(undefined, today)).toEqual([])
  })
})

describe('approved list', () => {
  const suppliers = [{ id: 's1', code: 'SUP-1', name: 'Steel Co', address: 'Pune', mobile_no: '9876543210', certification: 'IATF 16949:2016', cert_expiry_date: '2026-12-01', evaluation_status: 'Available' }]
  const vendors = [
    { id: 'v2', code: 'VEN-2', name: 'Calib Lab', vendor_type: 'SERVICE', scope_of_approval: 'Calibration', certification: 'ISO/IEC 17025:2017' },
    { id: 'v1', code: 'VEN-1', name: 'Anodisers', vendor_type: 'JOBWORK', scope_of_approval: '' },
    { id: 'v3', code: 'VEN-3', name: 'Gone', is_active: false },
  ]
  const jw = new Map([['v1', ['Anodising', 'Plating']]])
  it('suppliers then vendors by name, sl no, scope falls back to job work types', () => {
    const rows = approvedListRows(suppliers, vendors, {}, today, jw)
    expect(rows.map((r) => [r.sl_no, r.name])).toEqual([[1, 'Steel Co'], [2, 'Anodisers'], [3, 'Calib Lab']])
    expect(rows[0].address_phone).toBe('Pune | 9876543210')
    expect(rows[0].cert_text).toBe('IATF 16949:2016 (valid till 2026-12-01)')
    expect(rows[0].cert_flag).toBe('Expired')
    expect(rows[1].scope_of_approval).toBe('Anodising, Plating')
    expect(rows[2].party_text).toBe('Vendor (Service)')
  })
  it('filters renumber', () => {
    expect(approvedListRows(suppliers, vendors, { party: 'Vendor' }, today, jw).map((r) => r.sl_no)).toEqual([1, 2])
    expect(approvedListRows(suppliers, vendors, { vendorType: 'SERVICE' }, today).map((r) => r.name)).toEqual(['Calib Lab'])
    expect(approvedListRows(suppliers, vendors, { alertOnly: true }, today).map((r) => r.name)).toEqual(['Steel Co'])
    expect(approvedListRows(suppliers, vendors, { includeInactive: true }, today)).toHaveLength(4)
    expect(approvedListRows(suppliers, vendors, { search: 'calib' }, today).map((r) => r.name)).toEqual(['Calib Lab'])
  })
  it('print: doc block and escaped values', () => {
    const rows = approvedListRows([{ ...suppliers[0], name: '<x>' }], [], {}, today)
    const html = approvedListHtml(rows, { title: 'List', docNo: 'SE/L/PUR/01', revNo: '00', date: today })
    expect(html).toContain('SE/L/PUR/01')
    expect(html).toContain('&lt;x&gt;')
    expect(html).toContain('class="exp"')
  })
})
