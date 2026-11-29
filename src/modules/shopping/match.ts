import type { Offer } from '../../core/types'

// ------------------------------------------------------------------ matching

// Items are often written in English while leaflets are Danish.
const SYNONYMS: Record<string, string[]> = {
  milk: ['mælk', 'letmælk', 'minimælk', 'sødmælk'],
  eggs: ['æg'],
  egg: ['æg'],
  butter: ['smør'],
  cheese: ['ost'],
  coffee: ['kaffe'],
  tea: ['te'],
  bread: ['brød', 'rugbrød', 'franskbrød'],
  'rye bread': ['rugbrød'],
  chicken: ['kylling'],
  mince: ['hakket'],
  'minced beef': ['hakket oksekød'],
  beef: ['oksekød', 'okse'],
  pork: ['svinekød', 'gris'],
  bacon: ['bacon'],
  salmon: ['laks'],
  fish: ['fisk'],
  shrimp: ['rejer'],
  banana: ['banan'],
  bananas: ['bananer'],
  apple: ['æble'],
  apples: ['æbler'],
  potatoes: ['kartofler'],
  potato: ['kartofler'],
  carrots: ['gulerødder'],
  onions: ['løg'],
  onion: ['løg'],
  tomatoes: ['tomater'],
  cucumber: ['agurk'],
  yoghurt: ['yoghurt'],
  yogurt: ['yoghurt'],
  cream: ['fløde'],
  beer: ['øl'],
  wine: ['vin'],
  juice: ['juice'],
  soda: ['sodavand'],
  water: ['vand'],
  pasta: ['pasta'],
  rice: ['ris'],
  oats: ['havregryn'],
  flour: ['mel'],
  sugar: ['sukker'],
  chocolate: ['chokolade'],
  chips: ['chips'],
  candy: ['slik'],
  sweets: ['slik'],
  'toilet paper': ['toiletpapir'],
  'kitchen roll': ['køkkenrulle'],
  detergent: ['vaskemiddel'],
  'ice cream': ['is'],
  pizza: ['pizza'],
  sausages: ['pølser'],
  ham: ['skinke'],
}

const STOP = new Set(['eller', 'og', 'med', 'uden', 'pr', 'stk', 'g', 'kg', 'l', 'cl', 'ml', 'dl', 'the', 'and', 'or', 'of', 'a', 'x'])

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w))
}

// Words that end like a grocery but are something else (pålæg is not æg).
const FALSE_ENDINGS: Record<string, string[]> = {
  æg: ['læg'],
  ost: ['kost', 'frokost', 'post'],
  is: ['ris', 'pris', 'kiwis', 'paris'],
  vin: ['svin'],
  øl: ['søl'],
}

function tokenMatches(needle: string, word: string): boolean {
  if (word === needle) return true
  // Plural/inflection: banan -> bananer, kylling -> kyllingefilet
  if (needle.length >= 4 && word.startsWith(needle) && word.length - needle.length <= 6) return true
  // Danish compounds end with the head noun: sødmælk, flødeost, rugbrød, frilandsæg
  if (word.length >= needle.length + 2 && word.endsWith(needle)) {
    return !(FALSE_ENDINGS[needle] ?? []).some((bad) => word.endsWith(bad))
  }
  return false
}

/** Alternative spellings to search for (the name itself + Danish synonyms). */
function variants(name: string): string[][] {
  const lower = name.toLowerCase().trim()
  const out: string[][] = [words(lower)]
  for (const [en, das] of Object.entries(SYNONYMS)) {
    if (lower === en || lower.endsWith(' ' + en) || lower.startsWith(en + ' ')) {
      for (const da of das) out.push(words(lower.replace(en, da)))
    }
  }
  return out.filter((v) => v.length > 0)
}

/** Offers whose heading mentions every word of the item name (in any variant). */
export function matchOffers(itemName: string, offers: Offer[]): Offer[] {
  const vs = variants(itemName)
  if (vs.length === 0) return []
  return offers.filter((o) => {
    const hw = words(o.heading)
    return vs.some((v) => v.every((needle) => hw.some((w) => tokenMatches(needle, w))))
  })
}

/** Cheapest offer, preferring the currently selected store. */
export function bestOffer(matches: Offer[], preferDealer: string | null | undefined): Offer | null {
  if (matches.length === 0) return null
  const sorted = matches.slice().sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9))
  return sorted.find((o) => o.dealer_id === preferDealer) ?? sorted[0]
}

export function searchOffers(query: string, offers: Offer[]): Offer[] {
  const q = words(query)
  if (q.length === 0) return []
  return offers.filter((o) => {
    const hw = words(o.heading + ' ' + (o.description ?? ''))
    return q.every((needle) => hw.some((w) => w === needle || w.startsWith(needle) || (needle.length >= 3 && w.endsWith(needle))))
  })
}

export function kr(n: number | null): string {
  if (n === null) return ''
  return `${n.toLocaleString('da-DK', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} kr`
}

export function storeLabel(dealerName: string): string {
  const map: Record<string, string> = { 'REMA 1000': 'Rema', MENY: 'Meny', '365discount': '365' }
  return map[dealerName] ?? dealerName
}

export function validUntil(o: Offer): string {
  if (!o.run_till) return ''
  const now = Date.now()
  if (o.run_from && Date.parse(o.run_from) > now) {
    return 'from ' + new Date(o.run_from).toLocaleDateString('en-GB', { weekday: 'short' })
  }
  return (
    'until ' + new Date(Date.parse(o.run_till) - 1000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  )
}
