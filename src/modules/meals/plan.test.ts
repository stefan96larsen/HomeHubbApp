import { describe, expect, it } from 'vitest'
import {
  addDish,
  addToNote,
  combineQuantity,
  countAware,
  diffList,
  liveKeys,
  reselect,
  removeDish,
  removeFromNote,
  subtractQuantity,
  type Contribution,
  type ListRow,
} from './plan'

const ids = () => {
  let n = 0
  return () => `new${++n}`
}
const row = (
  id: string,
  name: string,
  quantity: string | null = null,
  note: string | null = null,
  from_meal = false,
  meal_tag: string | null = null,
): ListRow => ({ id, name, quantity, note, from_meal, meal_tag })
const c = (id: string, tag: string, key: string, quantity: string | null, labels: string[]): Contribution => ({
  id,
  tag,
  key,
  quantity,
  labels,
})

describe('combineQuantity / subtractQuantity', () => {
  it('adds and subtracts the same unit', () => {
    expect(combineQuantity('500 g', '500 g')).toBe('1000 g')
    expect(combineQuantity('2', '1')).toBe('3')
    expect(combineQuantity(null, '2')).toBe('2')
    expect(combineQuantity('2', null)).toBe('2')
    expect(subtractQuantity('1000 g', '500 g')).toBe('500 g')
    expect(subtractQuantity('3', '3')).toBeNull()
    expect(subtractQuantity('2', null)).toBe('2')
  })
  it('keeps different units side by side and takes the right one off', () => {
    expect(combineQuantity('500 g', '1 pakke')).toBe('500 g + 1 pakke')
    expect(combineQuantity('500 g + 1 pakke', '250 g')).toBe('750 g + 1 pakke')
    expect(subtractQuantity('500 g + 1 pakke', '1 pakke')).toBe('500 g')
    expect(subtractQuantity('750 g + 1 pakke', '250 g')).toBe('500 g + 1 pakke')
  })
  it('adds and takes back compound amounts part by part', () => {
    expect(combineQuantity('1 dl', '2 dl + 1 dåse')).toBe('3 dl + 1 dåse')
    expect(subtractQuantity('3 dl + 1 dåse', '2 dl + 1 dåse')).toBe('1 dl')
    expect(subtractQuantity('2 dl + 1 dåse', '2 dl + 1 dåse')).toBeNull()
  })
  it('leaves an amount changed by hand alone', () => {
    expect(subtractQuantity('1 bakke', '500 g')).toBe('1 bakke')
  })
})

describe('countAware', () => {
  it('treats a missing amount as 1 next to a plain count, else as "some"', () => {
    expect(countAware(null, '2')).toEqual(['1', '2'])
    expect(countAware('3', null)).toEqual(['3', '1'])
    expect(countAware(null, '500 g')).toEqual([null, '500 g'])
    expect(countAware(null, null)).toEqual([null, null])
  })
  it("keeps the family's one when a recipe adds onions, and gives it back", () => {
    const planned = addDish([row('a', 'Løg')], [{ name: 'Løg', quantity: '2', note: null }], 'Chili', [], ids())
    expect(planned.list[0].quantity).toBe('3')
    expect(removeDish(planned.list, planned.contributions, [])[0].quantity).toBe('1')
  })
  it('counts "et løg" (no amount) as one on a family row', () => {
    const r = addDish([row('a', 'Løg', '2')], [{ name: 'Løg', quantity: null, note: null }], 'Chili', [], ids())
    expect(r.list[0].quantity).toBe('3')
    expect(r.contributions[0].quantity).toBe('1')
  })
  it('two plans sharing a plan-made row without an amount leave nothing behind, in either order', () => {
    const a = addDish([], [{ name: 'Løg', quantity: null, note: null }], 'Chili', [], ids())
    const b = addDish(a.list, [{ name: 'Løg', quantity: '2', note: null }], 'Lasagne', a.contributions, ids())
    expect(b.list[0].quantity).toBe('2')
    const aFirst = removeDish(b.list, a.contributions, b.contributions)
    expect(removeDish(aFirst, b.contributions, [])).toEqual([])
    const bFirst = removeDish(b.list, b.contributions, a.contributions)
    expect(removeDish(bFirst, a.contributions, [])).toEqual([])
  })
})

describe('notes', () => {
  it('adds a label once and removes it again', () => {
    expect(addToNote('Schulstad', 'Lasagne')).toBe('Schulstad, Lasagne')
    expect(addToNote('Lasagne', 'lasagne')).toBe('Lasagne')
    expect(removeFromNote('Schulstad, Lasagne', 'Lasagne')).toBe('Schulstad')
    expect(removeFromNote('Lasagne', 'Lasagne')).toBeNull()
  })
})

