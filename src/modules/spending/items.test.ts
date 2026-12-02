import { describe, expect, it } from 'vitest'
import { buyDays, cheapest, dueItems, everyText, itemHistories, itemReadiness, priceChanges, unitPrice } from './items'

const day = (s: string) => new Date(`${s}T10:00:00`)
const TODAY = day('2026-12-02')
const line = (name: string, kr: number, quantity: number | null = null, unit: string | null = null) => ({
  name,
  quantity,
  unit,
  amount_ore: Math.round(kr * 100),
  category_id: 'c1',
})
const receipt = (bought_on: string, store: string | null, ...lines: ReturnType<typeof line>[]) => ({ bought_on, store_name: store, lines })

describe('unitPrice', () => {
  it('per piece, per kg and per litre', () => {
    expect(unitPrice(line('Smør', 25))).toEqual({ unit: null, ore: 2500 })
    expect(unitPrice(line('Yoghurt', 30, 2, 'stk'))).toEqual({ unit: null, ore: 1500 })
    expect(unitPrice(line('Bananer', 12, 0.6, 'kg'))).toEqual({ unit: 'kg', ore: 2000 })
    expect(unitPrice(line('Ost', 40, 500, 'g'))).toEqual({ unit: 'kg', ore: 8000 })
    expect(unitPrice(line('Juice', 15, 5, 'dl'))).toEqual({ unit: 'l', ore: 3000 })
  })
  it('gives up rather than guess', () => {
    expect(unitPrice(line('Bananer', 12, null, 'kg'))).toBeNull() // a weight without the amount
    expect(unitPrice(line('Rabat', -5))).toBeNull()
    expect(unitPrice(line('Mel', 10, 2, 'spsk'))).toBeNull()
  })
})

describe('itemHistories', () => {
  it('groups by name and unit, skips deposits and old receipts', () => {
    const h = itemHistories(
      [
        receipt('2026-11-01', 'Netto', line('Letmælk', 11), line('letmælk ', 11), line('Pant', 1), line('Bananer', 12, 0.6, 'kg')),
        receipt('2026-11-20', 'Meny', line('Letmælk', 13)),
        receipt('2026-01-01', 'Netto', line('Letmælk', 9)),
      ],
      TODAY,
    )
    expect(h.map((x) => [x.key, x.purchases.length])).toEqual([
      ['letmælk|', 3],
      ['bananer|kg', 1],
    ])
    expect(h[0].purchases.map((p) => p.day)).toEqual(['2026-11-01', '2026-11-01', '2026-11-20'])
  })
})

describe('priceChanges', () => {
  it('compares with the same store first, and only clear changes', () => {
    const items = itemHistories(
      [
        receipt('2026-09-01', 'Netto', line('Smør', 22), line('Kaffe', 40), line('Æg', 30)),
        receipt('2026-10-01', 'Netto', line('Smør', 22), line('Kaffe', 40), line('Æg', 30)),
        receipt('2026-10-15', 'Meny', line('Smør', 30)),
        receipt('2026-11-25', 'Netto', line('Smør', 26), line('Kaffe', 41), line('Æg', 26)),
      ],
      TODAY,
    )
    expect(priceChanges(items, TODAY)).toEqual([
      { name: 'Smør', unit: null, now: 2600, before: 2200, pct: 18, store: 'Netto' },
      { name: 'Æg', unit: null, now: 2600, before: 3000, pct: -13, store: 'Netto' },
    ]) // Kaffe: +1 kr is too small to mention
  })
  it('ignores jumps so big it is probably another size under the same name', () => {
    const items = itemHistories([receipt('2026-10-01', 'Netto', line('Ost', 20)), receipt('2026-11-30', 'Netto', line('Ost', 60))], TODAY)
    expect(priceChanges(items, TODAY)).toEqual([])
    const stores = itemHistories(
      [
        receipt('2026-10-01', 'Netto', line('Ost', 20)),
        receipt('2026-10-02', 'Meny', line('Ost', 60)),
        receipt('2026-10-03', 'Netto', line('Ost', 20)),
      ],
      TODAY,
    )
    expect(cheapest(stores).items).toEqual([])
  })
  it('falls back to other stores, and ignores items not bought lately', () => {
    const items = itemHistories(
      [
        receipt('2026-09-01', 'Meny', line('Ost', 40)),
        receipt('2026-11-30', 'Netto', line('Ost', 50)),
        receipt('2026-08-01', 'Netto', line('Te', 20)),
        receipt('2026-10-01', 'Netto', line('Te', 30)),
      ],
      TODAY,
    )
    expect(priceChanges(items, TODAY)).toEqual([{ name: 'Ost', unit: null, now: 5000, before: 4000, pct: 25, store: null }])
  })
})

