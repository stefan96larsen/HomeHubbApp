import type { Category } from '../../core/types'
import type { SpendingReceipt } from './types'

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
  categories: { key: string; name: string; ore: number }[]
  /** Part of the receipt totals no line accounts for (unread lines). */
  unassigned_ore: number
  topItems: { name: string; count: number; ore: number }[]
}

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
  const shown = sorted.slice(0, MAX_CATEGORIES).map(([key, ore]) => ({ key, name: names.get(key) ?? '', ore }))
  const rest = sorted.slice(MAX_CATEGORIES).reduce((s, [, ore]) => s + ore, 0) + Math.max(0, byCat.get('other') ?? 0)
  if (rest > 0) shown.push({ key: 'other', name: 'Andet', ore: rest })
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
