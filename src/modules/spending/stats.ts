import type { Category } from '../../core/types'
import { addDays, isoDay, type Range } from './periods'
import { buyDays, itemHistories, itemReadiness } from './items'
import type { SpendingReceipt } from './types'

/**
 * Forbrug insights (docs/archive/HOMIE-PLAN.md phase 8). Pure functions, tested in stats.test.ts.
 * Rule: better no insight than a wrong one. Each one needs enough data, and "normal" only counts
 * periods that started after the first scanned receipt (a half-scanned month would look cheap).
 */

type Receipts = readonly Pick<SpendingReceipt, 'bought_on' | 'total_ore'>[]

/** A lone receipt this long before the next one (an old warranty receipt, a mistyped date) is not where scanning began. */
const LONE_GAP_DAYS = 21

/**
 * The day the family started scanning (YYYY-MM-DD), or null: the first receipt followed by another
 * within three weeks, so one stray old receipt doesn't turn empty months into "normal" ones.
 */
export function firstDay(receipts: Receipts): string | null {
  const days = [...new Set(receipts.map((r) => r.bought_on))].sort()
  for (let i = 0; i < days.length - 1; i++) if (gapDays(days[i], days[i + 1]) <= LONE_GAP_DAYS) return days[i]
  return days[days.length - 1] ?? null
}

const gapDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

function sumIn(receipts: Receipts, start: Date, end: Date): number {
  const a = isoDay(start)
  const b = isoDay(end)
  let ore = 0
  for (const r of receipts) if (r.bought_on >= a && r.bought_on < b) ore += r.total_ore
  return ore
}

const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))
const monthStart = (d: Date, back = 0) => new Date(d.getFullYear(), d.getMonth() - back, 1)
const DAY = 86_400_000
const daysIn = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
const daysFrom = (a: string, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.parse(`${a}T00:00:00Z`)) / DAY)

/** ISO 8601 week number (Danish weeks). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7)) // that week's Thursday
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4))
  return 1 + Math.round(((t.getTime() - jan4.getTime()) / DAY - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7)
}

export interface Bar {
  key: string
  /** Full name, for the info line and screen readers ("Uge 47", "Denne uge"). */
  label: string
  /** Axis label. */
  short: string
  ore: number
  /** The period we are in now (not over yet). */
  partial: boolean
  /** Started on or after the first receipt, so its total can be trusted. */
  covered: boolean
}

/** Seven bars fit a phone with every bar a full tap target (≥ 44 px). */
export const MAX_BARS = 7

/** The last weeks (at most `max`), from the week of the first receipt; oldest first. */
export function weekBars(receipts: Receipts, today: Date, max = MAX_BARS): Bar[] {
  const first = firstDay(receipts)
  if (!first) return []
  const now = monday(today)
  const count = Math.round((now.getTime() - monday(new Date(`${first}T12:00:00`)).getTime()) / (7 * DAY)) + 1
  const bars: Bar[] = []
  for (let i = Math.min(max, count) - 1; i >= 0; i--) {
    const start = addDays(now, -7 * i)
    const week = isoWeek(start)
    bars.push({
      key: isoDay(start),
      label: i === 0 ? 'Denne uge' : `Uge ${week}`,
      short: i === 0 ? 'Denne uge' : `Uge ${week}`,
      ore: sumIn(receipts, start, addDays(start, 7)),
      partial: i === 0,
      covered: isoDay(start) >= first,
    })
  }
  return bars
}

/** The last months (at most `max`), from the month of the first receipt; oldest first. */
export function monthBars(receipts: Receipts, today: Date, max = MAX_BARS): Bar[] {
  const first = firstDay(receipts)
  if (!first) return []
  const f = new Date(`${first}T12:00:00`)
  const count = (today.getFullYear() - f.getFullYear()) * 12 + today.getMonth() - f.getMonth() + 1
  const bars: Bar[] = []
  for (let i = Math.min(max, count) - 1; i >= 0; i--) {
    const start = monthStart(today, i)
    const name = start.toLocaleDateString('da-DK', { month: 'long' })
    const otherYear = start.getFullYear() !== today.getFullYear()
    bars.push({
      key: isoDay(start),
      label: i === 0 ? 'Denne måned' : otherYear ? `${name} ${start.getFullYear()}` : name,
      short: i === 0 ? 'Nu' : start.toLocaleDateString('da-DK', { month: 'short' }).replace('.', ''),
      ore: sumIn(receipts, start, monthStart(today, i - 1)),
      partial: i === 0,
      covered: isoDay(start) >= first,
    })
  }
  return bars
}

/** The average of the finished, fully scanned bars; null with fewer than two. */
export function barAverage(bars: readonly Bar[]): number | null {
  const full = bars.filter((b) => b.covered && !b.partial)
  return full.length < 2 ? null : Math.round(full.reduce((s, b) => s + b.ore, 0) / full.length)
}

