import { isoWeek } from '../../core/dates'
import type { Category } from '../../core/types'
import type { SpendingLine, SpendingReceipt } from './types'

/** Spending summaries per week / month / year. Pure functions (periods.test.ts). Dates are local YYYY-MM-DD. */

export type PeriodKind = 'week' | 'month' | 'year'
export interface Range {
  /** inclusive */
  start: string
  /** exclusive */
  end: string
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const daysBetween = (a: Date, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000)

function startOf(kind: PeriodKind, today: Date): Date {
  if (kind === 'year') return new Date(today.getFullYear(), 0, 1)
  if (kind === 'month') return new Date(today.getFullYear(), today.getMonth(), 1)
  const monday = (today.getDay() + 6) % 7 // weeks start on Monday in Denmark
  return addDays(today, -monday)
}

/** The current week (Mon–Sun), calendar month or calendar year. */
export function periodRange(kind: PeriodKind, today: Date): Range {
  const start = startOf(kind, today)
  const end =
    kind === 'year'
      ? new Date(start.getFullYear() + 1, 0, 1)
      : kind === 'month'
        ? new Date(start.getFullYear(), start.getMonth() + 1, 1)
        : addDays(start, 7)
  return { start: isoDay(start), end: isoDay(end) }
}

/** The first day of the period `n` steps from the one containing `day` (n < 0 = back in time). */
export function shiftPeriod(kind: PeriodKind, day: Date, n: number): Date {
  const start = startOf(kind, day)
  if (kind === 'year') return new Date(start.getFullYear() + n, 0, 1)
  if (kind === 'month') return new Date(start.getFullYear(), start.getMonth() + n, 1)
  return addDays(start, 7 * n)
}

/** The whole period before `range` (to compare a period that is over with the one before it). */
export function previousRange(kind: PeriodKind, range: Range): Range {
  return periodRange(kind, shiftPeriod(kind, localDay(range.start), -1))
}

/** Whether `today` lies in `range`. */
export const isNow = (range: Range, today: Date) => inRange(isoDay(today), range)

const localDay = (day: string) => new Date(`${day}T12:00:00`)
const shortDate = (d: Date, withMonth = true) =>
  withMonth ? d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }) : `${d.getDate()}.`
const monthName = (d: Date) => d.toLocaleDateString('da-DK', { month: 'long' })
const upper = (s: string) => s.charAt(0).toLocaleUpperCase('da') + s.slice(1)

export interface PeriodName {
  /** The stepper's title: "Denne uge", "Uge 47", "November", "2025". */
  title: string
  /** The muted line under it. */
  sub: string
  /** In running text after "end"/"i": "uge 47", "november", "november 2025", "2025". */
  name: string
}

/** How a period reads in Danish, relative to `today` (this week, this year …). */
export function periodName(kind: PeriodKind, range: Range, today: Date): PeriodName {
  const start = localDay(range.start)
  const now = isNow(range, today)
  const otherYear = start.getFullYear() !== today.getFullYear()
  if (kind === 'year') {
    const year = String(start.getFullYear())
    return { title: now ? 'I år' : year, sub: now ? year : 'Hele året', name: year }
  }
  if (kind === 'month') {
    const name = otherYear ? `${monthName(start)} ${start.getFullYear()}` : monthName(start)
    return { title: now ? 'Denne måned' : upper(monthName(start)), sub: now ? upper(name) : String(start.getFullYear()), name }
  }
  const end = addDays(start, 6)
  const week = `uge ${isoWeek(start)}`
  const dates = `${shortDate(start, start.getMonth() !== end.getMonth())}–${shortDate(end)}${otherYear ? ` ${end.getFullYear()}` : ''}`
  return {
    title: now ? 'Denne uge' : upper(week),
    sub: now ? `${upper(week)}, ${dates}` : dates,
    name: otherYear ? `${week}, ${end.getFullYear()}` : week,
  }
}

/**
 * The previous period, but only as many days into it as we are into this one,
 * so on 3 December we compare 1–3 December with 1–3 November (not all of November).
 */
export function previousToDate(kind: PeriodKind, today: Date): Range {
  const start = startOf(kind, today)
  const prevStart =
    kind === 'year'
      ? new Date(start.getFullYear() - 1, 0, 1)
      : kind === 'month'
        ? new Date(start.getFullYear(), start.getMonth() - 1, 1)
        : addDays(start, -7)
  // A year matches the date (1 March ↔ 1 March, also across 29 February); weeks and months count days.
  const prevEnd =
    kind === 'year'
      ? // 29 February → 28 February the year before (not 1 March).
        new Date(
          today.getFullYear() - 1,
          today.getMonth(),
          Math.min(today.getDate(), new Date(today.getFullYear() - 1, today.getMonth() + 1, 0).getDate()) + 1,
        )
      : addDays(prevStart, daysBetween(start, today) + 1)
  return { start: isoDay(prevStart), end: isoDay(prevEnd < start ? prevEnd : start) }
}

const inRange = (day: string, r: Range) => day >= r.start && day < r.end

export interface Summary {
  total_ore: number
  receipts: SpendingReceipt[]
  /** Biggest categories first; at most 6 named, the rest grouped as "Andet". */
  categories: SummaryCategory[]
  /** Part of the receipt totals no line accounts for (unread lines). */
  unassigned_ore: number
  topItems: { name: string; count: number; ore: number }[]
}

export interface SummaryCategory {
  key: string
  name: string
  ore: number
  /** The categories behind the row, for categoryItems: one id, or for "Andet" the small ones and NO_CATEGORY. */
  ids: string[]
}

