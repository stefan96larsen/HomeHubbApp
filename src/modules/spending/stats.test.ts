import { describe, expect, it } from 'vitest'
import type { Category } from '../../core/types'
import { barAverage, categoryDeltas, isoWeek, monthBars, monthPace, readiness, roughOre, storeTotals, weekBars, weekdays } from './stats'
import type { SpendingLine, SpendingReceipt } from './types'

const day = (s: string) => new Date(`${s}T10:00:00`)
let n = 0
function receipt(bought_on: string, kr: number, extra: Partial<SpendingReceipt> = {}): SpendingReceipt {
  n += 1
  return {
    id: `r${n}`,
    household_id: 'h',
    store_id: null,
    store_name: null,
    bought_on,
    total_ore: kr * 100,
    created_at: `${bought_on}T10:00:00Z`,
    photo_paths: [],
    card_id: null,
    lines: [],
    ...extra,
  }
}
const line = (name: string, kr: number, category_id: string | null): SpendingLine => ({
  id: `l${(n += 1)}`,
  receipt_id: 'r',
  position: 0,
  name,
  raw_text: null,
  quantity: null,
  unit: null,
  amount_ore: kr * 100,
  category_id,
})

describe('isoWeek', () => {
  it('uses Danish (ISO) week numbers, also around the new year', () => {
    expect(isoWeek(day('2026-12-01'))).toBe(49)
    expect(isoWeek(day('2026-12-31'))).toBe(53)
    expect(isoWeek(day('2027-01-04'))).toBe(1)
    expect(isoWeek(day('2025-12-29'))).toBe(1)
  })
})

describe('weekBars', () => {
  it('starts at the first receipt, ends with this week, and marks what can be trusted', () => {
    const bars = weekBars([receipt('2026-11-18', 300), receipt('2026-11-25', 200), receipt('2026-12-02', 50)], day('2026-12-03'))
    expect(bars.map((b) => [b.label, b.ore / 100, b.partial, b.covered])).toEqual([
      ['Uge 47', 300, false, false], // started Monday 16 Nov, before the first receipt
      ['Uge 48', 200, false, true],
      ['Denne uge', 50, true, true],
    ])
  })
  it('shows at most seven weeks (each bar a full tap target)', () => {
    expect(weekBars([receipt('2025-01-01', 1)], day('2026-12-03'))).toHaveLength(7)
  })
  it('ignores a lone old receipt when finding where scanning began', () => {
    const r = [receipt('2026-03-10', 99), receipt('2026-11-18', 300), receipt('2026-11-25', 200)]
    expect(weekBars(r, day('2026-12-03')).map((b) => b.label)).toEqual(['Uge 47', 'Uge 48', 'Denne uge'])
  })
  it('is empty without receipts', () => {
    expect(weekBars([], day('2026-12-03'))).toEqual([])
  })
})

describe('monthBars and barAverage', () => {
  it('groups by calendar month and averages only full, covered months', () => {
    const r = [receipt('2026-09-20', 900), receipt('2026-10-05', 4000), receipt('2026-11-10', 5000), receipt('2026-12-01', 300)]
    const bars = monthBars(r, day('2026-12-03'))
    expect(bars.map((b) => [b.label, b.short, b.ore / 100])).toEqual([
      ['september', 'sep', 900],
      ['oktober', 'okt', 4000],
      ['november', 'nov', 5000],
      ['Denne måned', 'Nu', 300],
    ])
    expect(barAverage(bars)).toBe(450_000) // October and November only
    expect(barAverage(bars.slice(0, 3))).toBe(450_000)
    expect(barAverage(bars.slice(1, 2))).toBeNull()
  })
  it('names months of last year with the year', () => {
    expect(monthBars([receipt('2025-12-10', 1)], day('2026-01-05'))[0].label).toBe('december 2025')
  })
})

