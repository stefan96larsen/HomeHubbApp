import { addDays, isoDay, parseDay } from '../core/dates'

// Drift og brug (Settings, app owners only): what public.app_stats() (0032) returns, and the sums the sheet shows.
// Counts and sizes across every family; never names, items, amounts or a split by family or person.

/** Supabase Free: 500 MB database, 1 GB file storage (CLAUDE.md, "Infrastructure and free-tier limits"). */
export const LIMITS = { dbBytes: 500 * 1024 ** 2, storageBytes: 1024 ** 3 }
/** From this share of a limit the sheet warns (and the owner should be told, CLAUDE.md). */
export const WARN_AT = 0.7
/** No keep-alive ping for this long: something is wrong (the Worker pings daily, GitHub every 2nd day). */
export const PING_LATE_HOURS = 50

/** Bars in a chart: 7 fit the sheet at full tap width (44 px), so the newest (picked) bar is always in view. */
export const CHART_BARS = 7

export type Counter = 'items' | 'receipts' | 'dishes' | 'recipes' | 'todos' | 'todos_done' | 'economy'

export interface AppStats {
  /** The server's day in Denmark, "YYYY-MM-DD". */
  today: string
  db_bytes: number
  storage_bytes: number
  photos: number
  families: number
  people: number
  active_day: number
  active_week: number
  active_month: number
  keepalive_at: string | null
  /** The first day shopping-list rows were counted (they are deleted once bought, so there is no history before). */
  items_since: string | null
  totals: Partial<Record<Counter, number>>
  today_counts: Partial<Record<Counter, number>>
  days: { day: string; active: number | null; db_bytes: number | null }[]
  months: { month: string; receipts: number }[]
  tables: { name: string; bytes: number }[]
}

export interface StatBar {
  key: string
  label: string
  short: string
  value: number
}

const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december']

/** "951 kB", "15,7 MB", "1,2 GB" (powers of 1024, like Supabase's usage page). */
export function formatBytes(bytes: number): string {
  const units = ['B', 'kB', 'MB', 'GB']
  let v = Math.max(0, bytes)
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const digits = i === 0 || v >= 100 ? 0 : 1
  return `${v.toLocaleString('da-DK', { maximumFractionDigits: digits, minimumFractionDigits: 0 })} ${units[i]}`
}

/** "3 %", "0,1 %" or "under 0,1 %": tiny shares still say something. */
export function formatShare(share: number): string {
  const pct = share * 100
  if (pct > 0 && pct < 0.1) return 'under 0,1 %'
  return `${pct.toLocaleString('da-DK', { maximumFractionDigits: pct < 10 ? 1 : 0 })} %`
}

/** "1.234" */
export const count = (n: number | undefined) => (n ?? 0).toLocaleString('da-DK')

/**
 * One bar a day for the last `n` days up to `today`, from the first day with a number (earlier days were before
 * counting began). A missing day in between (the project paused) is 0. `todayValue` replaces today's snapshot
 * (taken late in the day) with the live number.
 */
export function dayBars(days: AppStats['days'], pick: 'active' | 'db_bytes', today: string, todayValue: number, n = CHART_BARS): StatBar[] {
  const byDay = new Map(days.map((d) => [d.day, d[pick]]))
  byDay.set(today, todayValue)
  const end = parseDay(today)
  const out: StatBar[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(end, -i)
    const key = isoDay(d)
    const v = byDay.get(key)
    if ((v === undefined || v === null) && out.length === 0) continue
    out.push({ key, label: `${d.getDate()}. ${MONTHS[d.getMonth()]}`, short: `${d.getDate()}/${d.getMonth() + 1}`, value: v ?? 0 })
  }
  return out
}

/**
 * How fast the database grows: from the oldest snapshot within `days` to now, and how many years the rest of the
 * limit lasts at that pace (null when it doesn't grow, or there is less than a week to go on).
 */
