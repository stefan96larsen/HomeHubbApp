import type { Category, HistoryEntry } from './types'

/**
 * Guesses a category for a new item.
 * 1. If the family has added this item before, reuse the category it had last time
 *    (so a manual correction is remembered forever).
 * 2. Otherwise match Danish/English keywords against the default category names
 *    (Danish names; the English names of the first version still work).
 * 3. Otherwise "Andet".
 */

const KEYWORDS: Array<[string, string[]]> = [
  [
    'Baby & kæledyr',
    [
      'ble',
      'bleer',
      'diaper',
      'nappies',
      'vådserviet',
      'wipes',
      'modermælk',
      'babymad',
      'hundemad',
      'dog food',
      'kattemad',
      'cat food',
      'kattegrus',
      'cat litter',
      'foder',
      'godbidder',
    ],
  ],
  ['Frost', ['frost', 'frozen', 'frossen', 'frosne', 'is', 'ice cream', 'pizza', 'ærter', 'peas', 'pommes', 'fries', 'fiskepinde']],
  [
    'Pasta, ris & konserves',
    [
      'pasta',
      'spaghetti',
      'penne',
      'lasagne',
      'makaroni',
      'ris',
      'rice',
      'nudler',
      'noodles',
      'bønner',
      'beans',
      'flåede',
      'hakkede tomater',
      'kikærter',
      'chickpeas',
      'linser',
      'lentils',
      'dåse',
      'tun',
      'tunfisk',
      'tuna',
      'couscous',
      'bulgur',
      'quinoa',
      'majs',
      'corn',
      'kokosmælk',
      'coconut milk',
      'passata',
      'tomatpuré',
    ],
  ],
  ['Ost', ['ost', 'cheese', 'mozzarella', 'parmesan', 'feta', 'cheddar', 'brie', 'halloumi', 'flødeost', 'hytteost', 'cottage']],
  [
    'Mejeri & æg',
    [
      'mælk',
      'milk',
      'æg',
      'egg',
      'eggs',
      'smør',
      'butter',
      'yoghurt',
      'yogurt',
      'skyr',
      'fløde',
      'cream',
      'creme fraiche',
      'cremefraiche',
      'kærnemælk',
      'ymer',
      'margarine',
      'kvark',
    ],
  ],
  [
    'Pålæg & færdigretter',
    [
      'pålæg',
      'skinke',
      'ham',
      'salami',
      'rullepølse',
      'leverpostej',
      'hummus',
      'færdigret',
      'ready meal',
      'spegepølse',
      'kyllingepålæg',
      'frikadeller',
    ],
  ],
  [
    'Kød & fisk',
    [
      'hakket',
      'hakkebøf',
      'mince',
      'kylling',
      'chicken',
      'oksekød',
      'beef',
      'svinekød',
      'pork',
      'bacon',
      'laks',
      'salmon',
      'fisk',
      'fish',
      'rejer',
      'shrimp',
      'prawns',
      'torsk',
      'cod',
      'kød',
      'meat',
      'pølser',
      'sausage',
      'medister',
      'steak',
      'bøf',
      'filet',
      'mørbrad',
      'kotelet',
      'flæsk',
      'lam',
      'lamb',
    ],
  ],
  [
    'Frugt & grønt',
    [
      'æble',
      'apple',
      'banan',
      'banana',
      'pære',
      'pærer',
      'pear',
      'appelsin',
      'orange',
      'citron',
      'lemon',
      'lime',
      'agurk',
      'cucumber',
      'tomat',
      'tomato',
      'salat',
      'lettuce',
      'gulerod',
      'gulerødder',
      'carrot',
      'kartof',
      'potato',
      'løg',
      'onion',
      'hvidløg',
      'garlic',
      'peberfrugt',
      'bell pepper',
      'avocado',
      'broccoli',
      'blomkål',
      'champignon',
      'svampe',
      'mushroom',
      'spinat',
      'spinach',
      'druer',
      'grapes',
      'bær',
      'berries',
      'jordbær',
      'strawberr',
      'blåbær',
      'blueberr',
      'hindbær',
      'kiwi',
      'mango',
      'melon',
      'porre',
      'leek',
      'squash',
      'zucchini',
      'ingefær',
      'ginger',
      'persille',
      'basilikum',
      'koriander',
      'frugt',
      'fruit',
      'grønt',
      'kål',
      'cabbage',
      'selleri',
      'rødbede',
      'ananas',
      'pineapple',
      'clementin',
      'mandarin',
      'chili',
    ],
  ],
  [
    'Brød & bagværk',
    [
      'brød',
      'bread',
      'boller',
      'bolle',
      'rolls',
      'toast',
      'croissant',
      'wienerbrød',
      'tortilla',
      'wraps',
      'pita',
      'baguette',
      'knækbrød',
      'crispbread',
      'flute',
      'kanelsnegl',
      'bagel',
    ],
  ],
  [
    'Morgenmad & bagning',
    [
      'havregryn',
      'oats',
      'müsli',
      'musli',
      'muesli',
      'granola',
      'cornflakes',
      'cereal',
      'mel',
      'flour',
      'sukker',
      'sugar',
      'gær',
      'yeast',
      'bagepulver',
      'marmelade',
      'jam',
      'syltetøj',
      'honning',
      'honey',
      'nutella',
      'kaffe',
      'coffee',
      'te',
      'tea',
      'kakao',
      'cocoa',
      'vaniljesukker',
      'bagesoda',
    ],
  ],
  [
    'Krydderier, olie & saucer',
    [
      'salt',
      'peber',
      'pepper',
      'olie',
      'oil',
      'eddike',
      'vinegar',
      'ketchup',
      'mayo',
      'mayonnaise',
      'remoulade',
      'sennep',
      'mustard',
      'soja',
      'soy',
      'krydderi',
      'spice',
      'bouillon',
      'stock',
      'karry',
      'curry',
      'paprika',
      'kanel',
      'cinnamon',
      'dressing',
      'pesto',
      'sauce',
      'sovs',
      'oregano',
      'timian',
    ],
  ],
  [
    'Snacks & slik',
    [
      'chips',
      'slik',
      'candy',
      'sweets',
      'chokolade',
      'chocolate',
      'kiks',
      'cookies',
      'biscuits',
      'småkager',
      'nødder',
      'nuts',
      'mandler',
      'popcorn',
      'kage',
      'cake',
      'lakrids',
      'vingummi',
      'dip',
    ],
  ],
  [
    'Drikkevarer',
    [
      'vand',
      'water',
      'sodavand',
      'soda',
      'cola',
      'juice',
      'saft',
      'øl',
      'beer',
      'vin',
      'wine',
      'danskvand',
      'sparkling',
      'energidrik',
      'lemonade',
      'smoothie',
      'cider',
    ],
  ],
  [
    'Husholdning & rengøring',
    [
      'toiletpapir',
      'toilet paper',
      'køkkenrulle',
      'kitchen roll',
      'opvask',
      'dish',
      'vaskepulver',
      'vaskemiddel',
      'detergent',
      'skyllemiddel',
      'rengøring',
      'cleaning',
      'affaldsposer',
      'skraldeposer',
      'bin bags',
      'fryseposer',
      'stanniol',
      'foil',
      'bagepapir',
      'baking paper',
      'husholdningsfilm',
      'batterier',
      'batteries',
      'stearinlys',
      'candles',
      'svamp',
      'sponge',
      'klude',
      'servietter',
      'napkins',
      'elpærer',
      'lyspærer',
      'bulbs',
      'kaffefilter',
    ],
  ],
  [
    'Personlig pleje',
    [
      'shampoo',
      'balsam',
      'conditioner',
      'sæbe',
      'soap',
      'håndsæbe',
      'tandpasta',
      'toothpaste',
      'tandbørste',
      'toothbrush',
      'tandtråd',
      'floss',
      'deodorant',
      'deo',
      'barber',
      'razor',
      'bind',
      'tamponer',
      'vatpinde',
      'vat',
      'lotion',
      'creme',
      'solcreme',
      'sunscreen',
      'plaster',
      'plasters',
      'hårelastik',
      'mundskyl',
    ],
  ],
]

