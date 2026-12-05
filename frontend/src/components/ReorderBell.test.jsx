// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import ReorderBell from './ReorderBell'

afterEach(cleanup)

const rows = Array.from({ length: 12 }, (_, i) => ({ raw_material_id: `r${i}`, rm_code: `RM-${i}`, name: `Bar ${i}`, uom: 'Kg', balance: 10, min_stock: 500, shortfall: 490 - i }))

describe('ReorderBell', () => {
  it('shows the count; no badge when nothing is below minimum', () => {
    render(<ReorderBell rows={rows.slice(0, 3)} error={null} onOpenReport={() => {}} />)
    expect(screen.getByTestId('reorder-count').textContent).toBe('3')
    cleanup()
    render(<ReorderBell rows={[]} error={null} onOpenReport={() => {}} />)
    expect(screen.queryByTestId('reorder-count')).toBeNull()
    expect(screen.getByRole('button', { name: /No re-order alerts/ })).toBeTruthy()
  })

  it('click: top 10 with shortfall + UoM, "and N more", link to the report', () => {
    const onOpenReport = vi.fn()
    render(<ReorderBell rows={rows} error={null} onOpenReport={onOpenReport} />)
    fireEvent.click(screen.getByRole('button', { name: /12 raw materials below minimum/ }))
    const panel = screen.getByRole('dialog', { name: 'Re-order alerts' })
    expect(within(panel).getAllByRole('row')).toHaveLength(11) // header + 10
    expect(panel.textContent).toContain('490 Kg')
    expect(panel.textContent).toContain('and 2 more')
    fireEvent.click(within(panel).getByRole('button', { name: 'Open RM Re-order Report' }))
    expect(onOpenReport).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Escape closes; a load error shows in the tooltip', () => {
    render(<ReorderBell rows={null} error="Couldn't load re-order alerts." onOpenReport={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Couldn't load/ }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('ReorderBell with certificate alerts (sql/018)', () => {
  const certRows = [
    { id: 'v1', party: 'Vendor', name: 'Platers', certification: 'ISO 9001:2015', cert_expiry_date: '2026-11-30', cert_status: 'Expired', days_left: -5 },
    { id: 's1', party: 'Supplier', name: 'Steel Co', certification: 'IATF 16949:2016', cert_expiry_date: '2026-12-20', cert_status: 'Expiring', days_left: 15 },
  ]
  it('badge = RM + certificates; two sections; cert report link', () => {
    const onOpenCertReport = vi.fn()
    render(<ReorderBell rows={rows.slice(0, 1)} error={null} onOpenReport={() => {}} cert={{ rows: certRows, error: null }} onOpenCertReport={onOpenCertReport} />)
    expect(screen.getByTestId('reorder-count').textContent).toBe('3')
    fireEvent.click(screen.getByRole('button', { name: /1 raw material below minimum; 2 certificates expired or expiring/ }))
    const certs = screen.getByRole('region', { name: 'Certificates expired or expiring' })
    expect(certs.textContent).toContain('expired 5 d ago')
    expect(certs.textContent).toContain('in 15 d')
    fireEvent.click(within(certs).getByRole('button', { name: 'Open Approved Supplier & Vendor List' }))
    expect(onOpenCertReport).toHaveBeenCalled()
  })
  it('quality: certificate section only', () => {
    render(<ReorderBell rmEnabled={false} rows={null} error={null} onOpenReport={() => {}} cert={{ rows: certRows.slice(0, 1), error: null }} onOpenCertReport={() => {}} />)
    expect(screen.getByTestId('reorder-count').textContent).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: /1 certificate expired or expiring/ }))
    expect(screen.queryByRole('region', { name: 'Raw materials below minimum' })).toBeNull()
  })
})