describe('cheapest', () => {
  const regular = (name: string, netto: number, meny: number) => [
    receipt('2026-10-01', 'Netto', line(name, netto)),
    receipt('2026-10-08', 'Meny', line(name, meny)),
    receipt('2026-10-15', 'Netto', line(name, netto)),
  ]
  it('finds the cheapest store for the regular items and the biggest gaps', () => {
    const items = itemHistories(
      [...regular('Kaffe', 42, 55), ...regular('Smør', 20, 24), ...regular('Mælk', 12, 11), ...regular('Ost', 30, 33)],
      TODAY,
    )
    const c = cheapest(items)
    expect(c.best).toEqual({ store: 'Netto', wins: 3, of: 4 })
    expect(c.items.map((i) => [i.name, i.prices.map((p) => `${p.store} ${p.ore / 100}`)])).toEqual([
      ['Kaffe', ['Netto 42', 'Meny 55']],
      ['Smør', ['Netto 20', 'Meny 24']],
      ['Ost', ['Netto 30', 'Meny 33']],
    ])
  })
  it('needs two stores, three purchases and three items before naming a store', () => {
    const items = itemHistories(
      [...regular('Kaffe', 42, 55), receipt('2026-10-01', 'Netto', line('Te', 20)), receipt('2026-10-02', 'Meny', line('Te', 25))],
      TODAY,
    )
    expect(cheapest(items)).toEqual({
      items: [
        {
          name: 'Kaffe',
          unit: null,
          prices: [
            { store: 'Netto', ore: 4200 },
            { store: 'Meny', ore: 5500 },
          ],
        },
      ],
      best: null,
    })
  })
})

describe('dueItems', () => {
  const every4 = ['2026-11-14', '2026-11-18', '2026-11-22', '2026-11-26'].map((d) => receipt(d, 'Netto', line('Mælk', 11)))
  it('says what is due by its usual rhythm', () => {
    expect(dueItems(buyDays(every4, TODAY), TODAY)).toEqual([{ key: 'mælk', name: 'Mælk', category_id: 'c1', every: 4, since: 6 }])
    expect(dueItems(buyDays(every4, day('2026-11-28')), day('2026-11-28'))).toEqual([]) // only 2 days since
  })
  it('counts every purchase of the item, whatever its unit or a missing weight', () => {
    const mixed = [
      receipt('2026-11-14', 'Netto', line('Bananer', 12, 0.6, 'kg')),
      receipt('2026-11-18', 'Netto', line('Bananer', 12, null, 'kg')), // no weight: no price, still bought
      receipt('2026-11-22', 'Meny', line('Bananer', 3, 6, 'stk')),
      receipt('2026-11-26', 'Netto', line('Bananer', 12, 0.6, 'kg')),
    ]
    expect(dueItems(buyDays(mixed, TODAY), TODAY).map((d) => [d.name, d.every, d.since])).toEqual([['Bananer', 4, 6]])
  })
  it('stays quiet with too few purchases, or when it was probably given up', () => {
    expect(dueItems(buyDays(every4.slice(1), TODAY), TODAY)).toEqual([])
    expect(dueItems(buyDays(every4, day('2026-12-20')), day('2026-12-20'))).toEqual([]) // 24 days > 3 × 4
  })
})

describe('itemReadiness and everyText', () => {
  it('reports what is ready', () => {
    expect(
      itemReadiness(
        itemHistories([receipt('2026-11-01', 'Netto', line('Mælk', 11))], TODAY),
        buyDays([receipt('2026-11-01', 'Netto', line('Mælk', 11))], TODAY),
      ),
    ).toEqual({
      prices: false,
      cheapest: false,
      rhythm: false,
    })
  })
  it('words the rhythm', () => {
    expect([everyText(4), everyText(7), everyText(14)]).toEqual(['hver 4. dag', 'hver uge', 'hver 2. uge'])
  })
})
