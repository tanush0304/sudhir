import { describe, it, expect, vi } from 'vitest'
import { cleanNames, splitNames, namesOf, resolveNames } from './masterLinkRules'

const rows = [{ id: 'j1', process: 'Plating' }, { id: 'j2', process: 'Heat treatment' }]

describe('master link rules', () => {
  it('cleans names: trim, drop blanks, de-dup ignoring case', () => {
    expect(cleanNames([' Plating', 'plating', '', 'Zinc '])).toEqual(['Plating', 'Zinc'])
  })
  it('splits into known ids and missing names (case-insensitive)', () => {
    expect(splitNames(['plating', 'Anodising'], rows, 'process')).toEqual({ ids: ['j1'], missing: ['Anodising'] })
  })
  it('names of saved ids', () => {
    expect(namesOf(['j2', 'gone', 'j1'], rows, 'process')).toEqual(['Heat treatment', 'Plating'])
  })
  it('creates the missing master rows and returns all ids', async () => {
    const create = vi.fn(async (name) => ({ id: `new-${name}` }))
    await expect(resolveNames(['Plating', 'Anodising'], rows, 'process', create)).resolves.toEqual(['j1', 'new-Anodising'])
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith('Anodising')
  })
})
