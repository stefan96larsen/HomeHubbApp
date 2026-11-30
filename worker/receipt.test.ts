import { describe, expect, it } from 'vitest'
import { buildPrompt, extractJson, mergeParts, sanitizeReceipt, toNumber, type ReadReceipt } from './receipt'

describe('toNumber', () => {
  it('reads Danish and plain amounts', () => {
    expect(toNumber('12,95')).toBe(12.95)
    expect(toNumber('1.234,50')).toBe(1234.5)
    expect(toNumber('-3,00')).toBe(-3)
    expect(toNumber(12.95)).toBe(12.95)
    expect(toNumber('12.95 kr')).toBe(12.95)
  })
  it('rejects non-numbers', () => {
    expect(toNumber('abc')).toBeNull()
    expect(toNumber('')).toBeNull()
    expect(toNumber(null)).toBeNull()
    expect(toNumber(Number.NaN)).toBeNull()
  })
})

describe('extractJson', () => {
  it('finds JSON inside prose and code fences', () => {
    expect(extractJson('Here you go:\n```json\n{"total": 10}\n```')).toEqual({ total: 10 })
  })
  it('returns null for broken JSON', () => {
    expect(extractJson('{"total": ')).toBeNull()
    expect(extractJson('no json')).toBeNull()
  })
})

describe('sanitizeReceipt', () => {
  const cats = ['Frugt & grønt', 'Brød & bagværk']

  it('keeps a well-formed receipt and maps categories case-insensitively', () => {
    const out = sanitizeReceipt(
      {
        store: 'Netto',
        date: '28.11.2026',
        total: '46,90',
        lines: [
          { text: 'OKO BANAN', name: 'Økologiske bananer', qty: null, unit: null, amount: '12,00', category: 'frugt & grønt' },
          { text: 'RUGBRØD', name: 'Rugbrød', qty: 1, unit: null, amount: 22.95, category: 'Brød & bagværk' },
          { text: 'RABAT', name: '', qty: null, unit: null, amount: -3, category: null },
          { text: 'PANT A', name: '', qty: null, unit: null, amount: 1, category: 'Unknown' },
        ],
      },
      cats,
    )
    expect(out).toEqual({
      store: 'Netto',
      date: '2026-11-28',
      total: 46.9,
      lines: [
        { text: 'OKO BANAN', name: 'Økologiske bananer', qty: null, unit: null, amount: 12, category: 'Frugt & grønt' },
        { text: 'RUGBRØD', name: 'Rugbrød', qty: 1, unit: null, amount: 22.95, category: 'Brød & bagværk' },
        { text: 'RABAT', name: '', qty: null, unit: null, amount: -3, category: null },
        { text: 'PANT A', name: '', qty: null, unit: null, amount: 1, category: null },
      ],
    })
  })

  it('drops lines without a usable amount and bounds everything', () => {
    const out = sanitizeReceipt(
      {
        total: 5,
        lines: [
          { name: 'x', amount: 'n/a' },
          { name: 'y'.repeat(500), amount: 5 },
        ],
      },
      cats,
    )
    expect(out?.lines).toHaveLength(1)
    expect(out?.lines[0].name).toHaveLength(120)
  })

  it('returns null when nothing was read', () => {
    expect(sanitizeReceipt({ store: null, date: null, total: null, lines: [] }, cats)).toBeNull()
    expect(sanitizeReceipt('nope', cats)).toBeNull()
    expect(sanitizeReceipt(null, cats)).toBeNull()
  })

  it('ignores impossible dates', () => {
    expect(sanitizeReceipt({ total: 1, date: 'yesterday', lines: [] }, cats)?.date).toBeNull()
    expect(sanitizeReceipt({ total: 1, date: '2026-02-31', lines: [] }, cats)?.date).toBeNull()
    expect(sanitizeReceipt({ total: 1, date: '31.11.2026', lines: [] }, cats)?.date).toBeNull()
    expect(sanitizeReceipt({ total: 1, date: '29.2.24', lines: [] }, cats)?.date).toBe('2024-02-29')
  })
})

describe('buildPrompt', () => {
  it('lists the household categories for the model', () => {
    expect(buildPrompt(cats())).toContain('"Frugt & grønt"')
  })
})

function cats() {
  return ['Frugt & grønt']
}

describe('mergeParts', () => {
  const l = (text: string, amount: number) => ({ text, name: text, qty: null, unit: null, amount, category: null })
  const part = (lines: ReturnType<typeof l>[], extra: Partial<ReadReceipt> = {}): ReadReceipt => ({
    store: null,
    date: null,
    total: null,
    lines,
    ...extra,
  })

  it('joins overlapping photos of one long receipt without duplicating lines', () => {
    const top = part([l('MÆLK', 12), l('BRØD', 22), l('ÆG', 30)], { store: 'Netto', date: '2026-11-28' })
    const bottom = part([l('Brød', 22), l('ÆG', 30), l('KAFFE', 45)], { total: 109 })
    expect(mergeParts([top, bottom])).toEqual({
      store: 'Netto',
      date: '2026-11-28',
      total: 109,
      lines: [l('MÆLK', 12), l('BRØD', 22), l('ÆG', 30), l('KAFFE', 45)],
    })
  })

  it('keeps a product bought again later on the receipt (no false overlap)', () => {
    const merged = mergeParts([part([l('MÆLK', 12), l('ÆG', 30)]), part([l('KAFFE', 45), l('MÆLK', 12)])])
    expect(merged?.lines.map((x) => x.text)).toEqual(['MÆLK', 'ÆG', 'KAFFE', 'MÆLK'])
  })

  it('handles a single photo and no photos', () => {
    expect(mergeParts([part([l('X', 1)], { total: 1 })])?.total).toBe(1)
    expect(mergeParts([])).toBeNull()
  })
})

describe('sanitizeReceipt privacy', () => {
  it('drops a store field that names a person', () => {
    expect(sanitizeReceipt({ store: 'Lidl — Ekspedient: Mette', total: 10, lines: [] }, [])?.store).toBeNull()
    expect(sanitizeReceipt({ store: 'Netto Viby', total: 10, lines: [] }, [])?.store).toBe('Netto Viby')
  })
  it('redacts identifiers that cross the length limit', () => {
    const long = `${'a'.repeat(195)} 5701234567890`
    expect(sanitizeReceipt({ total: 10, lines: [{ text: long, name: 'Vare', amount: 1 }] }, [])?.lines[0].text).toBe('a'.repeat(195))
  })
  it('drops payment, member and cashier lines and cuts identifiers out of the rest', () => {
    const out = sanitizeReceipt(
      {
        store: 'Netto Aarhus tlf 12 34 56 78',
        date: '2026-11-28',
        total: 30,
        lines: [
          { text: 'OKO BANAN 5701234567890', name: 'Økologiske bananer', amount: 12, category: null },
          { text: 'Medlemsnr 123456789', name: '', amount: 0.5, category: null },
          { text: 'DANKORT XXXX1234', name: '', amount: 30, category: null },
          { text: 'Ekspedient: Mette', name: 'Mette', amount: 1, category: null },
          { text: 'MÆLK', name: 'Mælk', amount: 18, category: null },
        ],
      },
      [],
    )
    expect(out?.store).toBeNull()
    expect(out?.lines.map((l) => [l.text, l.name])).toEqual([
      ['OKO BANAN', 'Økologiske bananer'],
      ['MÆLK', 'Mælk'],
    ])
  })
})
