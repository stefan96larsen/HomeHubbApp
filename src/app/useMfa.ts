import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { hasSecondFactor, mfaRequired } from '../core/mfa'
import { load, save } from '../core/storage'
import { supabase } from '../core/supabase'
import { callAdmin } from './useAdmin'

/** A started TOTP set-up: what the Passwords app (or another authenticator) needs, until the first code is entered. */
export interface MfaSetup {
  /** Whose set-up it is: another account signed in on this phone never sees it. */
  userId: string
  factorId: string
  /** otpauth:// link; on iPhone it opens Passwords and adds the code there. */
  uri: string
  /** QR code (SVG data URL) for setting it up on another device. */
  qr: string
  secret: string
}

type Result = { error: string } | { ok: true }

const NO_NET = 'Det kræver internet.'
const FAILED = 'Det lykkedes ikke. Prøv igen.'
/** Kept on the phone until the first code is entered: iOS often reloads the app after a trip to Passwords. */
const KEY = 'mfa-setup'

/**
 * Locks the person's own two-step login on (admin-users sets app_metadata.mfa_required), so only an admin can turn
 * it off, then refreshes the session so the phone sees the lock.
 */
async function lockOwn(): Promise<boolean> {
  const res = await callAdmin({ action: 'mfa_lock_self' })
  if ('error' in res) return false
  const { error } = await supabase.auth.refreshSession()
  return !error
}

/**
 * Setting up two-step login (TOTP) through Supabase Auth's MFA API: Settings (by choice) and the set-up screen
 * (required by an admin). There is no way to turn it off here: only an admin can (admin-users `set_mfa`).
 * An unfinished set-up survives closing the sheet or a reload (the secret already sits in Passwords);
 * "Start forfra" replaces it.
 */
export function useMfa(userId: string | undefined) {
  const [busy, setBusy] = useState(false)
  const [stored, setStored] = useState<MfaSetup | null>(() => load<MfaSetup | null>(KEY, null))
  const setup = stored && stored.userId === userId ? stored : null
  const setSetup = useCallback((s: MfaSetup | null) => {
    save(KEY, s)
    setStored(s)
  }, [])

  const start = useCallback(async (): Promise<Result> => {
    if (!userId) return { error: FAILED }
    if (!navigator.onLine) return { error: NO_NET }
    setBusy(true)
    try {
      setSetup(null) // the old set-up's factor is about to be removed: never show its code again
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) return { error: FAILED }
      // Already set up (the phone's copy of the account is just behind): fetch it, and the screen moves on.
      if (data.totp.length > 0) {
        const { error: refreshError } = await supabase.auth.refreshSession()
        return refreshError ? { error: FAILED } : { ok: true }
      }
      // A set-up that was never finished blocks a new one with the same name: remove it first.
      for (const f of data.all.filter((f) => f.factor_type === 'totp' && f.status !== 'verified')) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: f.id })
        if (removeError) return { error: FAILED }
      }
      const res = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Homie', friendlyName: 'Homie' })
      if (res.error?.code === 'mfa_totp_enroll_not_enabled') return { error: 'Totrinsbekræftelse er slået fra i Supabase.' }
      if (res.error) return { error: FAILED }
      setSetup({ userId, factorId: res.data.id, uri: res.data.totp.uri, qr: res.data.totp.qr_code, secret: res.data.totp.secret })
      return { ok: true }
    } finally {
      setBusy(false)
    }
  }, [userId, setSetup])

  /** The first code proves the app has the secret; then the session is aal2, the factor verified, and it is locked on. */
  const confirm = useCallback(
    async (code: string): Promise<Result> => {
      if (!setup) return { error: FAILED }
      if (!navigator.onLine) return { error: NO_NET }
      setBusy(true)
      try {
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.factorId, code: code.trim() })
        if (error?.code === 'mfa_verification_failed') return { error: 'Forkert kode. Prøv igen.' }
        // The set-up is gone on the server (finished or removed elsewhere): start over.
        if (error?.code === 'mfa_factor_not_found') {
          setSetup(null)
          return { error: 'Opsætningen er udløbet. Start forfra.' }
        }
        if (error) return { error: FAILED }
        setSetup(null)
        // Lock it on; if that fails (no signal), useLockOwnSecondFactor in the app shell keeps trying.
        // Either way fetch the account, so the phone sees the code as set up and the set-up screen goes away.
        if (!(await lockOwn())) await supabase.auth.refreshSession()
        return { ok: true }
      } finally {
        setBusy(false)
      }
    },
    [setup, setSetup],
  )

  return { busy, setup, start, confirm }
}

/**
 * App shell: someone with a code that isn't locked on yet (the lock after set-up failed, e.g. no signal) gets it
 * locked now, and again whenever the connection comes back or the app returns to the front, until it holds.
 */
export function useLockOwnSecondFactor(session: Session | null) {
  const pending = hasSecondFactor(session) && !mfaRequired(session)
  useEffect(() => {
    if (!pending) return
    let running = false
    const tryLock = () => {
      if (running || !navigator.onLine || document.visibilityState !== 'visible') return
      running = true
      void lockOwn().finally(() => {
        running = false
      })
    }
    tryLock()
    window.addEventListener('online', tryLock)
    document.addEventListener('visibilitychange', tryLock)
    return () => {
      window.removeEventListener('online', tryLock)
      document.removeEventListener('visibilitychange', tryLock)
    }
  }, [pending])
}
