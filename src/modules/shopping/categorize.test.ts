import { describe, expect, it } from 'vitest'
import type { Category, HistoryEntry } from '../../core/types'
import { guessCategory, parseQuantity } from './categorize'

const names = [
  'Fruit & vegetables',
  'Bread & bakery',
  'Meat & fish',
  'Cold cuts & ready meals',
  'Dairy & eggs',
  'Cheese',
  'Pasta, rice & cans',
  'Breakfast & baking',
  'Spices, oils & sauces',
  'Snacks & sweets',
  'Drinks',
  'Frozen',
  'Household & cleaning',
  'Personal care',
  'Baby & pets',
  'Other',
]
const categories: Category[] = names.map((name, i) => ({ id: `c${i}`, household_id: 'h', name, emoji: '', sort_order: i * 10 }))
const id = (name: string) => categories.find((c) => c.name === name)!.id
const guess = (item: string, history: HistoryEntry[] = []) =>
  categories.find((c) => c.id === guessCategory(item, categories, history))?.name

describe('guessCategory', () => {
  it.each([
    ['Bananer', 'Fruit & vegetables'],
    ['Rugbrød', 'Bread & bakery'],
    ['Hakket oksekød', 'Meat & fish'],
    ['Leverpostej', 'Cold cuts & ready meals'],
    ['Letmælk', 'Dairy & eggs'],
    ['Milk', 'Dairy & eggs'],
    ['Flødeost', 'Cheese'],
    ['Kokosmælk', 'Pasta, rice & cans'],
    ['Havregryn', 'Breakfast & baking'],
    ['Toiletpapir', 'Household & cleaning'],
    ['Vaniljeis', 'Frozen'],
    ['Tandpasta', 'Personal care'],
    ['Kattemad', 'Baby & pets'],
  ])('%s → %s', (item, expected) => {
    expect(guess(item)).toBe(expected)
  })

  it('falls back to Other for unknown items', () => {
    expect(guess('Fuglefrø-tingest')).toBe('Other')
  })

  it('prefers the category the family used last time (corrections are remembered)', () => {
    const history: HistoryEntry[] = [
      { household_id: 'h', name_key: 'bananer', name: 'Bananer', category_id: id('Snacks & sweets'), use_count: 3, last_used_at: '' },
    ]
    expect(guess('Bananer', history)).toBe('Snacks & sweets')
  })

  it('ignores remembered categories that were deleted', () => {
    const history: HistoryEntry[] = [
      { household_id: 'h', name_key: 'bananer', name: 'Bananer', category_id: 'deleted', use_count: 3, last_used_at: '' },
    ]
    expect(guess('Bananer', history)).toBe('Fruit & vegetables')
  })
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
