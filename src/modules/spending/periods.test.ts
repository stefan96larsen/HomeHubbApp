import { describe, expect, it } from 'vitest'
import type { Category } from '../../core/types'
import { periodRange, previousToDate, summarise, totalIn } from './periods'
import type { SpendingLine, SpendingReceipt } from './types'

const day = (s: string) => new Date(`${s}T10:00:00`)

describe('periodRange', () => {
  it('weeks start on Monday', () => {
    expect(periodRange('week', day('2026-12-03'))).toEqual({ start: '2026-11-30', end: '2026-12-07' }) // Thursday
    expect(periodRange('week', day('2026-12-06'))).toEqual({ start: '2026-11-30', end: '2026-12-07' }) // Sunday
    expect(periodRange('week', day('2026-11-30'))).toEqual({ start: '2026-11-30', end: '2026-12-07' }) // Monday
  })
  it('months are calendar months, across the new year too', () => {
    expect(periodRange('month', day('2026-12-15'))).toEqual({ start: '2026-12-01', end: '2027-01-01' })
  })
  it('years are calendar years', () => {
    expect(periodRange('year', day('2026-12-15'))).toEqual({ start: '2026-01-01', end: '2027-01-01' })
  })
})

describe('previousToDate', () => {
  it('compares with the same number of days into the previous period', () => {
    expect(previousToDate('month', day('2026-12-03'))).toEqual({ start: '2026-11-01', end: '2026-11-04' })
    expect(previousToDate('week', day('2026-12-02'))).toEqual({ start: '2026-11-23', end: '2026-11-26' }) // Mon–Wed
    expect(previousToDate('year', day('2026-02-03'))).toEqual({ start: '2025-01-01', end: '2025-02-04' })
    expect(previousToDate('year', day('2025-03-01'))).toEqual({ start: '2024-01-01', end: '2024-03-02' }) // across 29 Feb
    expect(previousToDate('year', day('2028-02-29'))).toEqual({ start: '2027-01-01', end: '2027-03-01' })
  })
  it('never runs past the previous period (31 March vs February)', () => {
    expect(previousToDate('month', day('2027-03-31'))).toEqual({ start: '2027-02-01', end: '2027-03-01' })
  })
})

const cats: Category[] = ['Kød & fisk', 'Frugt & grønt', 'Mejeri & æg', 'Ost', 'Drikkevarer', 'Frost', 'Snacks & slik'].map((name, i) => ({
  id: `c${i}`,
  household_id: 'h',
  name,
  emoji: '',
  sort_order: i,
}))
let n = 0
const line = (name: string, ore: number, category_id: string | null): SpendingLine => ({
  id: `l${n++}`,
  receipt_id: 'r',
  position: n,
  name,
  raw_text: null,
  quantity: null,
  unit: null,
  amount_ore: ore,
  category_id,
})
const receipt = (bought_on: string, total_ore: number, lines: SpendingLine[]): SpendingReceipt => ({
  photo_paths: [],
  card_id: null,
  id: `r${n++}`,
  household_id: 'h',
  store_id: null,
  store_name: 'Netto',
  bought_on,
  total_ore,
  created_at: `${bought_on}T10:00:00Z`,
  lines,
})

describe('summarise', () => {
  const all = [
    receipt('2026-12-01', 10000, [line('Kaffe', 4000, 'c0'), line('Kaffe', 4000, 'c0'), line('Bananer', 1000, 'c1')]), // 1000 unread
    receipt('2026-12-02', 3000, [line('Mælk', 3000, null)]),
    receipt('2026-11-20', 9999, [line('Old', 9999, 'c0')]),
  ]
  const s = summarise(all, cats, { start: '2026-12-01', end: '2027-01-01' })

  it('totals use the receipt totals and only the period', () => {
    expect(s.total_ore).toBe(13000)
    expect(s.receipts.map((r) => r.bought_on)).toEqual(['2026-12-02', '2026-12-01'])
    expect(totalIn(all, { start: '2026-11-01', end: '2026-12-01' })).toBe(9999)
  })

  it('groups lines by category, biggest first, uncategorised as "Andet"', () => {
    expect(s.categories).toEqual([
      { key: 'c0', name: 'Kød & fisk', ore: 8000 },
      { key: 'c1', name: 'Frugt & grønt', ore: 1000 },
      { key: 'other', name: 'Andet', ore: 3000 },
    ])
    expect(s.unassigned_ore).toBe(1000)
  })

  it('ranks the items the family spends most on', () => {
    expect(s.topItems[0]).toEqual({ name: 'Kaffe', count: 2, ore: 8000 })
  })

  it('folds categories beyond the sixth into "Andet"', () => {
    const many = summarise(
      [
        receipt(
          '2026-12-01',
          2800,
          cats.map((c, i) => line(c.name, 100 * (i + 1), c.id)),
        ),
      ],
      cats,
      { start: '2026-12-01', end: '2027-01-01' },
    )
    expect(many.categories).toHaveLength(7)
    expect(many.categories.at(-1)).toEqual({ key: 'other', name: 'Andet', ore: 100 })
  })
})
