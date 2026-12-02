import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Household, Member } from './types'

export interface HomeState {
  session: Session | null
  ready: boolean
  me: Member | null
  household: Household | null
  members: Member[]
  /** Set when the logged-in user has no household membership row. */
  setupError: string | null
  refreshMembers: () => Promise<void>
  updateMe: (patch: Partial<Pick<Member, 'display_name' | 'color' | 'figure_sex' | 'birth_year'>>) => Promise<string | null>
  /** Returns an error message, or null on success. */
  signIn: (email: string, password: string) => Promise<string | null>
  /** Resolves with a reason when logging out isn't possible right now; null = logged out. */
  signOut: () => Promise<string | null>
  /** An admin requires two-step login and this person hasn't set it up yet (the app shows only the set-up screen). */
  needsSetup: boolean
  /** Two-step login is on and this session still needs the 6-digit code (the app shows only the code screen). */
  needsCode: boolean
  /** Checks the 6-digit code; an error message, or null when the session is now fully signed in. */
  verifyCode: (code: string) => Promise<string | null>
}

export const HomeContext = createContext<HomeState | null>(null)

export function useHome(): HomeState {
  const ctx = useContext(HomeContext)
  if (!ctx) throw new Error('useHome must be used inside <HomeProvider>')
  return ctx
}
