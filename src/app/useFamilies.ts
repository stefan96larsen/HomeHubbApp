import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../core/supabase'
import { callAdmin } from './useAdmin'

/** A family as the owner's list sees it: names and counts only, never the family's data. */
export interface Family {
  id: string
  name: string
  created_at: string
  members: number
  admins: number
  mine: boolean
}

type Result = { error: string } | { ok: true; note?: string }

/** Is the signed-in person an app owner (public.app_owners, 0025)? False while unknown or offline. */
export function useIsOwner(userId: string | undefined): boolean {
  const [owner, setOwner] = useState(false)
  useEffect(() => {
    if (!userId) return
    let live = true
    void supabase
      .from('app_owners')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (live && !error) setOwner(!!data)
      })
    return () => {
      live = false
    }
  }, [userId])
  return owner
}

/** Settings → Familier (app owners): list, create and delete families through the `admin-users` function. */
export function useFamilies() {
  const [families, setFamilies] = useState<Family[] | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (): Promise<string | null> => {
    const res = await callAdmin({ action: 'families' })
    if ('error' in res) return res.error as string
    setFamilies((res.families as Family[]) ?? [])
    return null
  }, [])

  const run = useCallback(
    async (body: Record<string, unknown>): Promise<Result> => {
      setBusy(true)
      try {
        const res = await callAdmin(body)
        if ('error' in res) return { error: res.error as string }
        await load()
        // delete_family: the family is gone, but some accounts could not be deleted (they stay blocked).
        const left = typeof res.accounts_left === 'number' ? res.accounts_left : 0
        return left
          ? { ok: true, note: `Familien er slettet, men ${left === 1 ? 'én konto' : `${left} konti`} kunne ikke slettes. De er spærret.` }
          : { ok: true }
      } finally {
        setBusy(false)
      }
    },
    [load],
  )

  return {
    families,
    busy,
    load,
    create: (name: string, displayName: string, email: string, password: string) =>
      run({ action: 'create_family', name, display_name: displayName, email, password }),
    remove: (householdId: string, confirmName: string) =>
      run({ action: 'delete_family', household_id: householdId, confirm_name: confirmName }),
  }
}
