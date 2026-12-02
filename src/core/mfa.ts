import type { Session } from '@supabase/supabase-js'

/**
 * Two-step login (TOTP). Pure helpers that read the stored session, so the app can decide
 * without a network call (and without a flash of the app) whether to ask for the code.
 */

/** The access token's assurance level: 'aal1' = password only, 'aal2' = password + code. Null if unreadable. */
export function sessionAal(accessToken: string): string | null {
  try {
    const part = accessToken.split('.')[1] ?? ''
    const base64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=')
    const aal = (JSON.parse(atob(base64)) as { aal?: unknown }).aal
    return typeof aal === 'string' ? aal : null
  } catch {
    return null
  }
}

/** Has the person turned two-step login on (a verified factor)? */
export function hasSecondFactor(session: Session | null): boolean {
  return session?.user.factors?.some((f) => f.status === 'verified') ?? false
}

/**
 * Two-step login is required for this person: set by an admin, or locked on by the person after setting it up.
 * Lives in app_metadata, which only the admin-users function can write.
 */
export function mfaRequired(session: Session | null): boolean {
  return session?.user.app_metadata?.mfa_required === true
}

/** Required, but no code set up yet: the app shows only the set-up screen. */
export function needsSecondFactorSetup(session: Session | null): boolean {
  return !!session && mfaRequired(session) && !hasSecondFactor(session)
}

/** Two-step login is on, but this session hasn't entered the code yet. Fails closed on an unreadable token. */
export function needsSecondFactor(session: Session | null): boolean {
  return !!session && hasSecondFactor(session) && sessionAal(session.access_token) !== 'aal2'
}
