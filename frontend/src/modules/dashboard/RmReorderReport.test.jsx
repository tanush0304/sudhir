// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('../../data/queries/views', () => ({ listRmStock: vi.fn().mockResolvedValue([
  { raw_material_id: 'a', rm_code: 'EN8-D50', name: 'EN8 Round 50', uom: 'Kg', opening: 0, received: 600, issued: 200, balance: 400, min_stock: 500, below_min: true, is_active: true },
  { raw_material_id: 'b', rm_code: 'SS-H22', name: 'SS Hex 22', uom: 'Kg', opening: 0, received: 900, issued: 100, balance: 800, min_stock: 500, below_min: false, is_active: true },
]) }))

import RmReorderReport from './RmReorderReport'

afterEach(cleanup)

describe('RmReorderReport', () => {
  it('default: below minimum only, with shortfall and status; toggle shows all', async () => {
    render(<RmReorderReport />)
    const row = (await screen.findByText('EN8-D50')).closest('tr')
    expect(row.textContent).toContain('100') // 500 - 400
    expect(row.textContent).toContain('Below minimum')
    expect(screen.queryByText('SS-H22')).toBeNull()
    fireEvent.click(screen.getByLabelText('Below minimum only'))
    expect((await screen.findByText('SS-H22')).closest('tr').textContent).toContain('OK')
  })

  it('read-only: no New / Save', async () => {
    render(<RmReorderReport />)
    await screen.findByText('EN8-D50')
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^New$/ })).toBeNull()
  })
})