/** Finished calendar months before this one that started after the first receipt, newest first (at most 6). */
function fullMonths(receipts: Receipts, today: Date): Date[] {
  const first = firstDay(receipts)
  const months: Date[] = []
  if (!first) return months
  for (let k = 1; k <= 6; k++) {
    const start = monthStart(today, k)
    if (isoDay(start) < first) break
    months.push(start)
  }
  return months
}

export interface Pace {
  /** Spent this month so far. */
  spent: number
  /** What a normal month has reached by this day (the marker), or null without a full month to go by. */
  typicalByNow: number | null
  /** A normal month in total. */
  typicalMonth: number | null
  /** Where this month will likely end: spent so far + what a normal month spends after this day. */
  forecast: number | null
}

export function monthPace(receipts: Receipts, today: Date): Pace {
  const start = monthStart(today)
  const tomorrow = addDays(today, 1)
  const spent = sumIn(receipts, start, tomorrow)
  const months = fullMonths(receipts, today)
  if (!months.length) return { spent, typicalByNow: null, typicalMonth: null, forecast: null }
  let byNow = 0
  let total = 0
  // "By now" = as far through each normal month as we are through this one (28 Feb ≙ 31 Jan).
  const share = today.getDate() / daysIn(today)
  for (const m of months) {
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 1)
    const cut = Math.min(daysIn(m), Math.max(1, Math.round(share * daysIn(m))))
    byNow += sumIn(receipts, m, new Date(m.getFullYear(), m.getMonth(), cut + 1))
    total += sumIn(receipts, m, end)
  }
  const typicalByNow = Math.round(byNow / months.length)
  const typicalMonth = Math.round(total / months.length)
  return { spent, typicalByNow, typicalMonth, forecast: Math.max(spent, spent + typicalMonth - typicalByNow) }
}

/** Amounts in a forecast are rough: whole 10 kr under 1.000 kr, whole 100 kr above. */
export function roughOre(ore: number): number {
  const step = ore >= 100_000 ? 10_000 : 1_000
  return Math.round(ore / step) * step
}

type FullReceipt = Pick<SpendingReceipt, 'bought_on' | 'total_ore' | 'lines'>

function categoryShares(receipts: readonly FullReceipt[], names: Map<string, string>, from: string, to: string) {
  const byCat = new Map<string, number>()
  let total = 0
  let receiptsTotal = 0
  for (const r of receipts) {
    if (r.bought_on < from || r.bought_on >= to) continue
    receiptsTotal += r.total_ore
    for (const l of r.lines) {
      if (l.amount_ore <= 0) continue
      total += l.amount_ore
      if (l.category_id && names.has(l.category_id)) byCat.set(l.category_id, (byCat.get(l.category_id) ?? 0) + l.amount_ore)
    }
  }
  // Receipts saved as a total only have no lines: shares from the few with lines would mislead.
  return { byCat, total, covered: receiptsTotal > 0 && total >= MIN_LINE_COVERAGE * receiptsTotal }
}

export interface CategoryDeltas {
  /** Category id → how much bigger (+) or smaller (−) its share is than normal, in whole %. Only clear ones. */
  deltas: Map<string, number>
  /** The category that grew most, with what was bought most in it. */
  insight: { name: string; pct: number; top: string[] } | null
}

const MIN_DELTA = 15
/** At least this part of the receipts' totals must be read as lines before shares are compared. */
const MIN_LINE_COVERAGE = 0.7

/**
 * Each category's share of the shopping in `range`, compared with its share in the normal month
 * (the full months before this one; at least two). Shares, so a half-gone month compares fairly.
 */
export function categoryDeltas(
  receipts: readonly FullReceipt[],
  categories: readonly Category[],
  range: Range,
  today: Date,
): CategoryDeltas {
  const none: CategoryDeltas = { deltas: new Map(), insight: null }
  const months = fullMonths(receipts, today)
  const inRange = receipts.filter((r) => r.bought_on >= range.start && r.bought_on < range.end)
  if (months.length < 2 || inRange.length < 4) return none
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const normal = categoryShares(receipts, names, isoDay(months[months.length - 1]), isoDay(monthStart(today)))
  const now = categoryShares(inRange, names, range.start, range.end)
  if (!normal.covered || !now.covered) return none

  const deltas = new Map<string, number>()
  let best: [string, number] | null = null
  for (const [id, ore] of normal.byCat) {
    const normalShare = ore / normal.total
    if (normalShare < 0.05) continue // small categories swing too much to mean anything
    const pct = Math.round(((now.byCat.get(id) ?? 0) / now.total / normalShare - 1) * 100)
    if (Math.abs(pct) < MIN_DELTA) continue
    deltas.set(id, pct)
    if (pct > 0 && (!best || pct > best[1])) best = [id, pct]
  }
  if (!best) return { deltas, insight: null }
  const items = new Map<string, number>()
  for (const r of inRange)
    for (const l of r.lines)
      if (l.category_id === best[0] && l.amount_ore > 0) {
        const name = l.name.trim()
        items.set(name, (items.get(name) ?? 0) + l.amount_ore)
      }
  const top = [...items.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([n]) => n.toLocaleLowerCase('da'))
  return { deltas, insight: { name: names.get(best[0]) ?? '', pct: best[1], top } }
}

