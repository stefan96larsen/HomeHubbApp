// Kroner and øre in text (Danish format). Amounts are stored in øre everywhere.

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
