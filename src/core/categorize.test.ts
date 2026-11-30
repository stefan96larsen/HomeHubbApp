import { describe, expect, it } from 'vitest'
import type { Category, HistoryEntry } from './types'
import { guessCategory, parseQuantity } from './categorize'

const names = [
  'Frugt & grønt',
  'Brød & bagværk',
  'Kød & fisk',
  'Pålæg & færdigretter',
  'Mejeri & æg',
  'Ost',
  'Pasta, ris & konserves',
  'Morgenmad & bagning',
  'Krydderier, olie & saucer',
  'Snacks & slik',
  'Drikkevarer',
  'Frost',
  'Husholdning & rengøring',
  'Personlig pleje',
  'Baby & kæledyr',
  'Andet',
]
const categories: Category[] = names.map((name, i) => ({ id: `c${i}`, household_id: 'h', name, emoji: '', sort_order: i * 10 }))
const id = (name: string) => categories.find((c) => c.name === name)!.id
const guess = (item: string, history: HistoryEntry[] = []) =>
  categories.find((c) => c.id === guessCategory(item, categories, history))?.name

describe('guessCategory', () => {
  it.each([
    ['Bananer', 'Frugt & grønt'],
    ['Pærer', 'Frugt & grønt'],
    ['Kikærter', 'Pasta, ris & konserves'],
    ['Lyspærer', 'Husholdning & rengøring'],
    ['Rugbrød', 'Brød & bagværk'],
    ['Hakket oksekød', 'Kød & fisk'],
    ['Leverpostej', 'Pålæg & færdigretter'],
    ['Letmælk', 'Mejeri & æg'],
    ['Milk', 'Mejeri & æg'],
    ['Flødeost', 'Ost'],
    ['Kokosmælk', 'Pasta, ris & konserves'],
    ['Havregryn', 'Morgenmad & bagning'],
    ['Toiletpapir', 'Husholdning & rengøring'],
    ['Vaniljeis', 'Frost'],
    ['Tandpasta', 'Personlig pleje'],
    ['Kattemad', 'Baby & kæledyr'],
  ])('%s → %s', (item, expected) => {
    expect(guess(item)).toBe(expected)
  })

  it('falls back to Andet for unknown items', () => {
    expect(guess('Fuglefrø-tingest')).toBe('Andet')
  })

  it('prefers the category the family used last time (corrections are remembered)', () => {
    const history: HistoryEntry[] = [
      { household_id: 'h', name_key: 'bananer', name: 'Bananer', category_id: id('Snacks & slik'), use_count: 3, last_used_at: '' },
    ]
    expect(guess('Bananer', history)).toBe('Snacks & slik')
  })

  it('ignores remembered categories that were deleted', () => {
    const history: HistoryEntry[] = [
      { household_id: 'h', name_key: 'bananer', name: 'Bananer', category_id: 'deleted', use_count: 3, last_used_at: '' },
    ]
    expect(guess('Bananer', history)).toBe('Frugt & grønt')
  })
})

it('still understands the English category names of the first version', () => {
  const english = ['Fruit & vegetables', 'Dairy & eggs', 'Other'].map((name, i) => ({
    id: `e${i}`,
    household_id: 'h',
    name,
    emoji: '',
    sort_order: i,
  }))
  expect(guessCategory('Bananer', english, [])).toBe('e0')
  expect(guessCategory('Mælk', english, [])).toBe('e1')
  expect(guessCategory('Fuglefrø-tingest', english, [])).toBe('e2')
})

describe('parseQuantity', () => {
  it.each([
    ['2 milk', 'milk', '2'],
    ['500 g hakket oksekød', 'hakket oksekød', '500 g'],
    ['2x skyr', 'skyr', '2x'],
    ['milk x2', 'milk', '2x'],
    ['1,5 l mælk', 'mælk', '1,5 l'],
    ['Bananer', 'Bananer', null],
  ])('"%s" → name "%s", quantity %s', (input, name, quantity) => {
    expect(parseQuantity(input)).toEqual({ name, quantity })
  })
})

describe('guessCategory: compounds go by their last part', () => {
  it.each([
    ['Kartoffelmel', 'Morgenmad & bagning'],
    ['Appelsinjuice', 'Drikkevarer'],
    ['Æblejuice', 'Drikkevarer'],
    ['Rødvin', 'Drikkevarer'],
    ['Laksefilet', 'Kød & fisk'],
    ['Piskefløde', 'Mejeri & æg'],
    ['Hindbærsyltetøj', 'Morgenmad & bagning'],
    ['Mælkechokolade', 'Snacks & slik'],
    ['Bananer', 'Frugt & grønt'],
    ['Pærer', 'Frugt & grønt'],
    ['Kikærter', 'Pasta, ris & konserves'],
    ['Lyspærer', 'Husholdning & rengøring'],
    ['Mælk', 'Mejeri & æg'],
  ])('%s → %s', (item, cat) => expect(guess(item)).toBe(cat))
})
