import { describe, expect, it } from 'vitest'
import {
  addDish,
  countAware,
  addToNote,
  combineQuantity,
  diffList,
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
const row = (id: string, name: string, quantity: string | null = null, note: string | null = null, from_meal = false): ListRow => ({
  id,
  name,
  quantity,
  note,
  from_meal,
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
    const before = [row('a', 'Løg')]
    const planned = addDish(before, [{ name: 'Løg', quantity: '2', note: null }], 'Chili', [], ids())
    expect(planned.list[0].quantity).toBe('3')
    expect(removeDish(planned.list, planned.contributions, [])[0].quantity).toBe('1')
  })
  it('counts "et løg" (no amount) as one when merging', () => {
    const r = addDish([row('a', 'Løg', '2')], [{ name: 'Løg', quantity: null, note: null }], 'Chili', [], ids())
    expect(r.list[0].quantity).toBe('3')
    expect(r.contributions[0].quantity).toBe('1')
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
    expect(r.list).toEqual([row('a', 'Hakket oksekød', '1000 g', 'Chili'), row('b', 'Mælk'), row('new1', 'Løg', '3', 'Chili', true)])
    expect(r.contributions).toEqual([
      { id: 'a', quantity: '500 g', labels: ['Chili'] },
      { id: 'new1', quantity: '3', labels: ['Chili'] },
    ])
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
      [row('a', 'Løg', '1', 'Chili', true)],
      [{ name: 'Løg', quantity: '1', note: null }],
      'Chili',
      [{ id: 'a', quantity: '1', labels: ['Chili'] }],
      ids(),
    )
    expect(shared.contributions[0].labels).toEqual(['Chili'])
  })

  it('does nothing for an empty recipe', () => {
    expect(addDish([row('b', 'Mælk')], [], 'Tomt', [], ids())).toEqual({ list: [row('b', 'Mælk')], contributions: [] })
  })
})

describe('removeDish', () => {
  it('removes only its own share when two dishes share an ingredient', () => {
    // Chili created the beef row (500 g), Lasagne merged another 500 g into it.
    const chili: Contribution[] = [{ id: 'a', quantity: '500 g', labels: ['Chili'] }]
    const lasagne: Contribution[] = [{ id: 'a', quantity: '500 g', labels: ['Lasagne'] }]
    const list = [row('a', 'Hakket oksekød', '1000 g', 'Chili, Lasagne', true)]
    const afterChili = removeDish(list, chili, lasagne)
    expect(afterChili).toEqual([row('a', 'Hakket oksekød', '500 g', 'Lasagne', true)])
    // Then Lasagne goes too: a plan made the row and nobody needs it any more.
    expect(removeDish(afterChili, lasagne, [])).toEqual([])
  })

  it('gives a row that was already on the list back its own amount and note', () => {
    const before = [row('a', 'Hakket oksekød', '500 g', 'Fra slagteren')]
    const planned = addDish(before, [{ name: 'Hakket oksekød', quantity: '500 g', note: null }], 'Chili', [], ids())
    expect(removeDish(planned.list, planned.contributions, [])).toEqual(before)
  })

  it('keeps a shared label while another plan still needs it', () => {
    const a: Contribution[] = [{ id: 'x', quantity: '1', labels: ['Chili'] }]
    const b: Contribution[] = [{ id: 'x', quantity: '1', labels: ['Chili'] }]
    expect(removeDish([row('x', 'Løg', '2', 'Chili', true)], a, b)).toEqual([row('x', 'Løg', '1', 'Chili', true)])
  })

  it("keeps what the family added on top of a plan's row", () => {
    const c: Contribution[] = [{ id: 'a', quantity: '500 g', labels: ['Chili'] }]
    expect(removeDish([row('a', 'Hakket oksekød', '1000 g', 'Chili', true)], c, [])).toEqual([
      row('a', 'Hakket oksekød', '500 g', null, true),
    ])
  })

  it('leaves bought rows alone', () => {
    expect(removeDish([row('b', 'Mælk')], [{ id: 'gone', quantity: '1', labels: ['Chili'] }], [])).toEqual([row('b', 'Mælk')])
  })
})

describe('diffList', () => {
  it('lists inserts, checked updates and deletes', () => {
    const before = [row('a', 'A', '1'), row('b', 'B'), row('c', 'C')]
    const after = [row('a', 'A', '2'), row('b', 'B'), row('d', 'D', null, null, true)]
    expect(diffList(before, after)).toEqual({
      inserts: [row('d', 'D', null, null, true)],
      updates: [{ id: 'a', expect: { name: 'A', quantity: '1', note: null }, set: { quantity: '2', note: null } }],
      deletes: [{ id: 'c', name: 'C', quantity: null, note: null }],
    })
  })
})