describe('monthPace', () => {
  it('needs a full month before it says anything about the pace', () => {
    expect(monthPace([receipt('2026-11-10', 500), receipt('2026-12-02', 100)], day('2026-12-03'))).toEqual({
      spent: 10_000,
      typicalByNow: null,
      typicalMonth: null,
      forecast: null,
    })
  })
  it('compares with where normal months were on the same day and forecasts the rest', () => {
    const r = [
      receipt('2026-09-30', 999), // the first receipt: September was not fully scanned, so it doesn't count
      receipt('2026-10-02', 1000),
      receipt('2026-10-20', 3000),
      receipt('2026-11-03', 2000),
      receipt('2026-11-25', 2000),
      receipt('2026-12-02', 1500),
    ]
    const p = monthPace(r, day('2026-12-03'))
    expect(p.spent).toBe(150_000)
    expect(p.typicalByNow).toBe(150_000) // (1000 + 2000) / 2 by the 3rd
    expect(p.typicalMonth).toBe(400_000) // (4000 + 4000) / 2
    expect(p.forecast).toBe(400_000)
  })
  it('compares the last day of February with whole normal months', () => {
    const r = [
      receipt('2026-11-30', 1),
      receipt('2026-12-01', 1000),
      receipt('2026-12-31', 1000),
      receipt('2027-01-01', 1000),
      receipt('2027-01-31', 1000),
      receipt('2027-02-14', 1500),
    ]
    const p = monthPace(r, day('2027-02-28'))
    expect(p.typicalByNow).toBe(200_000)
    expect(p.forecast).toBe(p.spent)
  })
  it('never forecasts less than already spent', () => {
    const r = [receipt('2026-10-20', 100), receipt('2026-11-02', 1000), receipt('2026-12-02', 5000)]
    expect(monthPace(r, day('2026-12-03')).forecast).toBe(500_000)
  })
})

describe('roughOre', () => {
  it('rounds to 10 kr below 1.000 kr and to 100 kr above', () => {
    expect(roughOre(64_449)).toBe(64_000)
    expect(roughOre(523_456)).toBe(520_000)
  })
})

describe('categoryDeltas', () => {
  const cats: Category[] = [
    { id: 'mejeri', name: 'Mejeri' },
    { id: 'frugt', name: 'Frugt & grønt' },
    { id: 'slik', name: 'Slik' },
  ].map((c, i) => ({ ...c, household_id: 'h', emoji: '', sort_order: i }))
  const normalMonth = (m: string) => [
    receipt(`${m}-01`, 100, { lines: [line('Mælk', 50, 'mejeri'), line('Æbler', 50, 'frugt')] }),
    receipt(`${m}-20`, 100, { lines: [line('Ost', 50, 'mejeri'), line('Pærer', 50, 'frugt')] }),
  ]
  const december = [
    receipt('2026-12-01', 100, { lines: [line('Ost', 60, 'mejeri'), line('Æbler', 40, 'frugt')] }),
    receipt('2026-12-02', 100, { lines: [line('Smør', 40, 'mejeri'), line('Pærer', 60, 'frugt')] }),
    receipt('2026-12-03', 100, { lines: [line('Ost', 70, 'mejeri'), line('Æbler', 30, 'frugt')] }),
    receipt('2026-12-04', 100, { lines: [line('Mælk', 60, 'mejeri'), line('Æbler', 40, 'frugt')] }),
  ]
  const range = { start: '2026-12-01', end: '2027-01-01' }

  it('compares shares with the normal month and names what grew', () => {
    const r = categoryDeltas([...normalMonth('2026-10'), ...normalMonth('2026-11'), ...december], cats, range, day('2026-12-05'))
    expect(Object.fromEntries(r.deltas)).toEqual({ mejeri: 15, frugt: -15 }) // 57.5 % vs 50 %
    expect(r.insight).toEqual({ name: 'Mejeri', pct: 15, top: ['ost', 'mælk'] })
  })
  it('stays quiet when most receipts were saved as a total only', () => {
    const totalsOnly = december.map((r, i) => (i === 0 ? r : { ...r, lines: [] }))
    const r = categoryDeltas([...normalMonth('2026-10'), ...normalMonth('2026-11'), ...totalsOnly], cats, range, day('2026-12-05'))
    expect(r).toEqual({ deltas: new Map(), insight: null })
  })
  it('stays quiet with less than two full months or few receipts', () => {
    expect(categoryDeltas([...normalMonth('2026-11'), ...december], cats, range, day('2026-12-05')).deltas.size).toBe(0)
    const few = categoryDeltas(
      [...normalMonth('2026-10'), ...normalMonth('2026-11'), ...december.slice(0, 3)],
      cats,
      range,
      day('2026-12-05'),
    )
    expect(few).toEqual({ deltas: new Map(), insight: null })
  })
})

