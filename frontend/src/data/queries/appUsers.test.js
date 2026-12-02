import { describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/supabaseClient', () => ({ supabase: {} }))
import { hasAppAccess } from './appUsers'

describe('hasAppAccess', () => {
  const today = '2026-12-02'
  it('denies a missing row', () => expect(hasAppAccess(null, today)).toBe(false))
  it('denies an inactive user', () => expect(hasAppAccess({ is_active: false, access_until: null }, today)).toBe(false))
  it('denies once access_until has passed', () => expect(hasAppAccess({ is_active: true, access_until: '2026-12-01' }, today)).toBe(false))
  it('allows through the last day of access_until', () => expect(hasAppAccess({ is_active: true, access_until: today }, today)).toBe(true))
  it('allows an active user with no end date', () => expect(hasAppAccess({ is_active: true, access_until: null }, today)).toBe(true))
})
