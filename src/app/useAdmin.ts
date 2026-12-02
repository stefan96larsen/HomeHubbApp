import { useCallback, useRef, useState } from 'react'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../core/supabase'

/** A family member as the admin page sees them (from the admin-users Edge Function). */
export interface Person {
  user_id: string
  display_name: string
  color: string
  role: 'admin' | 'member'
  email: string | null
  last_sign_in_at: string | null
  /** Two-step login: on (a code is set up), pending (required, not set up yet) or off. */
  mfa: 'on' | 'pending' | 'off'
}

type Result = { error: string } | { ok: true }

/** One call to the `admin-users` Edge Function; its Danish error message, or the response body. */
export async function callAdmin(body: Record<string, unknown>): Promise<{ error: string } | Record<string, unknown>> {
  if (!navigator.onLine) return { error: 'Det kræver internet.' }
  const res = await supabase.functions.invoke<Record<string, unknown>>('admin-users', { body })
  const data: Record<string, unknown> | null = res.data
  const error: unknown = res.error
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response
      const out = (await res.json().catch(() => ({}))) as { error?: string }
      return { error: out.error ?? 'Det lykkedes ikke. Prøv igen.' }
    }
    return { error: 'Ingen forbindelse. Prøv igen.' }
  }
  return data ?? {}
}

/**
 * Account administration for the family admin. E-mail, password, roles, adding and removing go
 * through the `admin-users` Edge Function (it holds Supabase's secret key and checks that the
 * caller is an admin). Renaming goes straight to the database (RLS lets admins rename family).
 * With `householdId` (app owners only) it manages another family; renaming is then not offered,
 * because RLS only lets admins rename people in their own family.
 */
export function useAdmin(householdId?: string) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [busy, setBusy] = useState(false)

  const call = useCallback(
    (body: Record<string, unknown>) => callAdmin(householdId ? { ...body, household_id: householdId } : body),
    [householdId],
  )

  // Settings fetches the list ahead and the sheet asks again when it opens: one request covers both. After a change
  // the list is always fetched again; an older answer arriving late never overwrites a newer one.
  const loading = useRef<Promise<string | null> | null>(null)
  const seq = useRef({ sent: 0, shown: 0 })
  const fetchList = useCallback(async (): Promise<string | null> => {
    const n = ++seq.current.sent
    const res = await call({ action: 'list' })
    if ('error' in res) return res.error as string
    if (n > seq.current.shown) {
      seq.current.shown = n
      setPeople((res.people as Person[]) ?? [])
    }
    return null
  }, [call])
  const load = useCallback(
    (): Promise<string | null> =>
      (loading.current ??= fetchList().finally(() => {
        loading.current = null
      })),
    [fetchList],
  )

  const run = useCallback(
    async (body: Record<string, unknown>): Promise<Result> => {
      setBusy(true)
      try {
        const res = await call(body)
        if ('error' in res) return { error: res.error as string }
        await fetchList()
        return { ok: true }
      } finally {
        setBusy(false)
      }
    },
    [call, fetchList],
  )

  const rename = useCallback(async (userId: string, name: string): Promise<Result> => {
    const display_name = name.trim().slice(0, 40)
    if (!display_name) return { error: 'Skriv et navn.' }
    const { data, error } = await supabase.from('members').update({ display_name }).eq('user_id', userId).select('user_id')
    if (error || data.length !== 1) return { error: 'Kunne ikke gemme navnet.' }
    setPeople((list) => list?.map((p) => (p.user_id === userId ? { ...p, display_name } : p)) ?? null)
    return { ok: true }
  }, [])

  return {
    people,
    busy,
    load,
    rename,
    setEmail: (userId: string, email: string) => run({ action: 'set_email', user_id: userId, email }),
    setPassword: (userId: string, password: string) => run({ action: 'set_password', user_id: userId, password }),
    setRole: (userId: string, role: 'admin' | 'member') => run({ action: 'set_role', user_id: userId, role }),
    create: (displayName: string, email: string, password: string) => run({ action: 'create', display_name: displayName, email, password }),
    remove: (userId: string) => run({ action: 'remove', user_id: userId }),
    /** Require two-step login, or turn it off (also deletes the person's codes). */
    setMfa: (userId: string, required: boolean) => run({ action: 'set_mfa', user_id: userId, required }),
  }
}
