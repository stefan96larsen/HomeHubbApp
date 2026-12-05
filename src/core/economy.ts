// Økonomi: the month math behind the overview, the bills list and "Mig" (pure, no React or Supabase).
// Amounts in øre; dates as local YYYY-MM-DD strings. See docs/OEKONOMI-PLAN.md.
import { addDays, isoDay, parseDay } from './dates'

/** A transfer moves money from `account_id` to `to_account_id` (0030). */
export type EconomyKind = 'income' | 'expense' | 'transfer'
export type EconomyEvery = 'once' | 'month' | 'quarter' | 'half' | 'year'

/** An account the family made (0030): a name and an owner (null = fælles). Every post is on one. */
export interface EconomyAccount {
  id: string
  household_id: string
  name: string
  owner_id: string | null
  created_at: string
  updated_at: string
}

export interface EconomyItem {
  id: string
  household_id: string
  /** The account it is on; a transfer's "from" account. */
  account_id: string
  /** A transfer's "to" account; null for anything else. */
  to_account_id: string | null
  /** Legacy (before 0030; read by phones that haven't updated): not used for the math. */
  owner_id: string | null
  /** Legacy (before 0030): a fælles income's payer, now a transfer. */
  member_id: string | null
  kind: EconomyKind
  name: string
  category: string | null
  amount: number
  every: EconomyEvery
  /** 'once': the day it was paid. Otherwise the first payment (its day of the month, and its month). */
  start_on: string
  /** Stopped: no payments after this day. */
  end_on: string | null
  /** Aconto / Betalingsservice: the amount can change. */
  varies: boolean
  created_by: string | null
  created_at: string
  /** Changes on every save: an edit only saves over the version it was started from. */
  updated_at: string
}

/** How many months one payment covers. */
export const EVERY_MONTHS: Record<Exclude<EconomyEvery, 'once'>, number> = { month: 1, quarter: 3, half: 6, year: 12 }

/** A calendar month: year and month 1–12. */
export interface YearMonth {
  year: number
  month: number
}

const parts = (day: string) => day.split('-').map(Number) as [number, number, number]
const monthIndex = (ym: YearMonth) => ym.year * 12 + (ym.month - 1)
const daysIn = (ym: YearMonth) => new Date(ym.year, ym.month, 0).getDate()
const iso = (ym: YearMonth, day: number) => `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

export function yearMonthOf(day: string): YearMonth {
  const [year, month] = parts(day)
  return { year, month }
}

export function addMonths(ym: YearMonth, n: number): YearMonth {
  const i = monthIndex(ym) + n
  return { year: Math.floor(i / 12), month: (((i % 12) + 12) % 12) + 1 }
}

/**
 * The day it is paid in this month, or null when it isn't. A regular payment falls on its first payment's day of the
 * month (the 31st becomes the last day of a shorter month), in every month, every 3rd, 6th or 12th month counted from
 * the first payment, and never before the first payment or after `end_on`.
 */
export function paymentIn(item: Pick<EconomyItem, 'every' | 'start_on' | 'end_on'>, ym: YearMonth): string | null {
  const start = yearMonthOf(item.start_on)
  const startDay = parts(item.start_on)[2]
  if (item.every === 'once') return monthIndex(start) === monthIndex(ym) ? item.start_on : null
  const diff = monthIndex(ym) - monthIndex(start)
  if (diff < 0 || diff % EVERY_MONTHS[item.every] !== 0) return null
  const day = iso(ym, Math.min(startDay, daysIn(ym)))
  if (item.end_on && day > item.end_on) return null
  return day
}

/** What a regular post costs (or brings in) per month on average; 0 for a one-off. */
export function perMonth(item: Pick<EconomyItem, 'every' | 'amount'>): number {
  return item.every === 'once' ? 0 : Math.round(item.amount / EVERY_MONTHS[item.every])
}

/** The last payment of a stopped regular post (null when none fell before it stopped). */
function lastPayment(item: Pick<EconomyItem, 'every' | 'start_on' | 'end_on'>): string | null {
  if (!item.end_on) return null
  const first = monthIndex(yearMonthOf(item.start_on))
  for (let ym = yearMonthOf(item.end_on); monthIndex(ym) >= first; ym = addMonths(ym, -1)) {
    const day = paymentIn(item, ym)
    if (day) return day
  }
  return null
}

/**
 * Whether a regular post counts in this month's overview: from its first payment's month until the month of its last
 * payment, so a bill cancelled before this month's payment no longer takes money this month.
 */
export function runsIn(item: Pick<EconomyItem, 'every' | 'start_on' | 'end_on'>, ym: YearMonth): boolean {
  if (item.every === 'once') return false
  if (monthIndex(yearMonthOf(item.start_on)) > monthIndex(ym)) return false
  if (!item.end_on) return true
  const last = lastPayment(item)
  return last !== null && last >= iso(ym, 1)
}

export interface AccountSummary {
  /** Regular incomes per month, plus one-off incomes paid this month. */
  income: number
  /** Transfers into the account (regular per month, one-offs in their month). */
  transferIn: number
  /** Transfers out of the account. */
  transferOut: number
  /** Regular expenses per month (a quarterly bill counts a third every month: what to set aside). */
  fixed: number
  /** One-off expenses paid this month. */
  once: number
  /** income + transferIn − transferOut − fixed − once. */
  left: number
}

/**
 * One account's month. A transfer is taken off its "from" account and added to its "to" account, so adding up every
 * account's `left` counts it once (the family's total is what was earned minus what was spent).
 */
export function accountMonth(items: EconomyItem[], accountId: string, ym: YearMonth): AccountSummary {
  const sum = { income: 0, transferIn: 0, transferOut: 0, fixed: 0, once: 0 }
  for (const it of items) {
    const from = it.account_id === accountId
    const to = it.kind === 'transfer' && it.to_account_id === accountId
    if (!from && !to) continue
    const amount = it.every === 'once' ? (paymentIn(it, ym) ? it.amount : 0) : runsIn(it, ym) ? perMonth(it) : 0
    if (it.kind === 'transfer') {
      if (from) sum.transferOut += amount
      if (to) sum.transferIn += amount
    } else if (it.kind === 'income') sum.income += amount
    else if (it.every === 'once') sum.once += amount
    else sum.fixed += amount
  }
  return { ...sum, left: sum.income + sum.transferIn - sum.transferOut - sum.fixed - sum.once }
}

export interface Bill {
  item: EconomyItem
  day: string
}

/** Regular expenses paid from `today` up to `days` ahead, soonest first (the "Næste regninger" list). */
export function upcomingBills(items: EconomyItem[], today: string, days: number): Bill[] {
  const last = isoDay(addDays(parseDay(today), days))
  const first = yearMonthOf(today)
  const bills: Bill[] = []
  for (let ym = first; monthIndex(ym) <= monthIndex(yearMonthOf(last)); ym = addMonths(ym, 1)) {
    for (const item of items) {
      if (item.kind !== 'expense' || item.every === 'once') continue
      const day = paymentIn(item, ym)
      if (day && day >= today && day <= last) bills.push({ item, day })
    }
  }
  return bills.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.item.name.localeCompare(b.item.name, 'da')))
}