describe('storeTotals', () => {
  it('lists every store in the range, most spent first, once per name', () => {
    const r = [
      receipt('2026-11-02', 200, { store_name: 'Netto' }),
      receipt('2026-11-09', 300, { store_name: 'netto ' }),
      receipt('2026-11-10', 400, { store_name: 'Netto', store_id: 's1' }), // matched to the store: still Netto
      receipt('2026-11-11', 500, { store_name: 'Meny', store_id: 's2' }),
      receipt('2026-11-12', 300, { store_name: 'Meny', store_id: 's2' }),
      receipt('2026-11-13', 999, { store_name: 'Rema 1000' }), // one trip is enough to be listed
      receipt('2026-11-14', 50, { store_name: null }),
      receipt('2026-10-13', 999, { store_name: 'Lidl' }), // before the range
    ]
    expect(storeTotals(r, { start: '2026-11-01', end: '2026-12-01' })).toEqual([
      { name: 'Rema 1000', trips: 1, ore: 99_900, avg_ore: 99_900 },
      { name: 'Netto', trips: 3, ore: 90_000, avg_ore: 30_000 },
      { name: 'Meny', trips: 2, ore: 80_000, avg_ore: 40_000 },
      { name: 'Anden butik', trips: 1, ore: 5_000, avg_ore: 5_000 },
    ])
  })
})

describe('weekdays', () => {
  const thursdays = ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05']
  const spread = ['2026-10-03', '2026-10-05', '2026-10-13', '2026-10-18', '2026-10-21', '2026-10-31'] // Sat, Mon, Tue, Sun, Wed, Sat
  it('finds the big shopping day once there is enough to go by', () => {
    const w = weekdays(
      [...thursdays, ...spread].map((d) => receipt(d, 100)),
      day('2026-11-06'),
    )
    expect(w?.counts).toEqual([1, 1, 1, 6, 0, 2, 1])
    expect(w?.peak).toBe(3)
  })
  it('says nothing too early, and no peak when trips are spread out', () => {
    expect(
      weekdays(
        thursdays.map((d) => receipt(d, 100)),
        day('2026-11-06'),
      ),
    ).toBeNull()
    const twoWeeks = Array.from({ length: 14 }, (_, i) => receipt(`2026-10-${String(5 + i).padStart(2, '0')}`, 1)) // Mon 5 – Sun 18 Oct
    const w = weekdays(twoWeeks, day('2026-11-10'))
    expect(w?.counts).toEqual([2, 2, 2, 2, 2, 2, 2])
    expect(w?.peak).toBeNull()
  })
})

describe('readiness', () => {
  it('lists what is ready and what comes later', () => {
    const r = readiness(
      [receipt('2026-11-20', 100, { store_name: 'Netto' }), receipt('2026-11-27', 100, { store_name: 'Netto' })],
      day('2026-12-03'),
    )
    expect(r.weeks).toBe(1)
    expect(r.steps.map((s) => [s.label, s.ready])).toEqual([
      ['Uge for uge', true],
      ['Jeres tempo i måneden', false],
      ['Kategorier mod en normal måned', false],
      ['Hvornår I handler', false],
      ['Prisvagt', false],
      ['Hvor er det billigst', false],
      ['Jeres rytme', false],
    ])
  })
  it('waits with categories until the normal months are read as lines', () => {
    const totalsOnly = ['2026-10-01', '2026-10-15', '2026-11-01', '2026-11-15'].map((d) => receipt(d, 500))
    const step = readiness(totalsOnly, day('2026-12-03')).steps[2]
    expect(step).toEqual({ label: 'Kategorier mod en normal måned', ready: false, when: 'Når de fleste kvitteringer er læst med varer' })
  })
})
