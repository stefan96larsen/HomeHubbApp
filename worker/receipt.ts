import { isPrivateLine, redact } from './privacy'

/**
 * Receipt reading, the pure parts (no Cloudflare APIs, unit-tested):
 * the prompt we send to the vision model, digging the JSON out of its reply,
 * and turning that JSON into a strict, size-limited shape for the app.
 */

export interface ReceiptLine {
  /** The line as printed, for reference ("2 X 12,95"). */
  text: string
  /** Readable product name ("Rugbrød Schulstad"); empty for non-product lines. */
  name: string
  qty: number | null
  unit: string | null
  /** Line amount in kroner as printed (negative for RABAT, returns). */
  amount: number
  /** One of the household's category names, or null. */
  category: string | null
}

export interface ReadReceipt {
  store: string | null
  /** ISO date (YYYY-MM-DD) or null when not readable. */
  date: string | null
  /** Total in kroner, or null when not readable. */
  total: number | null
  lines: ReceiptLine[]
}

const MAX_LINES = 150
/** Longest string we look at at all (privacy checks run on this, before shortening). */
const FULL = 2000

/** The chain name only: a store field that mentions a person, contact or payment is dropped. */
function safeStore(store: string): string | null {
  if (!store || isPrivateLine(store)) return null
  return redact(store).slice(0, 80) || null
}

export function buildPrompt(categories: string[]): string {
  return [
    'You read photos of Danish supermarket receipts (Netto, Meny, Rema 1000, 365discount, Lidl, Føtex, Bilka, Coop…).',
    'Reply with ONLY one JSON object, no prose, in exactly this form:',
    '{"store": string|null, "date": "YYYY-MM-DD"|null, "total": number|null, "lines": [{"text": string, "name": string, "qty": number|null, "unit": string|null, "amount": number, "category": string|null}]}',
    'Rules:',
    '- One entry in "lines" for every printed line that has an amount, top to bottom, including discount lines (RABAT, "Spar"), deposit lines (PANT), multi-buy lines like "2 X 12,95" and returns.',
    '- "text" is the line exactly as printed. "name" is the product written normally in Danish (expand abbreviations when obvious, e.g. "OKO BANAN" -> "Økologiske bananer"); use "" for RABAT/PANT/multi-buy lines.',
    '- "amount" is the line total in kroner as a number with a dot as decimal separator (12.95). Discounts and returns are negative.',
    '- "qty"/"unit": the quantity and unit if printed (e.g. 0.734 and "kg", or 2 and null), else null.',
    `- "category" must be exactly one of: ${categories.map((c) => JSON.stringify(c)).join(', ')}; or null for discount, deposit and non-product lines.`,
    '- Do NOT include lines for subtotal, TOTAL/I ALT, MOMS, payment (DANKORT, MOBILEPAY, KONTANT, BYTTEPENGE), card details or bonus points.',
    '- Never write down personal data: no card numbers (not even the last digits), member or customer numbers, names of people (cashier, member), phone numbers, e-mail addresses, terminal or transaction ids. Leave such lines out completely.',
    '- "total" is the amount paid (TOTAL / I ALT / AT BETALE). "store" is the chain name. "date" is the purchase date.',
    '- The photo may show only part of a long receipt (top, middle or bottom). Read only what is visible; use null for store, date or total when they are not in this photo.',
    '- If the photo is not a receipt, reply {"store": null, "date": null, "total": null, "lines": []}.',
  ].join('\n')
}

/** The model sometimes wraps JSON in prose or ``` fences: take the outermost {...}. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

/** "12,95", "1.234,50", 12.95, "-3,00" -> number (kroner); anything else -> null. */
export function toNumber(v: unknown, money = false): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  let s = v.trim().replace(/\s|kr\.?/gi, '')
  if (/,\d{1,2}$/.test(s))
    s = s.replace(/\./g, '').replace(',', '.') // Danish 1.234,50
  // Danish thousands ("1.234") only for kroner: "0.734" or "1.250" kg is a weight, not 734 / 1250.
  else if (money && /^-?[1-9]\d{0,2}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  return s !== '' && Number.isFinite(n) ? n : null
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function isoDate(v: unknown): string | null {
  const s = str(v, 20)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const dk = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/)
  const parts: [string, string, string] | null = iso
    ? [iso[1], iso[2], iso[3]]
    : dk
      ? [dk[3].length === 2 ? `20${dk[3]}` : dk[3], dk[2], dk[1]]
      : null
  if (!parts) return null
  const [y, m, d] = parts
  const wanted = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const date = new Date(`${wanted}T12:00:00Z`)
  // Reject dates JavaScript would roll over (31 Feb -> 3 Mar): a misread date must become null.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== wanted) return null
  return wanted
}

/** Strict, bounded shape for the app, with personal data removed (privacy.ts); null when nothing usable was read. */
export function sanitizeReceipt(raw: unknown, categories: string[]): ReadReceipt | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const known = new Map(categories.map((c) => [c.toLowerCase(), c]))
  const lines: ReceiptLine[] = []
  for (const item of Array.isArray(r.lines) ? r.lines.slice(0, MAX_LINES) : []) {
    if (!item || typeof item !== 'object') continue
    const l = item as Record<string, unknown>
    // Check and redact the whole strings first, then shorten (an identifier must not be cut in half).
    const fullText = str(l.text, FULL)
    const fullName = str(l.name, FULL)
    // Payment, card, member and cashier lines are not products: never pass them on.
    if (isPrivateLine(fullText) || isPrivateLine(fullName)) continue
    const text = redact(fullText).slice(0, 200)
    const name = redact(fullName).slice(0, 120)
    const amount = toNumber(l.amount, true)
    if (amount === null || Math.abs(amount) > 100000) continue
    const qty = toNumber(l.qty)
    lines.push({
      text,
      name,
      qty: qty !== null && qty > 0 && qty < 10000 ? qty : null,
      unit: str(l.unit, 10).toLowerCase() || null,
      amount: Math.round(amount * 100) / 100,
      category: known.get(str(l.category, 60).toLowerCase()) ?? null,
    })
  }
  const total = toNumber(r.total, true)
  if (lines.length === 0 && total === null) return null
  return {
    store: safeStore(str(r.store, FULL)),
    date: isoDate(r.date),
    total: total !== null && Math.abs(total) <= 100000 ? Math.round(total * 100) / 100 : null,
    lines,
  }
}

const lineKey = (l: ReceiptLine) => `${(l.text || l.name).toLowerCase().replace(/[^a-z0-9æøå]/g, '')}|${l.amount}`

/**
 * A long receipt photographed in several overlapping parts (top to bottom):
 * join the lines, dropping lines that appear at the end of one photo and again
 * at the start of the next. Store/date come from the first photo that has them,
 * the total from the last one that has it.
 */
export function mergeParts(parts: ReadReceipt[]): ReadReceipt | null {
  if (parts.length === 0) return null
  const lines: ReceiptLine[] = []
  for (const part of parts) {
    const keys = lines.map(lineKey)
    const next = part.lines.map(lineKey)
    let overlap = 0
    for (let k = Math.min(keys.length, next.length); k > 0; k--) {
      if (keys.slice(keys.length - k).every((key, i) => key === next[i])) {
        overlap = k
        break
      }
    }
    lines.push(...part.lines.slice(overlap))
  }
  return {
    store: parts.find((p) => p.store)?.store ?? null,
    date: parts.find((p) => p.date)?.date ?? null,
    total: [...parts].reverse().find((p) => p.total !== null)?.total ?? null,
    lines: lines.slice(0, MAX_LINES),
  }
}
