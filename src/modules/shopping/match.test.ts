import { describe, expect, it } from 'vitest'
import type { Offer } from '../../core/types'
import { bestOffer, kr, matchOffers, searchOffers } from './match'

const offer = (dealer_id: string, heading: string, price: number): Offer => ({
  id: `${dealer_id}:${heading}`,
  dealer_id,
  dealer_name: dealer_id,
  heading,
  description: null,
  price,
  pre_price: null,
  quantity_text: null,
  image_url: null,
  run_from: null,
  run_till: null,
})

// Real headings from eTilbudsavis, week 49 2026.
const offers = [
  offer('rema', 'Arla sødmælk eller Karolines Køkken creme fraiche 18%', 12),
  offer('meny', 'DAVA DANSKE FRILANDSÆG', 25),
  offer('netto', 'Den Grønne Slagter pålæg eller kalkunbacon', 10),
  offer('365', 'Lurpak smør eller smørbar', 18),
  offer('rema', 'BKI Formalet eller instant kaffe', 33),
  offer('netto', 'Merrild eller Gevalia original formalet kaffe', 99),
  offer('365', 'Änglamark økologiske bananer', 22),
  offer('netto', 'Kohberg solsikke rugbrød', 9),
  offer('meny', 'JULEFROKOST', 159.95),
  offer('netto', 'Buko flødeost eller Puck labneh', 10),
  offer('meny', 'LAMBI TOILETPAPIR ELLER KØKKENRULLER', 19.95),
]
const headings = (item: string) => matchOffers(item, offers).map((o) => o.heading)

describe('matchOffers', () => {
  it('matches Danish compounds by their ending (sødmælk, frilandsæg, flødeost)', () => {
    expect(headings('Mælk')).toEqual(['Arla sødmælk eller Karolines Køkken creme fraiche 18%'])
    expect(headings('Æg')).toEqual(['DAVA DANSKE FRILANDSÆG'])
    expect(headings('Ost')).toContain('Buko flødeost eller Puck labneh')
  })

  it('does not confuse look-alike endings (pålæg is not æg, julefrokost is not ost)', () => {
    expect(headings('Æg')).not.toContain('Den Grønne Slagter pålæg eller kalkunbacon')
    expect(headings('Ost')).not.toContain('JULEFROKOST')
  })

  it('handles plurals (banan → bananer)', () => {
    expect(headings('Banan')).toEqual(['Änglamark økologiske bananer'])
  })

  it('translates common English item names to Danish', () => {
    expect(headings('Milk')).toEqual(headings('Mælk'))
    expect(headings('Eggs')).toEqual(headings('Æg'))
    expect(headings('Toilet paper')).toEqual(['LAMBI TOILETPAPIR ELLER KØKKENRULLER'])
  })

  it('requires every word of a multi-word item', () => {
    expect(headings('Solsikke rugbrød')).toEqual(['Kohberg solsikke rugbrød'])
    expect(headings('Solsikke kaffe')).toEqual([])
  })

  it('returns nothing for an item that is not on offer', () => {
    expect(headings('Agurk')).toEqual([])
  })
})

describe('bestOffer', () => {
  const coffee = matchOffers('Kaffe', offers)
  it('prefers the selected store', () => {
    expect(bestOffer(coffee, 'netto')?.dealer_id).toBe('netto')
  })
  it('otherwise picks the cheapest', () => {
    expect(bestOffer(coffee, 'lidl')?.price).toBe(33)
  })
  it('returns null when nothing matches', () => {
    expect(bestOffer([], 'netto')).toBeNull()
  })
})

describe('searchOffers', () => {
  it('finds offers by any word in the heading', () => {
    expect(searchOffers('kaffe', offers)).toHaveLength(2)
    expect(searchOffers('', offers)).toEqual([])
  })
})

describe('kr', () => {
  it('formats Danish prices', () => {
    expect(kr(12)).toBe('12 kr')
    expect(kr(19.95)).toBe('19,95 kr')
    expect(kr(null)).toBe('')
  })
})