// Danish compounds end with the head noun (rugbrød, flødeost, hakkekød),
// so for these short words we also match the end of a word.
const SUFFIX_WORDS = new Set([
  'brød',
  'ost',
  'mælk',
  'kød',
  'bær',
  'kål',
  'olie',
  'sovs',
  'vand',
  'is',
  'øl',
  'sæbe',
  'pølser',
  'boller',
  'kiks',
  // Heads of common compounds ("appelsinjuice", "rødvin", "laksefilet", "kartoffelmel"):
  'juice',
  'vin',
  'fløde',
  'filet',
  'bouillon',
  'syltetøj',
  'mel',
  'chokolade',
  'ærter',
])

/** The keyword itself ("kikærter" is listed as such, so it beats the "-ærter" compound rule). */
function matchesExact(text: string, keyword: string): boolean {
  if (keyword.includes(' ')) return text.includes(keyword)
  return text.split(/[\s-]+/).some((w) => w === keyword)
}

/** A compound ending in the keyword: in Danish the last part says what it is ("appelsinjuice"). */
function matchesHead(text: string, keyword: string): boolean {
  if (keyword.includes(' ') || !SUFFIX_WORDS.has(keyword)) return false
  return text.split(/[\s-]+/).some((w) => w.length > keyword.length + 1 && w.endsWith(keyword))
}

