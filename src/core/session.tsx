import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { clearAll, load, save } from './storage'
import { hasUnsavedListChanges } from './listCache'
import { HomeContext } from './home'
import type { Household, Member } from './types'
import { needsSecondFactor, needsSecondFactorSetup } from './mfa'

const OFFLINE = 'Du er offline. Opret forbindelse til internettet for at logge ind.'
const MEMBER_COLUMNS = 'user_id, household_id, display_name, color, role, figure_sex, birth_year'

export function HomeProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [household, setHousehold] = useState<Household | null>(() => load('household', null))
  const [members, setMembers] = useState<Member[]>(() => load('members', []))
  const [setupError, setSetupError] = useState<string | null>(null)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id ?? null

  const refreshMembers = useCallback(async () => {
    if (!userId) return
    const { data: mine, error } = await supabase.from('members').select(MEMBER_COLUMNS).eq('user_id', userId).maybeSingle()
    if (error) return // offline: keep cached values
    if (!mine) {
      setSetupError('Din konto er ikke knyttet til en husstand endnu.')
      return
    }
    setSetupError(null)
    const [{ data: all }, { data: hh }] = await Promise.all([
      supabase.from('members').select(MEMBER_COLUMNS).eq('household_id', mine.household_id).order('created_at'),
      supabase.from('households').select('id, name').eq('id', mine.household_id).maybeSingle(),
    ])
    if (all) {
      setMembers(all)
      save('members', all)
    }
    if (hh) {
      setHousehold(hh)
      save('household', hh)
    }
  }, [userId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (userId) void refreshMembers()
  }, [userId, refreshMembers])

  // Live updates when someone changes their name or colour.
  useEffect(() => {
    if (!household) return
    const channel = supabase
      .channel(`members:${household.id}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `household_id=eq.${household.id}` }, () => {
        void refreshMembers()
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [household, refreshMembers])

  const me = members.find((m) => m.user_id === userId) ?? null

  const updateMe = useCallback(
    async (patch: Partial<Pick<Member, 'display_name' | 'color' | 'figure_sex' | 'birth_year'>>) => {
      if (!userId) return 'Ikke logget ind'
      const { error } = await supabase.from('members').update(patch).eq('user_id', userId)
      // 23505: the colour was taken on another phone a moment ago (unique per household, 0020).
      if (error?.code === '23505') {
        await refreshMembers()
        return 'Den farve er lige blevet valgt af en anden. Vælg en anden.'
      }
      if (error) return error.message
      await refreshMembers()
      return null
    },
    [userId, refreshMembers],
  )

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (!error) return null
    if (error.message.toLowerCase().includes('invalid')) return 'Forkert e-mail eller adgangskode.'
    return navigator.onLine ? error.message : OFFLINE
  }, [])

  const needsCode = needsSecondFactor(session)
  const needsSetup = needsSecondFactorSetup(session)

  const verifyCode = useCallback(async (code: string) => {
    if (!navigator.onLine) return OFFLINE
    const { data, error } = await supabase.auth.mfa.listFactors()
    if (error) return 'Kunne ikke tjekke koden. Prøv igen.'
    const factor = data.totp[0]
    if (!factor) {
      // Turned off elsewhere (e.g. removed in Supabase): fetch the fresh account so the code screen goes away.
      const { error: refreshError } = await supabase.auth.refreshSession()
      return refreshError ? 'Kunne ikke tjekke koden. Prøv igen.' : null
    }
    const res = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })
    if (!res.error) return null
    if (res.error.code === 'mfa_verification_failed') return 'Forkert kode. Prøv igen.'
    return navigator.onLine ? 'Kunne ikke tjekke koden. Prøv igen.' : OFFLINE
  }, [])

  /** Resolves with a message when the user can't be logged out right now (null = logged out). */
  const signOut = useCallback(async (): Promise<string | null> => {
    // Unsaved shopping changes live only on this phone: logging out would wipe them.
    if (household && hasUnsavedListChanges(household.id))
      return 'Indkøbslisten har ændringer, der ikke er gemt endnu. Åbn Indkøb med forbindelse, så de bliver gemt, og prøv så igen.'
    // Local scope: works offline too (the global scope needs the server and keeps the session if it fails).
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) return 'Kunne ikke logge ud. Prøv igen.'
    clearAll()
    setMembers([])
    setHousehold(null)
    return null
  }, [household])

  return (
    <HomeContext.Provider
      value={{
        session,
        ready,
        me,
        household,
        members,
        setupError,
        refreshMembers,
        updateMe,
        signIn,
        signOut,
        needsCode,
        needsSetup,
        verifyCode,
      }}
    >
      {children}
    </HomeContext.Provider>
  )
}
