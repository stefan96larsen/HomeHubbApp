import { describe, expect, it } from 'vitest'
import type { Category, Store } from '../../core/types'
import { cleanReceipt, formatKr, isDuplicateReceipt, krInput, lineGap, matchStore, parseKr, plausibleDate } from './receipt'
import type { ReadReceipt } from './types'

const cat = (id: string, name: string): Category => ({ id, household_id: 'h', name, emoji: '', sort_order: 0 })
const categories = [cat('fg', 'Frugt & grønt'), cat('dr', 'Drikkevarer'), cat('me', 'Mejeri & æg')]
const line = (
  text: string,
  amount: number,
  name = '',
  category: string | null = null,
  qty: number | null = null,
  unit: string | null = null,
) => ({
  text,
  name,
  qty,
  unit,
  amount,
  category,
})
const read = (lines: ReadReceipt['lines'], total: number | null = null): ReadReceipt => ({
  store: 'NETTO',
  date: '2026-11-28',
  total,
  lines,
})

describe('parseKr / formatKr', () => {
  it('reads Danish amounts', () => {
    expect(parseKr('12,95')).toBe(1295)
    expect(parseKr('1.234,50 kr')).toBe(123450)
    expect(parseKr('-3')).toBe(-300)
    expect(parseKr('abc')).toBeNull()
    expect(parseKr('')).toBeNull()
  })
  it('formats kroner the Danish way', () => {
    expect(formatKr(1295).replace(/\s/g, ' ')).toBe('12,95 kr')
    expect(formatKr(124300, true).replace(/\s/g, ' ')).toBe('1.243 kr')
    expect(krInput(123450)).toBe('1234,50')
  })
})

describe('cleanReceipt', () => {
  it('maps names, amounts and categories', () => {
    const out = cleanReceipt(read([line('OKO BANANER', 12, 'Økologiske bananer', 'frugt & grønt')], 12), categories)
    expect(out).toEqual({
      store_name: 'NETTO',
      bought_on: '2026-11-28',
      total_ore: 1200,
      lines: [{ name: 'Økologiske bananer', raw_text: 'OKO BANANER', quantity: null, unit: null, amount_ore: 1200, category_id: 'fg' }],
    })
  })

  it('folds a multi-buy line into the product above', () => {
    const a = cleanReceipt(read([line('LETMÆLK', 25.9, 'Letmælk', 'Mejeri & æg'), line('2 X 12,95', 25.9)]), categories)
    expect(a.lines).toHaveLength(1)
    expect(a.lines[0]).toMatchObject({ name: 'Letmælk', quantity: 2, amount_ore: 2590 })
    // Unit price on the product line, total on the multi-buy line:
    const b = cleanReceipt(read([line('LETMÆLK', 12.95, 'Letmælk'), line('2 x 12,95', 25.9)]), categories)
    expect(b.lines[0]).toMatchObject({ quantity: 2, amount_ore: 2590 })
  })

  it('makes a multi-buy a count of packs, not of the weight printed above', () => {
    const out = cleanReceipt(read([line('HAKKET OKSEKØD', 45, 'Hakket oksekød', null, 500, 'g'), line('2 X 45,00', 90)]), categories)
    expect(out.lines[0]).toMatchObject({ quantity: 2, unit: null, amount_ore: 9000 })
  })

  it('subtracts discounts from the product above', () => {
    const out = cleanReceipt(read([line('KAFFE', 45, 'Kaffe'), line('RABAT', -10)]), categories)
    expect(out.lines).toEqual([expect.objectContaining({ name: 'Kaffe', amount_ore: 3500 })])
  })

  it('keeps member discounts but drops member number lines', () => {
    const out = cleanReceipt(read([line('KAFFE', 45, 'Kaffe'), line('MEDLEMSRABAT', -10), line('Medlemsnr 1234', 0.5)]), categories)
    expect(out.lines).toEqual([expect.objectContaining({ name: 'Kaffe', amount_ore: 3500 })])
  })

  it('adds deposit (pant) to the drink above, but keeps deposit returns', () => {
    const out = cleanReceipt(
      read([line('COCA COLA 1,5L', 18, 'Coca-Cola 1,5 l', 'Drikkevarer'), line('PANT B', 3), line('PANT RETUR', -6)]),
      categories,
    )
    expect(out.lines.map((l) => [l.name, l.amount_ore])).toEqual([
      ['Coca-Cola 1,5 l', 2100],
      ['Pantretur', -600],
    ])
  })

  it('keeps weight lines and returns of products', () => {
    const out = cleanReceipt(
      read([line('HAKKET OKSEKØD', 39, 'Hakket oksekød', null, 0.5, 'kg'), line('RETUR SKYR', -15, 'Skyr')]),
      categories,
    )
    expect(out.lines.map((l) => [l.name, l.quantity, l.unit, l.amount_ore])).toEqual([
      ['Hakket oksekød', 0.5, 'kg', 3900],
      ['Skyr', null, null, -1500],
    ])
  })

  it('drops totals, VAT and payment lines', () => {
    const out = cleanReceipt(
      read([line('ÆG', 30, 'Æg'), line('TOTAL', 30), line('MOMS UDGØR', 6), line('DANKORT', 30), line('BYTTEPENGE', 0)], 30),
      categories,
    )
    expect(out.lines.map((l) => l.name)).toEqual(['Æg'])
  })

  it('uses the printed name when the model gave none, and the line sum when no total was read', () => {
    const out = cleanReceipt(read([line('GULERØDDER 1KG', 10)]), categories)
    expect(out.lines[0].name).toBe('Gulerødder 1kg')
    expect(out.total_ore).toBe(1000)
  })
})

