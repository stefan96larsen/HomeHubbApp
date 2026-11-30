import { describe, expect, it } from 'vitest'
import { ALL_CARDS, NO_CARD, checkCardName, defaultCardId, filterByCard, validFilter } from './cards'
import type { PaymentCard, SpendingReceipt } from './types'

const card = (id: string, name: string, is_default = false): PaymentCard => ({
  id,
  household_id: 'h',
  name,
  is_default,
  sort_order: 0,
})
const receipt = (id: string, card_id: string | null) => ({ id, card_id }) as SpendingReceipt
const cards = [card('a', 'Fælleskort', true), card('b', 'Stefans Visa')]

describe('cards', () => {
  it('starts new receipts on the default card', () => {
    expect(defaultCardId(cards)).toBe('a')
    expect(defaultCardId([card('b', 'X')])).toBeNull()
  })

  it('filters receipts by card', () => {
    const rs = [receipt('1', 'a'), receipt('2', 'b'), receipt('3', null)]
    expect(filterByCard(rs, ALL_CARDS).map((r) => r.id)).toEqual(['1', '2', '3'])
    expect(filterByCard(rs, 'b').map((r) => r.id)).toEqual(['2'])
    expect(filterByCard(rs, NO_CARD).map((r) => r.id)).toEqual(['3'])
  })

  it('falls back to all receipts when the chosen card is gone', () => {
    expect(validFilter('b', cards)).toBe('b')
    expect(validFilter('gone', cards)).toBe(ALL_CARDS)
    expect(validFilter(NO_CARD, [])).toBe(NO_CARD)
  })

  it('checks names', () => {
    expect(checkCardName('  Mit   kort ', cards)).toEqual({ name: 'Mit kort' })
    expect(checkCardName('', cards)).toHaveProperty('error')
    expect(checkCardName('x'.repeat(41), cards)).toHaveProperty('error')
    expect(checkCardName('fælleskort', cards)).toHaveProperty('error')
    expect(checkCardName('Fælleskort', cards, 'a')).toEqual({ name: 'Fælleskort' })
    expect(checkCardName('Visa 4571 2345 6789', cards)).toHaveProperty('error')
    expect(checkCardName('Visa 1234', cards)).toEqual({ name: 'Visa 1234' })
  })
})
