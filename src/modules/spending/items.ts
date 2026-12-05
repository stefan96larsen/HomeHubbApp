import { nameKey } from '../../core/amount'
import { addDays, isoDay } from './periods'
import type { SpendingLine, SpendingReceipt } from './types'

/**
 * Forbrug v2 (docs/archive/HOMIE-PLAN.md phase 9): what each item cost and how often it is bought, from the
 * receipt lines. Items match by their read name (the receipt reader writes plain Danish names, so the
 * same product reads the same) plus unit: per kg and per litre never mix with per piece.
 * Pure and tested (items.test.ts). Better no insight than a wrong one.
 */

type Line = Pick<SpendingLine, 'name' | 'quantity' | 'unit' | 'amount_ore' | 'category_id'>
type Receipt = Pick<SpendingReceipt, 'bought_on' | 'store_name'> & { lines: readonly Line[] }

export interface Purchase {
  day: string
  store: string | null
  /** Price per piece, or per kg / l for weighed and measured items. */
  unitOre: number
}

export interface ItemHistory {
  key: string
  name: string
  /** 'kg' | 'l' | null (per piece). */
  unit: 'kg' | 'l' | null
  category_id: string | null
  /** Oldest first. */
  purchases: Purchase[]
}

/** The last half year: older prices and habits say little about now. */
const WINDOW_DAYS = 183
const RECENT_DAYS = 30
const SKIP = /^(pant|rabat|returpant|flaskepant|pantretur)\b/i

const TO_BASE: Record<string, ['kg' | 'l', number]> = {
  kg: ['kg', 1],
  g: ['kg', 1000],
  l: ['l', 1],
  dl: ['l', 10],
  cl: ['l', 100],
  ml: ['l', 1000],
}
const PIECES = /^(stk\.?|x|pcs|pk|pakker?|bakker?|poser?|ds|dåser?)$/i

/** A line's price per piece / kg / l, or null when it can't be told (a weight without the amount). */
export function unitPrice(l: Line): { unit: 'kg' | 'l' | null; ore: number } | null {
  if (l.amount_ore <= 0) return null
  const u = l.unit?.trim().toLowerCase().replace(/\.$/, '') || null
  const q = l.quantity !== null && l.quantity > 0 ? l.quantity : null
  if (u && TO_BASE[u]) {
    if (q === null) return null
    const [unit, per] = TO_BASE[u]
    return { unit, ore: Math.round((l.amount_ore / q) * per) }
  }
  if (u && !PIECES.test(u)) return null
  return { unit: null, ore: Math.round(l.amount_ore / (q ?? 1)) }
}

const storeOf = (name: string | null) => name?.trim() || null

/** Every item bought in the last half year, with its purchases. */
export function itemHistories(receipts: readonly Receipt[], today: Date): ItemHistory[] {
  const since = isoDay(addDays(today, -WINDOW_DAYS))
  const by = new Map<string, ItemHistory>()
  for (const r of receipts) {
    if (r.bought_on < since) continue
    for (const l of r.lines) {
      const name = l.name.trim()
      if (!name || SKIP.test(name)) continue
      const price = unitPrice(l)
      if (!price) continue
      const key = `${nameKey(name)}|${price.unit ?? ''}`
      const h = by.get(key) ?? { key, name, unit: price.unit, category_id: l.category_id, purchases: [] }
      h.purchases.push({ day: r.bought_on, store: storeOf(r.store_name), unitOre: price.ore })
      if (!h.category_id) h.category_id = l.category_id
      by.set(key, h)
    }
  }
  for (const h of by.values()) h.purchases.sort((a, b) => a.day.localeCompare(b.day))
  return [...by.values()]
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000)

export interface PriceChange {
  name: string
  unit: 'kg' | 'l' | null
  now: number
  before: number
  /** Whole %, + dearer, − cheaper. */
  pct: number
  /** The store both prices are from, or null when compared across stores. */
  store: string | null
}

const MIN_CHANGE_PCT = 8
const MIN_CHANGE_ORE = 200
/**
 * Beyond this it is most likely another size or kind under the same name ("Ost": a 200 g pack and a
 * 1 kg block), not a price change. Same limit between stores.
 */
const MAX_SAME_ITEM_RATIO = 1.5

/**
 * Prisvagt: items bought in the last 30 days whose price moved clearly against what they usually cost,
 * from the same store when there is an earlier purchase there. Biggest change first.
 */
export function priceChanges(items: readonly ItemHistory[], today: Date): PriceChange[] {
  const recent = isoDay(addDays(today, -RECENT_DAYS))
  const out: PriceChange[] = []
  for (const h of items) {
    const last = h.purchases[h.purchases.length - 1]
    if (!last || last.day < recent) continue
    const earlier = h.purchases.filter((p) => p.day < last.day)
    const same = earlier.filter((p) => p.store !== null && p.store.toLocaleLowerCase('da') === last.store?.toLocaleLowerCase('da'))
    const base = same.length ? same : earlier
    if (!base.length) continue
    const before = median(base.map((p) => p.unitOre))
    const diff = last.unitOre - before
    const pct = Math.round((diff / before) * 100)
    if (Math.abs(pct) < MIN_CHANGE_PCT || Math.abs(diff) < MIN_CHANGE_ORE) continue
    if (Math.max(last.unitOre, before) > MAX_SAME_ITEM_RATIO * Math.min(last.unitOre, before)) continue
    out.push({ name: h.name, unit: h.unit, now: last.unitOre, before, pct, store: same.length ? last.store : null })
  }
  return out.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
}