describe('addDish', () => {
  it('inserts new rows with the dish as note and merges with rows on the list', () => {
    const list = [row('a', 'Hakket oksekød', '500 g'), row('b', 'Mælk')]
    const r = addDish(
      list,
      [
        { name: 'hakket oksekød', quantity: '500 g', note: null },
        { name: 'Løg', quantity: '2', note: null },
        { name: 'løg', quantity: '1', note: null },
      ],
      'Chili',
      [],
      ids(),
    )
    expect(r.list).toEqual([
      row('a', 'Hakket oksekød', '1000 g', 'Chili', false, 'new1'),
      row('b', 'Mælk'),
      row('new2', 'Løg', '3', 'Chili', true, 'new3'),
    ])
    expect(r.contributions).toEqual([c('a', 'new1', 'hakket oksekød', '500 g', ['Chili']), c('new2', 'new3', 'løg', '3', ['Chili'])])
  })

  it('keeps the ingredient note (brand) when merging', () => {
    const r = addDish([row('a', 'Lasagneplader')], [{ name: 'Lasagneplader', quantity: null, note: 'Barilla' }], 'Lasagne', [], ids())
    expect(r.list[0].note).toBe('Barilla, Lasagne')
    expect(r.contributions[0].labels).toEqual(['Barilla', 'Lasagne'])
  })

  it("doesn't own a label the family wrote, but shares one another plan owns", () => {
    const family = addDish([row('a', 'Løg', null, 'Chili')], [{ name: 'Løg', quantity: '1', note: null }], 'Chili', [], ids())
    expect(family.contributions[0].labels).toEqual([])
    const shared = addDish(
      [row('a', 'Løg', '1', 'Chili', true, 't')],
      [{ name: 'Løg', quantity: '1', note: null }],
      'Chili',
      [c('a', 't', 'løg', '1', ['Chili'])],
      ids(),
    )
    expect(shared.contributions[0]).toEqual(c('a', 't', 'løg', '1', ['Chili']))
  })

  it('does nothing for an empty recipe', () => {
    expect(addDish([row('b', 'Mælk')], [], 'Tomt', [], ids())).toEqual({ list: [row('b', 'Mælk')], contributions: [] })
  })
})

describe('removeDish', () => {
  it('removes only its own share when two dishes share an ingredient', () => {
    const chili = [c('a', 't', 'hakket oksekød', '500 g', ['Chili'])]
    const lasagne = [c('a', 't', 'hakket oksekød', '500 g', ['Lasagne'])]
    const list = [row('a', 'Hakket oksekød', '1000 g', 'Chili, Lasagne', true, 't')]
    const afterChili = removeDish(list, chili, lasagne)
    expect(afterChili).toEqual([row('a', 'Hakket oksekød', '500 g', 'Lasagne', true, 't')])
    // Then Lasagne goes too: a plan made the row and nobody needs it any more.
    expect(removeDish(afterChili, lasagne, [])).toEqual([])
  })

  it('gives a row that was already on the list back its own amount and note', () => {
    const before = [row('a', 'Hakket oksekød', '500 g', 'Fra slagteren')]
    const planned = addDish(before, [{ name: 'Hakket oksekød', quantity: '500 g', note: null }], 'Chili', [], ids())
    expect(removeDish(planned.list, planned.contributions, [])).toEqual(before)
  })

  it("keeps what the family added on top of a plan's row", () => {
    const list = [row('a', 'Hakket oksekød', '1000 g', 'Chili', true, 't')]
    expect(removeDish(list, [c('a', 't', 'hakket oksekød', '500 g', ['Chili'])], [])).toEqual([
      row('a', 'Hakket oksekød', '500 g', null, true, null),
    ])
  })

  it('keeps a shared label while another plan still needs it', () => {
    const a = [c('x', 't', 'løg', '1', ['Chili'])]
    const b = [c('x', 't', 'løg', '1', ['Chili'])]
    expect(removeDish([row('x', 'Løg', '2', 'Chili', true, 't')], a, b)).toEqual([row('x', 'Løg', '1', 'Chili', true, 't')])
  })

  it('leaves a row alone once it was bought and added again (new tag)', () => {
    const list = [row('a', 'Løg', '2', null, false, null)]
    expect(removeDish(list, [c('a', 'old', 'løg', '2', ['Chili'])], [])).toEqual(list)
  })

  it('leaves a renamed row alone', () => {
    const list = [row('a', 'Kartofler', '2', 'Chili', true, 't')]
    expect(removeDish(list, [c('a', 't', 'løg', '2', ['Chili'])], [])).toEqual(list)
  })

  it('removes two plans of the same dish one at a time (as deleting the dish does)', () => {
    const mon = [c('x', 't', 'løg', '2', ['Chili'])]
    const thu = [c('x', 't', 'løg', '2', ['Chili'])]
    const list = [row('x', 'Løg', '4', 'Chili', true, 't')]
    expect(removeDish(removeDish(list, mon, thu), thu, [])).toEqual([])
  })

  it('leaves bought rows alone', () => {
    expect(removeDish([row('b', 'Mælk')], [c('gone', 't', 'løg', '1', ['Chili'])], [])).toEqual([row('b', 'Mælk')])
  })
})

