/**
 * Recipe import, the pure parts (no Cloudflare APIs, unit-tested in recipe.test.ts):
 * which links we are willing to fetch, finding the recipe block most recipe sites
 * embed for search engines (schema.org Recipe in JSON-LD), turning a page into
 * plain text when there is none, the prompt, and a strict, size-limited result.
 */

export interface RecipeIngredient {
  /** Shopping-list name in Danish ("Hakket oksekød"). */
  name: string
  /** "500 g", "2", "2 fed", or null ("efter smag"). */
  quantity: string | null
  /** Kind or brand that matters when buying ("8-12 %"), else null. */
  note: string | null
  /** A basic most kitchens have (salt, pepper, oil…). */
  staple: boolean
}

export interface ImportedRecipe {
  name: string
  servings: number | null
  ingredients: RecipeIngredient[]
  /** Short cooking steps (one sentence each). */
  steps: string[]
  source_url: string | null
}

/** What the page's recipe block says, before the AI tidies it. */
export interface RawRecipe {
  name: string
  servings: number | null
  ingredients: string[]
  instructions: string[]
}

export const MAX_STEPS = 8
/** Steps kept when several photographed pages are joined (the database allows 15). */
export const MAX_MERGED_STEPS = 15
const MAX_INGREDIENTS = 40
const MAX_PAGE_TEXT = 12_000

/**
 * Only ordinary public web pages: http(s) on the default port, a real host name
 * (no IP addresses, no localhost or internal names), no user:password@.
 */
export function safeUrl(input: unknown): URL | null {
  if (typeof input !== 'string' || input.length > 500) return null
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  if (!host.includes('.') || host.endsWith('.')) return null
  if (/^[\d.]+$/.test(host) || host.startsWith('[') || host.includes(':')) return null // IPv4 / IPv6 literal
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) return null
  return url
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  aelig: 'æ',
  AElig: 'Æ',
  oslash: 'ø',
  Oslash: 'Ø',
  aring: 'å',
  Aring: 'Å',
  eacute: 'é',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  times: '×',
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z]+\d*);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
    }
    return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? m
  })
}

const clean = (s: unknown): string =>
  typeof s === 'string'
    ? decodeEntities(s.replace(/<[^>]*>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim()
    : ''

const isRecipe = (node: Record<string, unknown>) => {
  const t = node['@type']
  return t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))
}

/** Depth-first search for the first schema.org Recipe in parsed JSON-LD. */
function findRecipeNode(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findRecipeNode(n, depth + 1)
      if (hit) return hit
    }
    return null
  }
  const obj = node as Record<string, unknown>
  if (isRecipe(obj)) return obj
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement']) {
    const hit = findRecipeNode(obj[key], depth + 1)
    if (hit) return hit
  }
  return null
}

/** "4 personer", ["4", "4 portioner"], 4 -> 4. */
export function parseServings(v: unknown): number | null {
  const first: unknown = Array.isArray(v) ? v.find((x) => typeof x === 'number' || typeof x === 'string') : v
  const m = typeof first === 'number' || typeof first === 'string' ? String(first).match(/\d+/) : null
  const n = m ? Number(m[0]) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null
}

/** recipeInstructions: a string, strings, HowToStep{text} or HowToSection{itemListElement}. */
function instructionTexts(v: unknown, depth = 0): string[] {
  if (depth > 4 || v == null) return []
  if (typeof v === 'string')
    return clean(v)
      .split(/(?<=[.!])\s+(?=[A-ZÆØÅ])|\s*\n\s*/)
      .filter(Boolean)
  if (Array.isArray(v)) return v.flatMap((x) => instructionTexts(x, depth + 1))
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (o.itemListElement) return instructionTexts(o.itemListElement, depth + 1)
    return instructionTexts(o.text ?? o.name, depth + 1)
  }
  return []
}

/** The recipe block from a page's JSON-LD, or null when the page has none. */
export function findJsonLdRecipe(html: string): RawRecipe | null {
  const blocks = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)
  for (const [, body] of blocks) {
    let parsed: unknown
    try {
      parsed = JSON.parse(body.trim())
    } catch {
      continue
    }
    const node = findRecipeNode(parsed)
    if (!node) continue
    const ingredients = (
      Array.isArray(node.recipeIngredient) ? node.recipeIngredient : Array.isArray(node.ingredients) ? node.ingredients : []
    )
      .map(clean)
      .filter(Boolean)
      .slice(0, MAX_INGREDIENTS)
    if (ingredients.length === 0) continue
    return {
      name: clean(node.name).slice(0, 120),
      servings: parseServings(node.recipeYield),
      ingredients,
      instructions: instructionTexts(node.recipeInstructions).slice(0, 40),
    }
  }
  return null
}

