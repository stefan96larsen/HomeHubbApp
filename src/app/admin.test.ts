import { describe, expect, it } from 'vitest'
import { generatePassword, lastSeen } from './admin'

describe('generatePassword', () => {
  it('makes a password of the asked length from unambiguous characters', () => {
    const pw = generatePassword(12)
    expect(pw).toHaveLength(12)
    expect(pw).toMatch(/^[a-km-np-zA-HJ-NP-Z2-9]+$/)
    expect(generatePassword(4, (n) => new Uint32Array(n))).toBe('aaaa')
  })
})

describe('lastSeen', () => {
  const now = new Date('2026-11-30T12:00:00Z')
  it('says when someone last signed in', () => {
    expect(lastSeen(null, now)).toBe('aldrig')
    expect(lastSeen('2026-11-30T08:00:00Z', now)).toBe('i dag')
    expect(lastSeen('2026-11-29T08:00:00Z', now)).toBe('i går')
    // Late last night is "i går", not "i dag" (calendar days, local time).
    const morning = new Date(2026, 10, 30, 8, 0)
    expect(lastSeen(new Date(2026, 10, 29, 23, 0).toISOString(), morning)).toBe('i går')
    expect(lastSeen('2026-11-20T12:00:00Z', now)).toBe('for 10 dage siden')
  })
})