export interface StorePrices {
  name: string
  unit: 'kg' | 'l' | null
  /** Usual price per store, cheapest first. */
  prices: { store: string; ore: number }[]
}

export interface Cheapest {
  /** The items with the biggest price gap between stores (at most three). */
  items: StorePrices[]
  /** The store that is cheapest on most of the regular items, when there are at least three to go by. */
  best: { store: string; wins: number; of: number } | null
}

/** Hvor er det billigst: regular items (bought ≥ 3 times) bought in at least two stores. */
export function cheapest(items: readonly ItemHistory[]): Cheapest {
  const compared: StorePrices[] = []
  for (const h of items) {
    if (h.purchases.length < 3) continue
    const byStore = new Map<string, { store: string; prices: number[] }>()
    for (const p of h.purchases) {
      if (!p.store) continue
      const k = p.store.toLocaleLowerCase('da')
      const s = byStore.get(k) ?? { store: p.store, prices: [] }
      s.prices.push(p.unitOre)
      byStore.set(k, s)
    }
    if (byStore.size < 2) continue
    const prices = [...byStore.values()].map((s) => ({ store: s.store, ore: median(s.prices) })).sort((a, b) => a.ore - b.ore)
    if (prices[prices.length - 1].ore > MAX_SAME_ITEM_RATIO * prices[0].ore) continue // likely different products
    compared.push({ name: h.name, unit: h.unit, prices })
  }
  const wins = new Map<string, { store: string; wins: number }>()
  for (const c of compared) {
    if (c.prices[0].ore === c.prices[1].ore) continue // a tie: nobody wins
    const k = c.prices[0].store.toLocaleLowerCase('da')
    const w = wins.get(k) ?? { store: c.prices[0].store, wins: 0 }
    w.wins += 1
    wins.set(k, w)
  }
  const top = [...wins.values()].sort((a, b) => b.wins - a.wins)
  const clear = top.length > 0 && (top.length === 1 || top[0].wins > top[1].wins)
  const gap = (c: StorePrices) => c.prices[c.prices.length - 1].ore - c.prices[0].ore
  return {
    items: compared
      .filter((c) => gap(c) > 0)
      .sort((a, b) => gap(b) - gap(a))
      .slice(0, 3),
    best: compared.length >= 3 && clear ? { store: top[0].store, wins: top[0].wins, of: compared.length } : null,
  }
}

export interface Due {
  key: string
  name: string
  category_id: string | null
  /** Usually bought every … days. */
  every: number
  /** Days since it was last bought. */
  since: number
}

const RHYTHM_MIN_DAYS = 4

/**
 * The days each item was bought in the last half year, by name only: the rhythm needs no price, so a
 * line without a weight still counts, and bananas by the kilo and by the piece are one item.
 */
export function buyDays(
  receipts: readonly Receipt[],
  today: Date,
): Map<string, { name: string; category_id: string | null; days: string[] }> {
  const since = isoDay(addDays(today, -WINDOW_DAYS))
  const by = new Map<string, { name: string; category_id: string | null; days: Set<string> }>()
  for (const r of receipts) {
    if (r.bought_on < since) continue
    for (const l of r.lines) {
      const name = l.name.trim()
      if (!name || SKIP.test(name) || l.amount_ore <= 0) continue
      const k = nameKey(name)
      const b = by.get(k) ?? { name, category_id: l.category_id, days: new Set<string>() }
      b.days.add(r.bought_on)
      if (!b.category_id) b.category_id = l.category_id
      by.set(k, b)
    }
  }
  return new Map([...by].map(([k, b]) => [k, { name: b.name, category_id: b.category_id, days: [...b.days].sort() }]))
}

/** Jeres rytme: items bought on ≥ 4 different days whose usual gap has passed; the most overdue first. */
export function dueItems(bought: ReturnType<typeof buyDays>, today: Date): Due[] {
  const now = dayNumber(isoDay(today))
  const out: Due[] = []
  for (const [key, { name, category_id, days }] of bought) {
    if (days.length < RHYTHM_MIN_DAYS) continue
    const gaps = days.slice(1).map((d, i) => dayNumber(d) - dayNumber(days[i]))
    const every = median(gaps)
    if (every < 2 || every > 60) continue
    const since = now - dayNumber(days[days.length - 1])
    // Overdue by more than three gaps: probably stopped buying it, not forgotten.
    if (since >= every && since <= every * 3) out.push({ key, name, category_id, every, since })
  }
  return out.sort((a, b) => b.since / b.every - a.since / a.every).slice(0, 5)
}

/** For "Toasten lærer jer at kende". */
export function itemReadiness(items: readonly ItemHistory[], bought: ReturnType<typeof buyDays>) {
  return {
    prices: items.some((h) => new Set(h.purchases.map((p) => p.day)).size >= 2),
    cheapest: cheapest(items).items.length > 0,
    rhythm: [...bought.values()].some((b) => b.days.length >= RHYTHM_MIN_DAYS),
  }
}

/** "hver 4. dag", "hver uge", "hver 2. uge". */
export function everyText(days: number): string {
  if (days % 7 === 0) return days === 7 ? 'hver uge' : `hver ${days / 7}. uge`
  return `hver ${days}. dag`
}
