import { describe, expect, it } from 'vitest'
import {
  addQuantity,
  buildRecipePrompt,
  decodeEntities,
  describeRaw,
  extractJson,
  findJsonLdRecipe,
  htmlToText,
  mergeRecipes,
  parseServings,
  progressLine,
  safeUrl,
  sanitizeRecipe,
  wantsProgress,
  type ImportedRecipe,
} from './recipe'

describe('safeUrl', () => {
  it('accepts ordinary recipe pages', () => {
    expect(safeUrl('https://www.valdemarsro.dk/lasagne/')?.hostname).toBe('www.valdemarsro.dk')
    expect(safeUrl(' http://mummum.dk/opskrift ')?.protocol).toBe('http:')
  })
  it('refuses anything that is not a public web page', () => {
    for (const bad of [
      'ftp://example.com/a',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'http://localhost/',
      'http://127.0.0.1/',
      'http://10.0.0.1/',
      'http://[::1]/',
      'http://router.local/',
      'http://intranet/',
      'https://user:pw@example.com/',
      'https://example.com:8080/',
      'not a url',
      42,
      `https://example.com/${'a'.repeat(600)}`,
    ])
      expect(safeUrl(bad), String(bad)).toBeNull()
  })
})

describe('parseServings / decodeEntities', () => {
  it('reads servings in common shapes', () => {
    expect(parseServings('4 personer')).toBe(4)
    expect(parseServings(['6', '6 portioner'])).toBe(6)
    expect(parseServings(2)).toBe(2)
    expect(parseServings('til mange')).toBeNull()
    expect(parseServings('500')).toBeNull()
  })
  it('decodes entities', () => {
    expect(decodeEntities('R&oslash;d &amp; gr&#248;n &frac12; dl &AElig;bler &aring;l &bogus;')).toBe('Rød & grøn ½ dl Æbler ål &bogus;')
  })
})

const page = (ld: unknown) =>
  `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><p>Min mormor elskede…</p></body></html>`

describe('findJsonLdRecipe', () => {
  it('reads a plain Recipe block', () => {
    const raw = findJsonLdRecipe(
      page({
        '@context': 'https://schema.org',
        '@type': 'Recipe',
        name: 'Lasagne',
        recipeYield: '4 personer',
        recipeIngredient: ['500 g hakket oksekød', '2 fed hvidløg, finthakket'],
        recipeInstructions: [
          { '@type': 'HowToStep', text: 'Brun kødet.' },
          { '@type': 'HowToSection', itemListElement: [{ '@type': 'HowToStep', text: 'Bag i 35 min.' }] },
        ],
      }),
    )
    expect(raw).toEqual({
      name: 'Lasagne',
      servings: 4,
      ingredients: ['500 g hakket oksekød', '2 fed hvidløg, finthakket'],
      instructions: ['Brun kødet.', 'Bag i 35 min.'],
    })
  })
  it('finds a Recipe inside @graph with a typed array, and splits a text method', () => {
    const raw = findJsonLdRecipe(
      page({
        '@graph': [
          { '@type': 'WebPage', name: 'x' },
          { '@type': ['Recipe', 'Thing'], name: 'Suppe', recipeIngredient: ['1 l bouillon'], recipeInstructions: 'Kog op. Server varm.' },
        ],
      }),
    )
    expect(raw?.name).toBe('Suppe')
    expect(raw?.instructions).toEqual(['Kog op.', 'Server varm.'])
  })
  it('skips broken blocks and pages without a recipe', () => {
    expect(findJsonLdRecipe('<script type="application/ld+json">{broken</script>')).toBeNull()
    expect(findJsonLdRecipe(page({ '@type': 'Article', name: 'Nyheder' }))).toBeNull()
    expect(findJsonLdRecipe('<p>no json</p>')).toBeNull()
  })
})

describe('htmlToText', () => {
  it('keeps the readable text and drops scripts, menus and footers', () => {
    const text = htmlToText(
      '<nav>Menu</nav><script>track()</script><h1>Boller</h1><ul><li>500 g mel</li><li>25 g gær</li></ul><footer>© 2026</footer>',
    )
    expect(text).toBe('Boller\n500 g mel\n25 g gær')
  })
})

describe('prompt and model reply', () => {
  it('asks for short Danish steps and staples', () => {
    const p = buildRecipePrompt()
    expect(p).toContain('at most 8 short steps')
    expect(p).toContain('"staple"')
  })
  it('describes a raw recipe compactly', () => {
    expect(describeRaw({ name: 'A', servings: null, ingredients: ['1 løg'], instructions: ['Hak.'] })).toBe(
      'Name: A\nServings: unknown\nIngredients:\n- 1 løg\nMethod:\n1. Hak.',
    )
  })
  it('extracts JSON from fenced replies', () => {
    expect(extractJson('```json\n{"name":"A"}\n```')).toEqual({ name: 'A' })
    expect(extractJson('nope')).toBeNull()
  })
})

