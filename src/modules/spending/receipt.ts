import { addDays, isoDay } from '../../core/dates'
import type { Category, Store } from '../../core/types'
import type { DraftLine, ReadReceipt, SpendingReceipt } from './types'

/**
 * Turning what the AI read into clean receipt lines. The model is asked for the
 * raw printed lines; the fiddly Danish-receipt rules live here, in plain,
 * tested code instead of in a prompt. Pure functions (receipt.test.ts).
 */

/** "12,95" / "1.234,50" / "-3" -> øre; null if not an amount. */
export function parseKr(text: string): number | null {
  let s = text.trim().replace(/\s|kr\.?/gi, '')
  if (!s) return null
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^-?[1-9]\d{0,2}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '') // "1.234" is Danish thousands, not 1,23
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** 1295 -> "12,95 kr"; whole: 124300 -> "1.243 kr". */
export function formatKr(ore: number, whole = false): string {
  const kr = ore / 100
  const text = kr.toLocaleString('da-DK', whole ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${text} kr`
}

/** For an input field: 1295 -> "12,95". */
export function krInput(ore: number): string {
  return (ore / 100).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })
}

// Not products. Payment, card, member and cashier lines are also removed by the
// receipt Worker (worker/privacy.ts); repeated here so the app never saves them.
const JUNK =
  /\b(?:sub)?total\b|\bi alt\b|at betale|\bmoms\b|dankort|mobile ?pay|kontant|byttepenge|\bvisa\b|mastercard|kortnr|kort nr|\bpoint\b|bonus|afrunding|\bmedlems?(?:nr|nummer|kort)?\b|kunde ?nr|kundenummer|ekspedient|betjent af|kasserer|\bterminal\b|transaktion|autorisation/i
const DISCOUNT = /rabat|\bspar\b|tilbud|kampagne|mængde|discount/i
// Also inside words: "RETURPANT", "PANTRETUR", "FLASKE RETUR".
const DEPOSIT = /pant|flaske ?retur/i
const DEPOSIT_RETURN = /pant.*retur|retur.*pant|flaske ?retur/i
const MULTI = /^\s*(\d+)\s*[x*]\s*\d/i

const tidy = (text: string) => {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t) return ''
  const lower = t === t.toUpperCase() ? t.toLocaleLowerCase('da') : t
  return lower.charAt(0).toLocaleUpperCase('da') + lower.slice(1)
}

export interface CleanReceipt {
  store_name: string | null
  bought_on: string | null
  total_ore: number
  lines: DraftLine[]
}

export function cleanReceipt(read: ReadReceipt, categories: Category[]): CleanReceipt {
  const catByName = new Map(categories.map((c) => [c.name.toLocaleLowerCase('da'), c.id]))
  const lines: DraftLine[] = []
  for (const l of read.lines) {
    const text = l.text ?? ''
    const amount = Math.round(l.amount * 100)
    const prev = lines[lines.length - 1]
    if (JUNK.test(text) || JUNK.test(l.name)) continue

    // "2 X 12,95" under a product: that product was bought twice.
    const multi = !l.name && text.match(MULTI)
    if (multi && prev) {
      const qty = Number(multi[1])
      if (prev.amount_ore === 0 || Math.abs(prev.amount_ore * qty - amount) <= 2) prev.amount_ore = amount
      prev.quantity = qty
      prev.unit = null // now a count of packs, not "500 g" (unit prices would be per gram of the pack count)
      continue
    }
    // Discounts belong to the product above them.
    if (amount < 0 && prev && (DISCOUNT.test(text) || (!l.name && !DEPOSIT.test(text)))) {
      prev.amount_ore += amount
      continue
    }
    // Deposit (pant) is part of what the drink above cost.
    if (amount > 0 && prev && DEPOSIT.test(text) && !DEPOSIT_RETURN.test(text) && !l.name) {
      prev.amount_ore += amount
      continue
    }
    if (amount === 0) continue
    const name = (tidy(l.name) || tidy(text) || 'Ukendt vare').slice(0, 120)
    lines.push({
      name: DEPOSIT_RETURN.test(text) ? 'Pantretur' : name,
      raw_text: text.slice(0, 200) || null,
      quantity: l.qty,
      unit: l.unit,
      amount_ore: amount,
      category_id: l.category ? (catByName.get(l.category.toLocaleLowerCase('da')) ?? null) : null,
    })
  }
  const sum = lines.reduce((s, l) => s + l.amount_ore, 0)
  return {
    store_name: read.store?.trim() || null,
    bought_on: read.date,
    total_ore: read.total !== null ? Math.round(read.total * 100) : sum,
    lines: lines.filter((l) => l.amount_ore !== 0),
  }
}

const squash = (s: string) => s.toLocaleLowerCase('da').replace(/[^a-z0-9æøå]/g, '')

/** "REMA 1000 Aarhus" -> the household's "Rema 1000" store, if there is one. */
export function matchStore(readName: string | null, stores: Store[]): Store | null {
  if (!readName) return null
  const read = squash(readName)
  if (!read) return null
  return (
    stores.find((s) => {
      const name = squash(s.name)
      const head = name.replace(/\d+$/, '') || name // "rema1000" also matches "rema"
      return read.includes(name) || name.includes(read) || (head.length >= 4 && read.includes(head))
    }) ?? null
  )
}

/** Same shop, same day, same total: scanned before. */
export function isDuplicateReceipt(
  existing: Pick<SpendingReceipt, 'store_id' | 'store_name' | 'bought_on' | 'total_ore'>[],
  candidate: Pick<SpendingReceipt, 'store_id' | 'store_name' | 'bought_on' | 'total_ore'>,
): boolean {
  const shop = (r: Pick<SpendingReceipt, 'store_id' | 'store_name'>) => r.store_id ?? squash(r.store_name ?? '')
  return existing.some((r) => r.bought_on === candidate.bought_on && r.total_ore === candidate.total_ore && shop(r) === shop(candidate))
}

/** Total minus the lines (øre): > 0 means some lines were not read. */
export function lineGap(total_ore: number, lines: { amount_ore: number }[]): number {
  return total_ore - lines.reduce((s, l) => s + l.amount_ore, 0)
}

/** How far back a receipt date may be (receipts are scanned soon after shopping). */
export const MAX_RECEIPT_AGE_DAYS = 60

/**
 * The date read from the receipt, if it is believable; otherwise the scan date.
 * The AI sometimes misreads the year ("30.11.26" as 2023) or a smudged date, and
 * a receipt dated years ago or in the future would vanish from the week/month totals.
 */
export function plausibleDate(read: string | null, today: Date): string {
  const now = isoDay(today)
  if (!read || !/^\d{4}-\d{2}-\d{2}$/.test(read)) return now
  // Never after the scan day: a misread "tomorrow" would move the receipt into the next period.
  return read <= now && read >= isoDay(addDays(today, -MAX_RECEIPT_AGE_DAYS)) ? read : now
}
