import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), list: vi.fn(), deactivate: vi.fn() }))
vi.mock('./masterTable', () => ({ masterApi: () => api }))

import { findOrCreateReason, withReason } from './reasons'

const rows = [
  { id: 'r1', reason_type: 'REJECTION', reason: 'Burr', is_active: true },
  { id: 'r2', reason_type: 'REJECTION', reason: 'Dent', is_active: false },
  { id: 'r3', reason_type: 'DOWNTIME', reason: 'Power cut', is_active: true },
]

beforeEach(() => {
  vi.clearAllMocks()
  api.create.mockImplementation(async (p) => ({ id: 'new', ...p }))
  api.update.mockImplementation(async (id, p) => ({ ...rows.find((r) => r.id === id), ...p }))
})

describe('findOrCreateReason', () => {
  it('reuses same type + name ignoring case and spaces', async () => {
    expect(await findOrCreateReason('  bURR ', 'REJECTION', rows)).toBe(rows[0])
    expect(api.create).not.toHaveBeenCalled()
  })
  it('reactivates an inactive match', async () => {
    expect(await findOrCreateReason('dent', 'REJECTION', rows)).toMatchObject({ id: 'r2', is_active: true })
    expect(api.update).toHaveBeenCalledWith('r2', { is_active: true })
  })
  it('the same name under the other type is a new reason', async () => {
    await findOrCreateReason('Power  cut', 'REJECTION', rows)
    expect(api.create).toHaveBeenCalledWith({ reason_type: 'REJECTION', reason: 'Power cut', is_active: true })
  })
  it('creates a DOWNTIME reason', async () => {
    await findOrCreateReason('Tool change', 'DOWNTIME', rows)
    expect(api.create).toHaveBeenCalledWith({ reason_type: 'DOWNTIME', reason: 'Tool change', is_active: true })
  })
  it('refuses a blank name or unknown type', async () => {
    await expect(findOrCreateReason('  ', 'REJECTION', rows)).rejects.toThrow(/Enter a reason/)
    await expect(findOrCreateReason('X', 'OTHER', rows)).rejects.toThrow(/Unknown reason type/)
  })
})

describe('withReason', () => {
  it('adds or replaces, in name order', () => {
    expect(withReason(rows, { id: 'r2', reason: 'Dent', is_active: true }).map((r) => r.id)).toEqual(['r1', 'r2', 'r3'])
    expect(withReason(rows, { id: 'x', reason: 'Chip' }).map((r) => r.id)).toEqual(['r1', 'x', 'r2', 'r3'])
  })
})