describe('sanitizeRecipe', () => {
  it('bounds and cleans the model output', () => {
    const out = sanitizeRecipe(
      {
        name: 'lasagne',
        servings: '4',
        ingredients: [
          { name: 'hakket oksekød', quantity: '500 g', note: '8-12 %', staple: false },
          { name: 'Hakket oksekød', quantity: '250 g' },
          { name: 'Salt', quantity: null, staple: true },
          { name: '', quantity: '1' },
          'junk',
        ],
        steps: ['Brun kødet, 5 min.', '', ...Array.from({ length: 12 }, (_, i) => `Trin ${i}`)],
      },
      'https://example.com/lasagne',
    )
    expect(out).toEqual({
      name: 'Lasagne',
      servings: 4,
      ingredients: [
        { name: 'Hakket oksekød', quantity: '750 g', note: '8-12 %', staple: false },
        { name: 'Salt', quantity: null, note: null, staple: true },
      ],
      steps: ['Brun kødet, 5 min.', 'Trin 0', 'Trin 1', 'Trin 2', 'Trin 3', 'Trin 4', 'Trin 5', 'Trin 6'],
      source_url: 'https://example.com/lasagne',
    })
  })
  it('returns null without ingredients (unless a method-only page is allowed)', () => {
    expect(sanitizeRecipe({ name: 'X', ingredients: [], steps: ['Bag.'] }, null)).toBeNull()
    expect(sanitizeRecipe({ name: 'X', ingredients: [], steps: ['Bag.'] }, null, true)?.steps).toEqual(['Bag.'])
    expect(sanitizeRecipe(null, null)).toBeNull()
  })
})

describe('addQuantity', () => {
  it('adds the same unit and keeps different units side by side', () => {
    expect(addQuantity('200 g', '100 g')).toBe('300 g')
    expect(addQuantity('1,5 dl', '1 dl')).toBe('2,5 dl')
    expect(addQuantity('2 dl', '1 dåse')).toBe('2 dl + 1 dåse')
    expect(addQuantity(null, '2')).toBe('2')
    expect(addQuantity('2', null)).toBe('2')
  })
})

describe('mergeRecipes', () => {
  const r = (over: Partial<ImportedRecipe>): ImportedRecipe => ({
    name: 'Ny ret',
    servings: null,
    ingredients: [],
    steps: [],
    source_url: null,
    ...over,
  })
  it('joins an ingredients page and a method page', () => {
    const out = mergeRecipes([
      r({ name: 'Boller', servings: 12, ingredients: [{ name: 'Mel', quantity: '500 g', note: null, staple: true }] }),
      r({ steps: ['Ælt dejen.', 'Bag 12 min ved 200°.'] }),
    ])
    expect(out).toMatchObject({ name: 'Boller', servings: 12, steps: ['Ælt dejen.', 'Bag 12 min ved 200°.'] })
    expect(out?.ingredients).toHaveLength(1)
  })
  it('adds up an ingredient used on two pages, but not a line photographed twice', () => {
    const champ = (q: string) => ({ name: 'Champignon', quantity: q, note: null, staple: false })
    expect(mergeRecipes([r({ ingredients: [champ('200 g')] }), r({ ingredients: [champ('100 g')] })])?.ingredients[0].quantity).toBe(
      '300 g',
    )
    expect(mergeRecipes([r({ ingredients: [champ('200 g')] }), r({ ingredients: [champ('200 g')] })])?.ingredients[0].quantity).toBe(
      '200 g',
    )
  })
  it('recognises a repeated line on a third page after amounts were added', () => {
    const champ = (q: string) => ({ name: 'Champignon', quantity: q, note: null, staple: false })
    const out = mergeRecipes([
      r({ ingredients: [champ('200 g')] }),
      r({ ingredients: [champ('100 g')] }),
      r({ ingredients: [champ('100 g')] }),
    ])
    expect(out?.ingredients[0].quantity).toBe('300 g')
  })
  it('keeps the steps of two method pages (up to 15)', () => {
    const five = (p: string) => Array.from({ length: 5 }, (_, i) => `${p}${i}`)
    const out = mergeRecipes([
      r({ ingredients: [{ name: 'Mel', quantity: null, note: null, staple: true }], steps: five('a') }),
      r({ steps: five('b') }),
    ])
    expect(out?.steps).toHaveLength(10)
  })
  it('needs at least one ingredient', () => {
    expect(mergeRecipes([r({ steps: ['Bag.'] })])).toBeNull()
  })
})

describe('progress stream', () => {
  it('is only sent to apps that ask for it', () => {
    expect(wantsProgress('application/x-ndjson')).toBe(true)
    expect(wantsProgress('application/json, application/x-ndjson;q=0.9')).toBe(true)
    expect(wantsProgress('Application/X-NDJSON')).toBe(true)
    expect(wantsProgress('application/json')).toBe(false)
    expect(wantsProgress('*/*')).toBe(false)
    expect(wantsProgress(null)).toBe(false)
  })

  it('writes one JSON object per line', () => {
    expect(progressLine({ stage: 'fetch', host: 'www.valdemarsro.dk' })).toBe('{"stage":"fetch","host":"www.valdemarsro.dk"}\n')
    const line = progressLine({ stage: 'error', error: 'Siden svarer ikke.\nPrøv igen.' })
    expect(line.split('\n')).toHaveLength(2) // a newline inside a message is escaped, never a line break
    expect(JSON.parse(line)).toEqual({ stage: 'error', error: 'Siden svarer ikke.\nPrøv igen.' })
  })
})
