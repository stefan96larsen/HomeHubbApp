/** Local calendar dates as YYYY-MM-DD (no time zones involved). Weeks start on Monday (Denmark). */

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "2026-12-01" -> local Date at noon (safe from DST edges). */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
}

export function mondayOf(d: Date): Date {
  return addDays(d, -((d.getDay() + 6) % 7))
}

/**
 * The week (its Monday, "YYYY-MM-DD") to show when the day moves on from `oldDay` to `newDay` with `shown` on screen:
 * the new current week if the old current week was shown (e.g. Sunday into Monday), else `shown` as it is.
 */
export function weekOnNewDay(shown: string, oldDay: string, newDay: string): string {
  return shown === isoDay(mondayOf(parseDay(oldDay))) ? isoDay(mondayOf(parseDay(newDay))) : shown
}

/** ISO 8601 week number (the one Danish calendars show). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

/** "God morgen" … "God nat" by the phone's local hour (the Hjem screen's greeting). */
export function greeting(now: Date): string {
  const h = now.getHours()
  if (h >= 5 && h < 10) return 'God morgen'
  if (h >= 10 && h < 12) return 'God formiddag'
  if (h >= 12 && h < 17) return 'God eftermiddag'
  if (h >= 17 && h < 23) return 'God aften'
  return 'God nat'
}