export function growth(
  snapshots: AppStats['days'],
  today: string,
  nowBytes: number,
  limit: number,
): { bytes: number; days: number; years: number | null } | null {
  const first = snapshots.filter((d) => d.db_bytes !== null && d.day < today).sort((a, b) => (a.day < b.day ? -1 : 1))[0]
  if (!first || first.db_bytes === null) return null
  const days = Math.round((parseDay(today).getTime() - parseDay(first.day).getTime()) / 86_400_000)
  const bytes = nowBytes - first.db_bytes
  const perDay = bytes / days
  const years = days >= 7 && perDay > 0 ? Math.max(0, limit - nowBytes) / perDay / 365 : null
  return { bytes, days, years }
}

/** "Vokset 1,2 MB på 20 dage. I det tempo er der plads i ca. 3 år." */
export function growthText(g: NonNullable<ReturnType<typeof growth>>): string {
  const what = g.bytes >= 0 ? `Vokset ${formatBytes(g.bytes)}` : `Skrumpet ${formatBytes(-g.bytes)}`
  const period = g.days === 1 ? 'på 1 dag' : `på ${g.days} dage`
  if (g.years === null) return `${what} ${period}.`
  const months = Math.max(1, Math.round(g.years * 12))
  const left =
    g.years >= 10 ? 'over 10 år' : g.years >= 1 ? `ca. ${Math.round(g.years)} år` : months === 1 ? 'ca. 1 måned' : `ca. ${months} måneder`
  return `${what} ${period}. I det tempo er der plads i ${left}.`
}

/** Receipts per month for the last `n` months up to today's month, from the first month with any. */
export function monthBars(months: AppStats['months'], today: string, n = CHART_BARS): StatBar[] {
  const byMonth = new Map(months.map((m) => [m.month, m.receipts]))
  const [y, m] = today.split('-').map(Number)
  const out: StatBar[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1, 12)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const v = byMonth.get(key)
    if (v === undefined && out.length === 0) continue
    const name = MONTHS[d.getMonth()]
    out.push({ key, label: `${name} ${d.getFullYear()}`, short: name.slice(0, 3), value: v ?? 0 })
  }
  return out
}

/** "7. december 2026" */
export function dayText(day: string): string {
  const d = parseDay(day)
  return `${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** When the keep-alive last ran: "I dag kl. 05.41", "I går kl. 05.41", "3. december kl. 05.41"; and whether it is late. */
export function pingText(at: string | null, now: Date): { text: string; late: boolean } {
  if (!at) return { text: 'Aldrig', late: true }
  const d = new Date(at)
  const time = `kl. ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`
  const day = isoDay(d)
  const text =
    day === isoDay(now)
      ? `I dag ${time}`
      : day === isoDay(addDays(now, -1))
        ? `I går ${time}`
        : `${d.getDate()}. ${MONTHS[d.getMonth()]} ${time}`
  return { text, late: now.getTime() - d.getTime() > PING_LATE_HOURS * 3600_000 }
}

/** The RPC's answer, checked enough that a changed server can't crash the sheet. */
export function parseStats(raw: unknown): AppStats | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<AppStats>
  if (typeof r.today !== 'string' || typeof r.db_bytes !== 'number') return null
  return {
    today: r.today,
    db_bytes: r.db_bytes,
    storage_bytes: r.storage_bytes ?? 0,
    photos: r.photos ?? 0,
    families: r.families ?? 0,
    people: r.people ?? 0,
    active_day: r.active_day ?? 0,
    active_week: r.active_week ?? 0,
    active_month: r.active_month ?? 0,
    keepalive_at: r.keepalive_at ?? null,
    items_since: r.items_since ?? null,
    totals: r.totals ?? {},
    today_counts: r.today_counts ?? {},
    days: Array.isArray(r.days) ? r.days : [],
    months: Array.isArray(r.months) ? r.months : [],
    tables: Array.isArray(r.tables) ? r.tables : [],
  }
}