describe('diffList', () => {
  it('lists inserts, checked updates and deletes', () => {
    const before = [row('a', 'A', '1'), row('b', 'B'), row('c', 'C')]
    const after = [row('a', 'A', '2', null, false, 't'), row('b', 'B'), row('d', 'D', null, null, true, 'u')]
    expect(diffList(before, after)).toEqual({
      inserts: [row('d', 'D', null, null, true, 'u')],
      updates: [
        { id: 'a', expect: { name: 'A', quantity: '1', note: null, meal_tag: null }, set: { quantity: '2', note: null, meal_tag: 't' } },
      ],
      deletes: [{ id: 'c', name: 'C', quantity: null, note: null, meal_tag: null }],
    })
  })
})

describe('audit fixes (30 Nov 2026)', () => {
  it('keeps a dish name with a comma as one label that comes off again', () => {
    let n = 0
    const id = () => `n${++n}`
    const { list, contributions } = addDish([], [{ name: 'Ris', quantity: '200 g', note: null }], 'Kylling, ris og salat', [], id)
    expect(list[0].note).toBe('Kylling ris og salat')
    const again = addDish(list, [{ name: 'Ris', quantity: '200 g', note: null }], 'Kylling, ris og salat', contributions, id)
    expect(again.list[0].note).toBe('Kylling ris og salat')
  })
  it('never cuts or drops an amount (too long is refused when applying, not silently shortened)', () => {
    expect(combineQuantity('500 g + 1 pakke + 2 dl + 1 knivspids', '3 fed')).toBe('500 g + 1 pakke + 2 dl + 1 knivspids + 3 fed')
  })
  it('adds "1.5 l" and "1,5 l"', () => {
    expect(combineQuantity('1.5 l', '1,5 l')).toBe('3 l')
  })
})

describe('liveKeys', () => {
  const c = (id: string, key: string, tag = 't'): Contribution => ({ id, tag, key, quantity: null, labels: [] })
  it('counts only rows that are unbought, untouched and still carry the plan tag', () => {
    const rows = [
      { id: 'a', name: 'Løg', meal_tag: 't' },
      { id: 'b', name: 'Fløde', meal_tag: 'other' }, // bought and re-added since: a new meal life
      { id: 'c', name: 'Parmesan', meal_tag: 't' }, // renamed from "ost"
    ]
    // 'd' (mælk) was bought: not in the unbought list any more.
    expect(liveKeys([c('a', 'løg'), c('b', 'fløde'), c('c', 'ost'), c('d', 'mælk'), c('a', 'løg')], rows)).toEqual(['løg'])
  })
})

describe('reselect', () => {
  let n = 0
  const id = () => `new${++n}`
  it('leaves kept rows as the family left them, takes back deselected ones and adds new ones', () => {
    const list: ListRow[] = [
      { id: 'ris', name: 'Ris', quantity: '250 g', note: 'Lasagne', from_meal: true, meal_tag: 't1' }, // reduced by hand from 500 g
      { id: 'løg', name: 'Løg', quantity: '2', note: 'Lasagne', from_meal: true, meal_tag: 't2' },
    ]
    const mine: Contribution[] = [
      { id: 'ris', tag: 't1', key: 'ris', quantity: '500 g', labels: ['Lasagne'] },
      { id: 'løg', tag: 't2', key: 'løg', quantity: '2', labels: ['Lasagne'] },
    ]
    const recipe = [
      { name: 'Ris', quantity: '500 g', note: null },
      { name: 'Løg', quantity: '2', note: null },
      { name: 'Mælk', quantity: '1 l', note: null },
    ]
    const res = reselect(list, mine, [], recipe, new Set(['ris', 'mælk']), 'Lasagne', id)
    expect(res.list.map((r) => [r.name, r.quantity])).toEqual([
      ['Ris', '250 g'],
      ['Mælk', '1 l'],
    ])
    expect(res.contributions.map((c) => c.key)).toEqual(['ris', 'mælk'])
  })

  it('adds a bought ingredient again only when it is selected again', () => {
    const mine: Contribution[] = [{ id: 'gone', tag: 't1', key: 'ris', quantity: '500 g', labels: ['Lasagne'] }]
    const recipe = [{ name: 'Ris', quantity: '500 g', note: null }]
    expect(reselect([], mine, [], recipe, new Set(), 'Lasagne', id).list).toEqual([])
    expect(reselect([], mine, [], recipe, new Set(['ris']), 'Lasagne', id).list.map((r) => r.name)).toEqual(['Ris'])
  })
})
