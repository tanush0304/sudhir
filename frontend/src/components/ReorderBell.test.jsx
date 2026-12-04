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