/** Readable text of a page without scripts, menus and footers (for pages without a recipe block). */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\r]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .slice(0, MAX_PAGE_TEXT)
}

/** What we send the model for a link: the recipe block if there is one, else the page text. */
export function describeRaw(raw: RawRecipe): string {
  return [
    `Name: ${raw.name}`,
    `Servings: ${raw.servings ?? 'unknown'}`,
    'Ingredients:',
    ...raw.ingredients.map((i) => `- ${i}`),
    'Method:',
    ...raw.instructions.map((s, n) => `${n + 1}. ${s}`),
  ]
    .join('\n')
    .slice(0, MAX_PAGE_TEXT)
}

export function buildRecipePrompt(): string {
  return [
    'You turn a recipe into a short, practical Danish recipe card for a family shopping app.',
    'Reply with ONLY one JSON object, no prose, in exactly this form:',
    '{"name": string, "servings": number|null, "ingredients": [{"name": string, "quantity": string|null, "note": string|null, "staple": boolean}], "steps": [string]}',
    'Rules:',
    '- Write everything in Danish (translate if the recipe is in another language).',
    '- "name": the dish name, short, sentence case ("Lasagne", "Kylling i karry").',
    '- "servings": how many people the recipe is for, as a number; null if not stated.',
    '- "ingredients": one entry per thing to buy, in recipe order. "name" is what you would write on a shopping list, without preparation words ("2 fed hvidløg, finthakket" -> name "Hvidløg", quantity "2 fed"; "1 dåse hakkede tomater" -> "Hakkede tomater", "1 dåse").',
    '- "quantity": amount and unit in Danish short form ("500 g", "2 dl", "1 spsk", "2 fed", "1 dåse", "3"); null when there is none ("salt efter smag"). Use a comma as decimal separator.',
    '- "note": only what matters when buying (fat %, type or brand: "8-12 %", "groft"); otherwise null. Never cooking instructions.',
    '- "staple": true for basics most kitchens already have: salt, peber, olie, olivenolie, smør, mel, sukker, eddike, tørrede krydderier, bouillonterning. Otherwise false.',
    '- Leave out water. Leave out ingredients for optional serving suggestions.',
    `- "steps": at most ${MAX_STEPS} short steps, each one sentence of at most 15 words, imperative ("Brun kødet med løget, 5 min."). Keep temperatures, times and amounts; drop stories, tips, ads and repetition.`,
    '- If there is no recipe, reply {"name": "", "servings": null, "ingredients": [], "steps": []}.',
  ].join('\n')
}

/** The model sometimes wraps JSON in prose or ``` fences: take the outermost {...}. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

const AMOUNT = /^(\d+(?:[.,]\d+)?)(?:\s+(.+))?$/

/**
 * Two amounts of the same ingredient (filling + sauce): "200 g" + "100 g" -> "300 g";
 * different units side by side ("2 dl + 1 dåse"); a missing amount adds nothing.
 */
export function addQuantity(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  const x = a.match(AMOUNT)
  const y = b.match(AMOUNT)
  if (x && y && (x[2] ?? '') === (y[2] ?? '')) {
    const sum = Math.round((Number(x[1].replace(',', '.')) + Number(y[1].replace(',', '.'))) * 1000) / 1000
    const n = String(sum).replace('.', ',')
    return (y[2] ? `${n} ${y[2]}` : n).slice(0, 40)
  }
  return `${a} + ${b}`.slice(0, 40)
}

const joinNotes = (a: string | null, b: string | null) =>
  !a ? b : !b || a.toLowerCase() === b.toLowerCase() ? a : `${a}, ${b}`.slice(0, 200)

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/**
 * Strict, bounded recipe for the app; null when no ingredients were read (or, for
 * one page of a photographed recipe, `allowNoIngredients`: then null only when empty).
 */
