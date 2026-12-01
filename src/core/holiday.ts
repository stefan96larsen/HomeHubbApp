import { useSyncExternalStore } from 'react'

// Højtidspynt (docs/HOMIE-PLAN.md phase 7): a Santa hat on every toast in December and a seasonal
// greeting on a few days. Per phone, on by default, and like the theme it survives signing out
// (an 'hh-' key, not the cleared 'homehubb:' cache).

export type Hat = 'nissehue'

/** The decoration for a date (the phone's local calendar), whether or not it is turned on. */
export function holiday(now: Date): { hat: Hat | null; greeting: string | null } {
  const month = now.getMonth()
  const day = now.getDate()
  const december = month === 11
  let greeting: string | null = null
  if (december && day <= 23) greeting = 'Glædelig december'
  else if (december && day <= 26) greeting = 'Glædelig jul'
  else if ((december && day === 31) || (month === 0 && day === 1)) greeting = 'Godt nytår'
  return { hat: december ? 'nissehue' : null, greeting }
}

const KEY = 'hh-decor'
const listeners = new Set<() => void>()

export function getDecor(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setDecor(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'off')
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether Højtidspynt is on for this phone; every toast follows the Settings toggle at once. */
export function useDecor(): boolean {
  return useSyncExternalStore(subscribe, getDecor)
}

/** Today's hat, if Højtidspynt is on (null otherwise). */
export function useHolidayHat(): Hat | null {
  const on = useDecor()
  return on ? holiday(new Date()).hat : null
}