/** Lines without a category (or with one that no longer exists). */
export const NO_CATEGORY = ''

const MAX_CATEGORIES = 6
const MAX_ITEMS = 5

export function summarise(all: SpendingReceipt[], categories: Category[], range: Range): Summary {
  const receipts = all
    .filter((r) => inRange(r.bought_on, range))
    .sort((a, b) => b.bought_on.localeCompare(a.bought_on) || b.created_at.localeCompare(a.created_at))
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const byCat = new Map<string, number>()
  const byItem = new Map<string, { name: string; count: number; ore: number }>()
  let unassigned = 0
  for (const r of receipts) {
    let lineSum = 0
    for (const l of r.lines) {
      lineSum += l.amount_ore
      const key = l.category_id && names.has(l.category_id) ? l.category_id : 'other'
      byCat.set(key, (byCat.get(key) ?? 0) + l.amount_ore)
      if (l.amount_ore > 0 && l.name !== 'Pantretur') {
        const k = l.name.trim().toLocaleLowerCase('da')
        const item = byItem.get(k) ?? { name: l.name, count: 0, ore: 0 }
        item.count += 1
        item.ore += l.amount_ore
        byItem.set(k, item)
      }
    }
    unassigned += Math.max(0, r.total_ore - lineSum)
  }
  const sorted = [...byCat.entries()].filter(([key, ore]) => key !== 'other' && ore > 0).sort((a, b) => b[1] - a[1])
  const shown: SummaryCategory[] = sorted
    .slice(0, MAX_CATEGORIES)
    .map(([key, ore]) => ({ key, name: names.get(key) ?? '', ore, ids: [key] }))
  const folded = sorted.slice(MAX_CATEGORIES)
  const loose = byCat.get('other') ?? 0 // with discounts it can be below zero: then it isn't shown
  const rest = folded.reduce((s, [, ore]) => s + ore, 0) + Math.max(0, loose)
  const ids = [...folded.map(([key]) => key), ...(loose > 0 ? [NO_CATEGORY] : [])]
  if (rest > 0) shown.push({ key: 'other', name: 'Andet', ore: rest, ids })
  return {
    total_ore: receipts.reduce((s, r) => s + r.total_ore, 0),
    receipts,
    categories: shown,
    unassigned_ore: unassigned,
    topItems: [...byItem.values()].sort((a, b) => b.ore - a.ore || b.count - a.count).slice(0, MAX_ITEMS),
  }
}

/** Total spent in a range (for the comparison line). */
export function totalIn(all: SpendingReceipt[], range: Range): number {
  return all.filter((r) => inRange(r.bought_on, range)).reduce((s, r) => s + r.total_ore, 0)
}

/** One purchase of an item: the line and the receipt it is on. */
export interface Buy {
  line: SpendingLine
  receipt: SpendingReceipt
}

export interface ItemTotal {
  /** nameKey-like key: the trimmed, lower-case name. */
  key: string
  name: string
  ore: number
  buys: Buy[]
}

export interface CategoryGroup {
  /** A category id, or NO_CATEGORY. */
  id: string
  name: string
  ore: number
  /** Biggest first (discounts, which are negative, last). */
  items: ItemTotal[]
}

/**
 * What was bought in `ids` (category ids and/or NO_CATEGORY) in a range: per category its items, grouped
 * by name, newest purchase first. Groups are biggest first, "Uden kategori" last.
 */
export function categoryItems(all: SpendingReceipt[], categories: Category[], range: Range, ids: string[]): CategoryGroup[] {
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const wanted = new Set(ids)
  const groups = new Map<string, Map<string, ItemTotal>>()
  const receipts = all
    .filter((r) => inRange(r.bought_on, range))
    .sort((a, b) => b.bought_on.localeCompare(a.bought_on) || b.created_at.localeCompare(a.created_at))
  for (const receipt of receipts)
    for (const line of receipt.lines) {
      const id = line.category_id && names.has(line.category_id) ? line.category_id : NO_CATEGORY
      if (!wanted.has(id)) continue
      const items = groups.get(id) ?? new Map<string, ItemTotal>()
      groups.set(id, items)
      const key = line.name.trim().toLocaleLowerCase('da')
      const item = items.get(key) ?? { key, name: line.name.trim(), ore: 0, buys: [] }
      item.ore += line.amount_ore
      item.buys.push({ line, receipt })
      items.set(key, item)
    }
  return [...groups.entries()]
    .map(([id, items]) => ({
      id,
      name: id === NO_CATEGORY ? 'Uden kategori' : (names.get(id) ?? ''),
      ore: [...items.values()].reduce((s, i) => s + i.ore, 0),
      items: [...items.values()].sort((a, b) => b.ore - a.ore || a.name.localeCompare(b.name, 'da')),
    }))
    .sort((a, b) => Number(a.id === NO_CATEGORY) - Number(b.id === NO_CATEGORY) || b.ore - a.ore)
}

/** Receipts in a range whose total is more than their lines add up to (not read as lines), with the part missing. */
export function unassigned(all: SpendingReceipt[], range: Range): { receipt: SpendingReceipt; ore: number }[] {
  return all
    .filter((r) => inRange(r.bought_on, range))
    .map((receipt) => ({ receipt, ore: receipt.total_ore - receipt.lines.reduce((s, l) => s + l.amount_ore, 0) }))
    .filter((x) => x.ore > 0)
    .sort((a, b) => b.receipt.bought_on.localeCompare(a.receipt.bought_on) || b.receipt.created_at.localeCompare(a.receipt.created_at))
}
