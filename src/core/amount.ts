/** Amounts ("antal") on the shopping list. Pure functions, unit-tested. */

/** The one-tap choices in the amount picker. */
export const QUICK_AMOUNTS = ['1', '2', '3', '4', '5'] as const

/** The key items are matched by: "  Mælk " and "mælk" are the same item. */
export function nameKey(name: string): string {
  return name.trim().toLocaleLowerCase('da')
}

const UNIT = /^(stk\.?|x|pcs|kg|g|l|dl|cl|ml|pk|pakker?|bakker?|poser?|ds|dåser?)$/i

/**
 * Tidy a typed amount so the same amount always looks the same:
 * "2x" / "x2" / "2 stk" -> "2", "500G" -> "500 g", "1,5 L" -> "1,5 l", "" -> null.
 * Anything else (e.g. "en stor") is kept as typed.
 */
export function normaliseAmount(input: string | null | undefined): string | null {
  const text = (input ?? '').trim().replace(/\s+/g, ' ')
  if (!text) return null
  const m = text.match(/^(?:x\s?)?(\d+(?:[.,]\d+)?)\s?([a-zæøå.]+)?$/i)
  if (!m) return text.slice(0, 40)
  const [, raw, unit] = m
  const num = raw.replace('.', ',') // Danish decimal comma, so "1.5 l" and "1,5 l" add up
  if (!unit) return num
  if (!UNIT.test(unit)) return text.slice(0, 40)
  const u = unit.toLowerCase()
  if (u === 'x' || u.startsWith('stk') || u === 'pcs') return num
  return `${num} ${u}`
}

/** What the amount pill on a row shows. No amount means one. */
export function amountLabel(quantity: string | null): string {
  return normaliseAmount(quantity) ?? '1'
}
