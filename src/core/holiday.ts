import { useSyncExternalStore } from 'react'

// Højtidspynt (docs/archive/HOMIE-PLAN.md phase 7): a Santa hat on every toast in December. Per phone, on by default, and like the theme it survives signing out
// (an 'hh-' key, not the cleared 'homehubb:' cache).

export type Hat = 'nissehue'

/** The decoration for a date (the phone's local calendar), whether or not it is turned on. */
export function holiday(now: Date): { hat: Hat | null } {
  return { hat: now.getMonth() === 11 ? 'nissehue' : null }
}

const KEY = 'hh-decor'
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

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
  notify()
}

/** Milliseconds to just after the next local midnight. */
function msToMidnight(now: Date): number {
  const next = new Date(now)
  next.setHours(24, 0, 5, 0)
  return next.getTime() - now.getTime()
}

// One shared clock for every toast on screen: re-checked at midnight and when the app comes back,
// so mounted (memoised) rows get their hat on 1 December and lose it on 1 January.
let midnight = 0
function startClock() {
  const schedule = () => {
    midnight = window.setTimeout(() => {
      notify()
      schedule()
    }, msToMidnight(new Date()))
  }
  schedule()
  document.addEventListener('visibilitychange', notify)
}
function stopClock() {
  window.clearTimeout(midnight)
  document.removeEventListener('visibilitychange', notify)
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) startClock()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stopClock()
  }
}

/** Whether Højtidspynt is on for this phone; every toast follows the Settings toggle at once. */
export function useDecor(): boolean {
  return useSyncExternalStore(subscribe, getDecor)
}

const currentHat = (): Hat | null => (getDecor() ? holiday(new Date()).hat : null)

/** Today's hat, if Højtidspynt is on (null otherwise). */
export function useHolidayHat(): Hat | null {
  return useSyncExternalStore(subscribe, currentHat)
}
