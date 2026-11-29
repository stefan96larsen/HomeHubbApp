import { createClient } from '@supabase/supabase-js'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config'

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})

/** Errors without a Postgres/PostgREST code are network problems worth retrying. */
export function isRetryable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  if (error.code && /^[0-9A-Z]{5}$|^PGRST/.test(error.code)) return false
  const msg = (error.message ?? '').toLowerCase()
  return msg.includes('fetch') || msg.includes('load failed') || msg.includes('network') || msg.includes('timeout') || !error.code
}
