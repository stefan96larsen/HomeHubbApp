import { describe, expect, it } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import { hasSecondFactor, needsSecondFactor, sessionAal } from './mfa'

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (payload: object) => `${b64url({ alg: 'HS256' })}.${b64url(payload)}.sig`

function session(aal: string | null, factors: { status: 'verified' | 'unverified' }[] | undefined): Session {
  const access_token = token(aal ? { sub: 'u1', aal } : { sub: 'u1' })
  return { access_token, user: { id: 'u1', factors } } as unknown as Session
}

describe('sessionAal', () => {
  it('reads the aal claim', () => {
    expect(sessionAal(token({ aal: 'aal2' }))).toBe('aal2')
    expect(sessionAal(token({ aal: 'aal1', name: 'Ærø ø' }))).toBe('aal1')
  })
  it('returns null for a missing claim or a broken token', () => {
    expect(sessionAal(token({ sub: 'u1' }))).toBeNull()
    expect(sessionAal('nonsense')).toBeNull()
    expect(sessionAal('a.%%%.c')).toBeNull()
  })
})

describe('needsSecondFactor', () => {
  it('asks for the code when a verified factor exists and the session is aal1', () => {
    expect(needsSecondFactor(session('aal1', [{ status: 'verified' }]))).toBe(true)
  })
  it('does not ask once the code was entered', () => {
    expect(needsSecondFactor(session('aal2', [{ status: 'verified' }]))).toBe(false)
  })
  it('does not ask without a verified factor (off, or set-up not finished)', () => {
    expect(needsSecondFactor(session('aal1', undefined))).toBe(false)
    expect(needsSecondFactor(session('aal1', []))).toBe(false)
    expect(needsSecondFactor(session('aal1', [{ status: 'unverified' }]))).toBe(false)
    expect(needsSecondFactor(null)).toBe(false)
  })
  it('fails closed when the token cannot be read', () => {
    const s = { ...session('aal2', [{ status: 'verified' }]), access_token: 'broken' } as Session
    expect(needsSecondFactor(s)).toBe(true)
  })
  it('hasSecondFactor follows verified factors only', () => {
    expect(hasSecondFactor(session('aal1', [{ status: 'unverified' }, { status: 'verified' }]))).toBe(true)
    expect(hasSecondFactor(session('aal1', [{ status: 'unverified' }]))).toBe(false)
  })
})
