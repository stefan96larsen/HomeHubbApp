import { useEffect, useState } from 'react'
import { holiday, useDecor } from './holiday'

// Midnight too: the date decides the seasonal greeting.
const BOUNDARIES = [0, 5, 10, 12, 17, 23] as const

/** "God morgen" … "God nat" for the header, by the phone's local hour. */
export function greeting(now: Date): string {
  const h = now.getHours()
  if (h >= 5 && h < 10) return 'God morgen'
  if (h >= 10 && h < 12) return 'God formiddag'
  if (h >= 12 && h < 17) return 'God eftermiddag'
  if (h >= 17 && h < 23) return 'God aften'
  return 'God nat'
}

/** Milliseconds until the greeting next changes (a few seconds after the hour). */
function msUntilNext(now: Date): number {
  const next = new Date(now)
  const hour = BOUNDARIES.find((h) => h > now.getHours())
  if (hour === undefined) next.setDate(next.getDate() + 1)
  next.setHours(hour ?? BOUNDARIES[0], 0, 5, 0)
  return next.getTime() - now.getTime()
}

/**
 * The current greeting ("Glædelig december" etc. while Højtidspynt is on), kept right while the app
 * stays open and when it comes back from the background.
 */
export function useGreeting(): string {
  const decor = useDecor()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer = 0
    const schedule = () => {
      timer = window.setTimeout(() => {
        setNow(new Date())
        schedule()
      }, msUntilNext(new Date()))
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      setNow(new Date())
      window.clearTimeout(timer)
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return (decor && holiday(now).greeting) || greeting(now)
}