export function sanitizeRecipe(raw: unknown, sourceUrl: string | null, allowNoIngredients = false): ImportedRecipe | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const seen = new Map<string, RecipeIngredient>()
  const ingredients: RecipeIngredient[] = []
  for (const item of Array.isArray(r.ingredients) ? r.ingredients : []) {
    if (!item || typeof item !== 'object') continue
    const i = item as Record<string, unknown>
    const name = str(i.name, 120)
    if (!name) continue
    const next: RecipeIngredient = {
      name: name.charAt(0).toLocaleUpperCase('da') + name.slice(1),
      quantity: str(i.quantity, 40) || null,
      note: str(i.note, 200) || null,
      staple: i.staple === true,
    }
    // The same ingredient twice in one recipe (filling and sauce) is needed twice: add the amounts up.
    const key = name.toLocaleLowerCase('da')
    const prev = seen.get(key)
    if (prev) {
      prev.quantity = addQuantity(prev.quantity, next.quantity)
      prev.note = joinNotes(prev.note, next.note)
      prev.staple = prev.staple && next.staple
      continue
    }
    if (ingredients.length >= MAX_INGREDIENTS) continue
    seen.set(key, next)
    ingredients.push(next)
  }
  const steps = (Array.isArray(r.steps) ? r.steps : [])
    .map((s) => str(s, 200))
    .filter(Boolean)
    .slice(0, MAX_STEPS)
  if (ingredients.length === 0 && !(allowNoIngredients && steps.length > 0)) return null
  const name = str(r.name, 80)
  return {
    name: name ? name.charAt(0).toLocaleUpperCase('da') + name.slice(1) : 'Ny ret',
    servings: parseServings(r.servings),
    ingredients,
    steps,
    source_url: sourceUrl,
  }
}

/**
 * A recipe photographed over several pages: name/servings from the first that has them, the rest joined.
 * An ingredient seen on two pages with the same amount is the same line photographed twice (overlap);
 * with a different amount it is needed twice, so the amounts are added up.
 */
export function mergeRecipes(parts: ImportedRecipe[]): ImportedRecipe | null {
  if (!parts.some((p) => p.ingredients.length > 0)) return null
  const byName = new Map<string, RecipeIngredient>()
  // Amounts as read from the photos (not the running sum), so a repeated line is still recognised later.
  const read = new Map<string, Set<string | null>>()
  const ingredients: RecipeIngredient[] = []
  for (const part of parts)
    for (const ing of part.ingredients) {
      const key = ing.name.toLocaleLowerCase('da')
      const prev = byName.get(key)
      const seen = read.get(key) ?? new Set<string | null>()
      read.set(key, seen)
      if (!prev) {
        if (ingredients.length >= MAX_INGREDIENTS) continue
        const copy = { ...ing }
        byName.set(key, copy)
        ingredients.push(copy)
      } else if (!seen.has(ing.quantity)) {
        prev.quantity = addQuantity(prev.quantity, ing.quantity)
        prev.note = joinNotes(prev.note, ing.note)
      }
      seen.add(ing.quantity)
    }
  return {
    name: parts.find((p) => p.name !== 'Ny ret')?.name ?? 'Ny ret',
    servings: parts.find((p) => p.servings !== null)?.servings ?? null,
    ingredients,
    steps: parts.flatMap((p) => p.steps).slice(0, MAX_MERGED_STEPS),
    source_url: null,
  }
}

/**
 * Progress while a recipe is read, for apps that ask for it (`accept: application/x-ndjson`):
 * one JSON object per line, ending with `done` or `error`. Older apps get the plain JSON reply.
 */
export type RecipeProgress =
  | { stage: 'fetch'; host: string }
  | { stage: 'found'; kind: 'recipe'; ingredients: number }
  | { stage: 'found'; kind: 'text' }
  | { stage: 'ai' }
  | { stage: 'photos'; total: number }
  | { stage: 'photo'; done: number; total: number }
  | { stage: 'done'; recipe: ImportedRecipe }
  | { stage: 'error'; error: string }

export const PROGRESS_TYPE = 'application/x-ndjson'

/** True when the caller's Accept header asks for the progress stream. */
export function wantsProgress(accept: string | null): boolean {
  return (accept ?? '')
    .toLowerCase()
    .split(',')
    .some((part) => part.split(';')[0].trim() === PROGRESS_TYPE)
}

/** One line of the progress stream. */
export function progressLine(event: RecipeProgress): string {
  return `${JSON.stringify(event)}\n`
}