function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matches(text: string, keyword: string): boolean {
  if (keyword.includes(' ')) return text.includes(keyword)
  const words = text.split(/[\s-]+/)
  return words.some((w) => {
    if (w === keyword) return true
    if (keyword.length >= 5 && w.startsWith(keyword)) return true
    if (SUFFIX_WORDS.has(keyword) && w.length > keyword.length + 1 && w.endsWith(keyword)) return true
    if (keyword.length >= 4 && w.startsWith(keyword) && w.length <= keyword.length + 3) return true
    return false
  })
}

/** Danish default category name -> its English name from the first version. */
const ENGLISH_NAME: Record<string, string> = {
  'Frugt & grønt': 'Fruit & vegetables',
  'Brød & bagværk': 'Bread & bakery',
  'Kød & fisk': 'Meat & fish',
  'Pålæg & færdigretter': 'Cold cuts & ready meals',
  'Mejeri & æg': 'Dairy & eggs',
  Ost: 'Cheese',
  'Pasta, ris & konserves': 'Pasta, rice & cans',
  'Morgenmad & bagning': 'Breakfast & baking',
  'Krydderier, olie & saucer': 'Spices, oils & sauces',
  'Snacks & slik': 'Snacks & sweets',
  Drikkevarer: 'Drinks',
  Frost: 'Frozen',
  'Husholdning & rengøring': 'Household & cleaning',
  'Personlig pleje': 'Personal care',
  'Baby & kæledyr': 'Baby & pets',
}

export function guessCategory(name: string, categories: Category[], history: HistoryEntry[]): string | null {
  const key = name.trim().toLowerCase()
  const known = history.find((h) => h.name_key === key)
  if (known?.category_id && categories.some((c) => c.id === known.category_id)) return known.category_id

  const text = normalise(name)
  const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]))
  const find = (danish: string) => byName.get(danish.toLowerCase()) ?? byName.get((ENGLISH_NAME[danish] ?? '').toLowerCase())
  // Whole words and compound heads first, so "kartoffelmel" is flour (mel), not potatoes.
  for (const match of [matchesExact, matchesHead, matches]) {
    for (const [catName, words] of KEYWORDS) {
      const id = find(catName)
      if (id && words.some((w) => match(text, w))) return id
    }
  }
  return byName.get('andet') ?? byName.get('other') ?? null
}

/** "2 milk", "2x milk", "500 g mince", "milk x2" -> { name, quantity } */
export function parseQuantity(input: string): { name: string; quantity: string | null } {
  const text = input.trim()
  const lead = text.match(/^(\d+(?:[.,]\d+)?\s*(?:x|stk\.?|pcs|kg|g|l|dl|cl|ml|pk|pakker?|bakker?|poser?|ds|dåser?)?)\s+(.+)$/i)
  if (lead) return { name: lead[2].trim(), quantity: lead[1].replace(/\s+/g, ' ').trim() }
  const trail = text.match(/^(.+?)\s+(?:x\s?(\d+)|(\d+)\s?x)$/i)
  if (trail) return { name: trail[1].trim(), quantity: `${trail[2] ?? trail[3]}x` }
  // Amount after the name: "hakket oksekød 500 g", "æg 10 stk", "mælk 2" (but not "Omega 3").
  const after = text.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(stk\.?|kg|g|l|dl|cl|ml|pk|pakker?|bakker?|poser?|ds|dåser?)?$/i)
  if (after && (after[3] || (after[2].length <= 2 && !/\b(?:omega|vitamin|b|d|nr|str|libero|pampers|bleer?|størrelse)$/i.test(after[1]))))
    return { name: after[1].trim(), quantity: `${after[2]}${after[3] ? ` ${after[3]}` : ''}` }
  return { name: text, quantity: null }
}
