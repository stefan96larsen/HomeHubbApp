import { describe, expect, it } from 'vitest'
import { addToNote, combineQuantity, planIngredients } from './plan'

describe('combineQuantity', () => {
  it('adds amounts with the same unit', () => {
    expect(combineQuantity('2', '1')).toBe('3')
    expect(combineQuantity('500 g', '250 g')).toBe('750 g')
    expect(combineQuantity('1,5 l', '0,5 l')).toBe('2 l')
    expect(combineQuantity('2x', '1 stk')).toBe('3')
  })
  it('keeps different units side by side', () => {
    expect(combineQuantity('500 g', '1 pakke')).toBe('500 g + 1 pakke')
  })
  it('treats a missing amount as "nothing extra"', () => {
    expect(combineQuantity(null, '2')).toBe('2')
    expect(combineQuantity('2', null)).toBe('2')
    expect(combineQuantity(null, null)).toBeNull()
  })
})

describe('addToNote', () => {
  it('appends the dish once', () => {
    expect(addToNote(null, 'Lasagne')).toBe('Lasagne')
    expect(addToNote('Schulstad', 'Lasagne')).toBe('Schulstad, Lasagne')
    expect(addToNote('Lasagne', 'lasagne')).toBe('Lasagne')
  })
})

describe('planIngredients', () => {
  const list = [
    { id: 'a', name: 'Løg', quantity: '1', note: null },
    { id: 'b', name: 'Mælk', quantity: '2', note: 'Arla' },
  ]

  it('adds missing ingredients and merges those already on the list', () => {
    const out = planIngredients(
      list,
      [
        { name: 'Hakket oksekød', quantity: '500 g', note: null },
        { name: 'løg', quantity: '2', note: null },
        { name: 'Lasagneplader', quantity: null, note: 'Barilla' },
      ],
      'Lasagne',
    )
    expect(out.updates).toEqual([{ id: 'a', quantity: '3', note: 'Lasagne' }])
    expect(out.inserts).toEqual([
      { name: 'Hakket oksekød', quantity: '500 g', note: 'Lasagne' },
      { name: 'Lasagneplader', quantity: null, note: 'Barilla, Lasagne' },
    ])
  })

  it('counts an ingredient listed twice in one recipe once', () => {
    const out = planIngredients(
      [],
      [
        { name: 'Hvidløg', quantity: '2', note: null },
        { name: 'hvidløg', quantity: '1', note: null },
      ],
      'Chili',
    )
    expect(out.inserts).toEqual([{ name: 'Hvidløg', quantity: '3', note: 'Chili' }])
  })

  it('does nothing for an empty recipe', () => {
    expect(planIngredients(list, [], 'Tomt')).toEqual({ inserts: [], updates: [] })
  })
})