export interface StoreBasket {
  name: string
  trips: number
  /** Average receipt total per trip. */
  avg_ore: number
}

/** Average basket per store in a range, for stores visited at least twice; most visited first. Grouped by name, so a receipt matched to a store and one that wasn't still count as one store. */
export function storeBaskets(
  receipts: readonly Pick<SpendingReceipt, 'bought_on' | 'total_ore' | 'store_id' | 'store_name'>[],
  range: Range,
): StoreBasket[] {
  const by = new Map<string, { name: string; trips: number; ore: number }>()
  for (const r of receipts) {
    const name = r.store_name?.trim()
    if (!name || r.bought_on < range.start || r.bought_on >= range.end) continue
    const key = name.toLocaleLowerCase('da')
    const s = by.get(key) ?? { name, trips: 0, ore: 0 }
    s.trips += 1
    s.ore += r.total_ore
    by.set(key, s)
  }
  return [...by.values()]
    .filter((s) => s.trips >= 2)
    .sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name, 'da'))
    .slice(0, 5)
    .map((s) => ({ name: s.name, trips: s.trips, avg_ore: Math.round(s.ore / s.trips) }))
}

/** The stores card outside År: the last three calendar months (this one included). */
export function storeWindow(today: Date): Range {
  return { start: isoDay(monthStart(today, 2)), end: '9999-12-31' }
}

export const WEEKDAYS = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'] as const

export interface Weekdays {
  /** Trips per weekday, Monday first. */
  counts: number[]
  total: number
  /** The clear big shopping day (index into WEEKDAYS), or null when trips are spread out. */
  peak: number | null
}

const WEEKDAY_MIN_TRIPS = 12
const WEEKDAY_MIN_DAYS = 28

/** Which weekdays the family shops on; null until there are ~4 weeks and 12 trips to go by. */
export function weekdays(receipts: Receipts, today: Date): Weekdays | null {
  const first = firstDay(receipts)
  if (!first || receipts.length < WEEKDAY_MIN_TRIPS || daysFrom(first, today) < WEEKDAY_MIN_DAYS) return null
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (const r of receipts) counts[(new Date(`${r.bought_on}T12:00:00`).getDay() + 6) % 7] += 1
  const max = Math.max(...counts)
  const peak = counts.indexOf(max)
  const clear = counts.filter((c) => c === max).length === 1 && max >= 1.4 * (receipts.length / 7)
  return { counts, total: receipts.length, peak: clear ? peak : null }
}

export interface Step {
  label: string
  ready: boolean
  /** When it comes, for the ones not ready yet. */
  when: string
}

/** "Toasten lærer jer at kende": which insights are ready, and when the rest come. */
export function readiness(
  receipts: readonly Pick<SpendingReceipt, 'bought_on' | 'total_ore' | 'store_id' | 'store_name' | 'lines'>[],
  today: Date,
): {
  weeks: number
  steps: Step[]
} {
  const first = firstDay(receipts)
  const weeks = first ? Math.floor(daysFrom(first, today) / 7) : 0
  const full = fullMonths(receipts, today)
  const months = full.length
  // Category comparison also needs the normal months read as lines (not just totals), like categoryDeltas.
  const items = itemReadiness(itemHistories(receipts, today), buyDays(receipts, today))
  const linesRead = months >= 2 && categoryShares(receipts, new Map(), isoDay(full[full.length - 1]), isoDay(monthStart(today))).covered
  return {
    weeks,
    steps: [
      { label: 'Uge for uge', ready: weekBars(receipts, today).length >= 2, when: 'Efter 2 uger' },
      { label: 'Jeres tempo i måneden', ready: months >= 1, when: 'Efter en hel måned' },
      {
        label: 'Kategorier mod en normal måned',
        ready: linesRead,
        when: months >= 2 ? 'Når de fleste kvitteringer er læst med varer' : 'Efter 2 hele måneder',
      },
      {
        label: 'Gennemsnitlig kurv pr. butik',
        ready: storeBaskets(receipts, storeWindow(today)).length > 0,
        when: 'Når I har handlet samme sted 2 gange',
      },
      { label: 'Hvornår I handler', ready: weekdays(receipts, today) !== null, when: 'Efter ca. 4 uger og 12 ture' },
      { label: 'Prisvagt', ready: items.prices, when: 'Når I har købt det samme 2 gange' },
      { label: 'Hvor er det billigst', ready: items.cheapest, when: 'Når I har købt jeres faste varer 2 steder' },
      { label: 'Jeres rytme', ready: items.rhythm, when: 'Når I har købt det samme 4 gange' },
    ],
  }
}
