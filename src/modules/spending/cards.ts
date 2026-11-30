import type { PaymentCard, SpendingReceipt } from './types'

/** Which receipts the overview shows: 'all', one card's id, or 'none' (receipts without a card). */
export type CardFilter = string

export const ALL_CARDS = 'all'
export const NO_CARD = 'none'

/** The card a new receipt starts with: the household's default, if any. */
export function defaultCardId(cards: PaymentCard[]): string | null {
  return cards.find((c) => c.is_default)?.id ?? null
}

/** A filter that still makes sense: a card deleted meanwhile falls back to every receipt. */
export function validFilter(filter: CardFilter, cards: PaymentCard[]): CardFilter {
  if (filter === ALL_CARDS || filter === NO_CARD) return filter
  return cards.some((c) => c.id === filter) ? filter : ALL_CARDS
}

export function filterByCard(receipts: SpendingReceipt[], filter: CardFilter): SpendingReceipt[] {
  if (filter === ALL_CARDS) return receipts
  if (filter === NO_CARD) return receipts.filter((r) => !r.card_id)
  return receipts.filter((r) => r.card_id === filter)
}

/** Trimmed name, or a Danish reason it can't be used (1–40 characters, unique in the household). */
export function checkCardName(name: string, cards: PaymentCard[], ownId?: string): { name: string } | { error: string } {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean) return { error: 'Skriv et navn til kortet.' }
  if (clean.length > 40) return { error: 'Navnet må højst være 40 tegn.' }
  // Card numbers never go in here: the name is only a nickname.
  if (/\d{6,}/.test(clean.replace(/[\s-]/g, ''))) return { error: 'Skriv ikke kortnummeret – kun et navn, fx "Fælleskort".' }
  if (cards.some((c) => c.id !== ownId && c.name.trim().toLowerCase() === clean.toLowerCase()))
    return { error: 'Der findes allerede et kort med det navn.' }
  return { name: clean }
}
