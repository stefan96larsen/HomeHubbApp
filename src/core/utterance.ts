import { normaliseAmount, nameKey } from './amount'
import { parseQuantity } from './categorize'

/**
 * Turns a spoken (dictated) or typed Danish sentence into shopping items.
 *   "jeg skal bruge 5 bananer, et rugbrød af schulstad og en pose chiafrø"
 *   -> [{5, Bananer}, {Rugbrød, note Schulstad}, {1 pose, Chiafrø}]
 * Pure function, unit-tested in utterance.test.ts.
 */
export interface ParsedItem {
  name: string
  quantity: string | null
  note: string | null
}

const MAX_ITEMS = 20

// Split between items: commas (but not decimal commas like "1,5"), semicolons,
// new lines, sentence ends from dictation, and the words "og", "så", "plus".
// A full stop after an abbreviation ("2 dl. fløde", "ca. 1 kg", "Dr. Oetker") does not end an item.
// (A Unicode-aware boundary: JS's \b treats æøå as non-letters, so "Æg." would look like "g.")
const SEPARATORS =
  /(?<!\d),|,(?!\d)|;|\n|(?<!(?:^|[^\p{L}\p{N}])(?:stk|dl|cl|ml|l|kg|g|pk|ds|ca|dr|hr|fx))[.!?](?:\s+|$)|\s+(?:og|så|plus)\s+/iu

// Words people say before the item itself ("jeg skal bruge …", "husk …").
const END = String.raw`(?:\s+|$)`
const FILLERS = [
  new RegExp(String.raw`^(?:jeg|vi)\s+skal\s+(?:også\s+)?(?:lige\s+)?(?:have|bruge|købe)` + END, 'i'),
  new RegExp(String.raw`^(?:jeg|vi)\s+(?:mangler|har\s+brug\s+for)` + END, 'i'),
  new RegExp(String.raw`^husk(?:\s+at)?(?:\s+købe)?` + END, 'i'),
  new RegExp(String.raw`^(?:køb|købe|tilføj|skriv)` + END, 'i'),
  new RegExp(String.raw`^(?:også|lige|noget|nogle|lidt|så|og|plus|ca\.?|cirka|omkring)` + END, 'i'),
]

const NUMBER_WORDS: Record<string, string> = {
  en: '1',
  et: '1',
  én: '1',
  ét: '1',
  to: '2',
  tre: '3',
  fire: '4',
  fem: '5',
  seks: '6',
  syv: '7',
  otte: '8',
  ni: '9',
  ti: '10',
  elleve: '11',
  tolv: '12',
  halv: '0,5',
  halvt: '0,5',
  halvanden: '1,5',
}

const UNITS: Record<string, string> = {
  pose: 'pose',
  poser: 'poser',
  pakke: 'pakke',
  pakker: 'pakker',
  bakke: 'bakke',
  bakker: 'bakker',
  dåse: 'dåse',
  dåser: 'dåser',
  kg: 'kg',
  kilo: 'kg',
  g: 'g',
  gram: 'g',
  l: 'l',
  liter: 'l',
  stk: 'stk',
  'stk.': 'stk',
  styk: 'stk',
  // Typed shorthands that parseQuantity always understood:
  x: 'x',
  pcs: 'stk',
  ml: 'ml',
  cl: 'cl',
  dl: 'dl',
  pk: 'pk',
  ds: 'dåse',
}

/** "2 poser", "en pakke", "500 g": an amount with nothing else. */
function onlyAmount(text: string): boolean {
  const words = text.trim().toLowerCase().split(/\s+/)
  const first = words[0] ?? ''
  if (!/^\d+(?:[.,]\d+)?$/.test(first) && !NUMBER_WORDS[first]) return false
  return words.slice(1).every((w) => !!UNITS[w.replace(/\.$/, '')] || !!UNITS[w])
}

const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase('da') + s.slice(1)

function stripFillers(part: string): string {
  let text = part.trim()
  for (let changed = true; changed;) {
    changed = false
    for (const f of FILLERS) {
      const next = text.replace(f, '')
      if (next !== text) {
        text = next.trim()
        changed = true
      }
    }
  }
  return text
}

/** "5 bananer", "en pose chiafrø", "et halvt kilo hakket oksekød", "mælk x2". */
function parsePart(raw: string): ParsedItem | null {
  let text = stripFillers(raw)
    .replace(/[.!?]+$/, '')
    .trim()
  if (!text) return null

  // "af Schulstad" / "fra Lurpak" at the end becomes the note.
  let note: string | null = null
  const brand = text.match(/^(.+?)\s+(?:af|fra)\s+(.+)$/i)
  // "2 poser af chips": what's before "af" is only an amount, so the rest is the item, not a brand.
  if (brand && !onlyAmount(brand[1])) {
    text = brand[1].trim()
    note = capitalise(brand[2].trim()).slice(0, 200)
  }

  const words = text.split(/\s+/)
  let i = 0
  // "et par" = 2
  let num: string | null = null
  let article = false
  if (/^et$/i.test(words[0] ?? '') && /^par$/i.test(words[1] ?? '')) {
    num = '2'
    i = 2
  } else {
    // "et halvt kilo": the article in front of a fraction is just grammar.
    if (/^(?:en|et)$/i.test(words[0] ?? '') && /^(?:halv|halvt|halvanden)$/i.test(words[1] ?? '')) i = 1
    const w = (words[i] ?? '').toLowerCase()
    if (/^\d+(?:[.,]\d+)?$/.test(w)) {
      num = w.replace('.', ',')
      i += 1
    } else if (NUMBER_WORDS[w]) {
      num = NUMBER_WORDS[w]
      article = w === 'en' || w === 'et' // "én" with an accent is a real one
      i += 1
    }
  }

  let unit: string | null = null
  const unitWord = (words[i] ?? '').toLowerCase()
  const unitKey = UNITS[unitWord] ? unitWord : unitWord.replace(/\.$/, '') // "2 dl. fløde"
  if (num && UNITS[unitKey]) {
    unit = UNITS[unitKey]
    i += 1
  }

  let name = words.slice(i).join(' ').trim()
  let quantity: string | null
  if (!num) {
    // No leading amount: fall back to the typed forms ("mælk x2", "500g mel").
    const pq = parseQuantity(text)
    name = pq.name
    quantity = normaliseAmount(pq.quantity)
  } else if (article && !unit) {
    // "et rugbrød" is grammar, not an amount: leave it to the default / picker.
    quantity = null
  } else {
    quantity = normaliseAmount(unit ? `${num} ${unit}` : num)
  }

  name = name.replace(/^(?:af|med)\s+/i, '').trim()
  if (!name) return null
  return { name: capitalise(name).slice(0, 120), quantity, note }
}

export function parseUtterance(input: string): ParsedItem[] {
  const parts = input.split(SEPARATORS)
  const byKey = new Map<string, ParsedItem>()
  for (const part of parts) {
    if (!part) continue
    const item = parsePart(part)
    if (!item) continue
    const key = nameKey(item.name)
    byKey.delete(key) // keep the last mention, in its new position
    byKey.set(key, item)
  }
  return [...byKey.values()].slice(0, MAX_ITEMS)
}
