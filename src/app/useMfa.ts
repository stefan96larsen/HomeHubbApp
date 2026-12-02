import { useCallback, useState } from 'react'
import { load, save } from '../core/storage'
import { supabase } from '../core/supabase'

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
 * Settings → Totrinsbekræftelse: turn TOTP on (enroll + first code) or off, through Supabase Auth's MFA API.
 * Turning off needs a session that entered the code (aal2), which the code screen guarantees.
 * An unfinished set-up survives closing the sheet or a reload (the secret already sits in Passwords);
 * "Start forfra" replaces it.
 */
export function useMfa(userId: string | undefined) {
  const [busy, setBusy] = useState(false)
  const [stored, setSetupState] = useState<MfaSetup | null>(() => load<MfaSetup | null>(KEY, null))
  const setup = stored && stored.userId === userId ? stored : null
  const setSetup = useCallback((s: MfaSetup | null) => {
    save(KEY, s)
    setSetupState(s)
  }, [])

  const start = useCallback(async (): Promise<Result> => {
    if (!userId) return { error: FAILED }
    if (!navigator.onLine) return { error: NO_NET }
    setBusy(true)
    try {
      setSetup(null) // the old set-up's factor is about to be removed: never show its code again
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) return { error: FAILED }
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

  /** The first code proves the app has the secret; on success the session becomes aal2 and the factor verified. */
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
          return { error: 'Opsætningen er udløbet. Tryk Slå til igen.' }
        }
        if (error) return { error: FAILED }
        setSetup(null)
        return { ok: true }
      } finally {
        setBusy(false)
      }
    },
    [setup, setSetup],
  )

  const turnOff = useCallback(async (): Promise<Result> => {
    if (!navigator.onLine) return { error: NO_NET }
    setBusy(true)
    try {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) return { error: FAILED }
      for (const f of data.totp) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: f.id })
        if (removeError) return { error: FAILED }
      }
      // Fresh token + account, so the stored session no longer lists the factor.
      const { error: refreshError } = await supabase.auth.refreshSession()
      if (refreshError) return { error: FAILED }
      return { ok: true }
    } finally {
      setBusy(false)
    }
  }, [])

  return { busy, setup, setSetup, start, confirm, turnOff }
}
