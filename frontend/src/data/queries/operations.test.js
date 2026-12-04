import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }))
vi.mock('./masterTable', () => ({ masterApi: () => api }))
import { findOrCreateOperation } from './operations'

beforeEach(() => vi.clearAllMocks())
const rows = [{ id: 'o1', name: 'Turning', is_active: true }, { id: 'o2', name: 'Deburr', is_active: false }]

describe('findOrCreateOperation', () => {
  it('reuses an active row with the same name (case-insensitive)', async () => {
    expect(await findOrCreateOperation(' turning ', rows)).toBe(rows[0])
    expect(api.create).not.toHaveBeenCalled()
  })
  it('reactivates a deactivated match', async () => {
    api.update.mockResolvedValue({ id: 'o2', name: 'Deburr', is_active: true })
    await findOrCreateOperation('DEBURR', rows)
    expect(api.update).toHaveBeenCalledWith('o2', { is_active: true })
  })
  it('creates a new row with the cleaned name', async () => {
    api.create.mockResolvedValue({ id: 'o3', name: 'Hand polish' })
    expect((await findOrCreateOperation('  Hand   polish ', rows)).id).toBe('o3')
    expect(api.create).toHaveBeenCalledWith({ name: 'Hand polish', is_active: true })
  })
  it('rejects a blank name', async () => {
    await expect(findOrCreateOperation('  ', rows)).rejects.toThrow(/Enter an operation name/)
  })
})
