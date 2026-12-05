import { useEffect, useState } from 'react'
import { isoDay } from './dates'
import { useOnResume } from './refresh'

/**
 * Today ("YYYY-MM-DD"), kept current while the page is open over midnight: checked when the app comes back to the
 * front, and on a timer: every `every` ms, or else just after midnight. `active: false` pauses it (a page swiped away);
 * it checks at once when active again.
 */
export function useToday({ active = true, every }: { active?: boolean; every?: number } = {}): string {
  const [today, setToday] = useState(() => isoDay(new Date()))
  useEffect(() => {
    if (!active) return
    const now = () => setToday(isoDay(new Date()))
    now()
    if (every) {
      const t = window.setInterval(now, every)
      return () => window.clearInterval(t)
    }
    let timer = 0
    const schedule = () => {
      const next = new Date()
      next.setHours(24, 0, 5, 0)
      timer = window.setTimeout(() => {
        now()
        schedule()
      }, next.getTime() - Date.now())
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [active, every])
  useOnResume(() => setToday(isoDay(new Date())), active)
  return today
}
