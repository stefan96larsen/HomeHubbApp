import { createClient } from '@supabase/supabase-js'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config'

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})

/** PostgREST auth errors: the login token expired or was not sent yet (e.g. the app just woke up). */
const AUTH_CODES = new Set(['PGRST301', 'PGRST302', 'PGRST303'])

/**
 * Should a failed write be tried again later (true), or did the server refuse it
 * for good (false)? Network problems and expired logins are retried, so changes
 * made while the phone slept are never thrown away; real refusals (RLS, bad data)
 * are not, so one bad change can't block the queue forever.
 */
export function isRetryable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (error.code && AUTH_CODES.has(error.code)) return true
  if (/jwt|token/i.test(error.message ?? '')) return true
  // Lost a race with another transaction (serialization failure / deadlock): nothing wrong with the change.
  if (error.code === '40001' || error.code === '40P01') return true
  if (error.code && /^[0-9A-Z]{5}$|^PGRST/.test(error.code)) return false
  const msg = (error.message ?? '').toLowerCase()
  return msg.includes('fetch') || msg.includes('load failed') || msg.includes('network') || msg.includes('timeout') || !error.code
}