describe('matchStore', () => {
  const stores = ['Netto', 'Meny', 'Rema 1000', '365discount'].map((name, i): Store => ({
    id: `s${i}`,
    household_id: 'h',
    name,
    category_order: [],
    sort_order: i,
  }))
  it('finds the household store in what the receipt says', () => {
    expect(matchStore('NETTO Aarhus C', stores)?.name).toBe('Netto')
    expect(matchStore('REMA 1000', stores)?.name).toBe('Rema 1000')
    expect(matchStore('Rema', stores)?.name).toBe('Rema 1000')
    expect(matchStore('365 discount', stores)?.name).toBe('365discount')
  })
  it('returns null for other shops', () => {
    expect(matchStore('Lidl', stores)).toBeNull()
    expect(matchStore(null, stores)).toBeNull()
  })
})

describe('isDuplicateReceipt / lineGap', () => {
  const r = { store_id: 's0', store_name: 'NETTO', bought_on: '2026-11-28', total_ore: 4690 }
  it('spots the same receipt scanned twice', () => {
    expect(isDuplicateReceipt([r], { ...r })).toBe(true)
    expect(isDuplicateReceipt([r], { ...r, total_ore: 4600 })).toBe(false)
    expect(isDuplicateReceipt([r], { ...r, bought_on: '2026-11-29' })).toBe(false)
  })
  it('shows how much of the total the lines do not cover', () => {
    expect(lineGap(41250, [{ amount_ore: 39800 }])).toBe(1450)
  })
})

describe('plausibleDate', () => {
  const today = new Date('2026-11-30T15:00:00')
  it('keeps a believable date', () => {
    expect(plausibleDate('2026-11-28', today)).toBe('2026-11-28')
    expect(plausibleDate('2026-10-15', today)).toBe('2026-10-15')
  })
  it('uses the scan date for a misread year, a future date or no date', () => {
    expect(plausibleDate('2023-11-30', today)).toBe('2026-11-30')
    expect(plausibleDate('2027-01-03', today)).toBe('2026-11-30')
    expect(plausibleDate('2026-12-01', today)).toBe('2026-11-30')
    expect(plausibleDate(null, today)).toBe('2026-11-30')
    expect(plausibleDate('30.11.26', today)).toBe('2026-11-30')
  })
})

describe('audit fixes (30 Nov 2026)', () => {
  it('keeps a bottle return as its own line instead of taking it off the item above', () => {
    for (const text of ['RETURPANT', 'PANTRETUR', 'FLASKE RETUR']) {
      const out = cleanReceipt(read([line('BANANER', 10, 'Bananer'), line(text, -6)]), categories)
      expect(out.lines.map((l) => [l.name, l.amount_ore])).toEqual([
        ['Bananer', 1000],
        ['Pantretur', -600],
      ])
    }
  })
  it('reads "1.234" as thousands', () => {
    expect(parseKr('1.234')).toBe(123400)
    expect(parseKr('1.234,50')).toBe(123450)
    expect(parseKr('12.5')).toBe(1250)
  })
})
