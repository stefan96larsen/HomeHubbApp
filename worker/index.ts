/**
 * HomeHubb Worker. Static files are served straight from the assets (free, no
 * Worker run); only /api/* reaches this code (`run_worker_first` in wrangler.jsonc).
 *
 * POST /api/receipt  { images: ["data:image/jpeg;base64,…", …] (1–4 photos of ONE receipt, top to bottom), categories: string[] }
 *   -> 200 ReadReceipt | 400 bad input | 401 not signed in | 413 too big | 422 unreadable | 502 AI error
 *
 * POST /api/recipe   { url: "https://…" } or { images: ["data:image/jpeg;base64,…"] (1–3 photos of one recipe) }
 *   -> 200 ImportedRecipe | 400 bad input | 401 | 413 | 422 no recipe found / page unreachable | 502 AI error
 *   Links: we fetch the page ourselves (public http(s) only, no cookies, 8 s, 3 MB, ≤ 3 redirects, each checked),
 *   read the schema.org Recipe block if there is one (else the page text) and let the model write a short card.
 *   With `accept: application/x-ndjson` the reply is a progress stream instead (one JSON object per line:
 *   fetch → found → ai, or photos → photo…, then done {recipe} or error {error}); bad input still gets a plain 4xx.
 *
 * Security: the caller must send their Supabase session (Authorization: Bearer
 * <access token> + apikey: <publishable key>), checked against our own Supabase
 * project's /auth/v1/user. Only family accounts exist (sign-ups are off). The
 * Worker holds no secrets, never stores the photo and never writes to the
 * database; the app saves the result under Row Level Security.
 */
import { buildPrompt, extractJson, mergeParts, sanitizeReceipt, type ReadReceipt } from './receipt'
import {
  buildRecipePrompt,
  describeRaw,
  findJsonLdRecipe,
  htmlToText,
  mergeRecipes,
  PROGRESS_TYPE,
  progressLine,
  safeUrl,
  sanitizeRecipe,
  wantsProgress,
  type ImportedRecipe,
  type RecipeProgress,
} from './recipe'

interface Env {
  AI: { run(model: string, input: unknown): Promise<unknown> }
  ASSETS: { fetch(request: Request): Promise<Response> }
  SUPABASE_URL: string
  /** Set in Cloudflare (not in wrangler.jsonc); only the keep-alive uses it. */
  SUPABASE_PUBLISHABLE_KEY?: string
}

/** Mistral Small 3.1: reads images, Apache-2.0 licence (fine for EU users), zero data retention on Workers AI. */
const MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'
/** The app shrinks photos to ≤ 1600 px JPEG (≈ 0.3–1 MB); base64 adds a third; up to 4 photos. */
const MAX_BODY_BYTES = 8_000_000
const MAX_IMAGES = 4
const IMAGE_PREFIX = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

/** Read a body, but stop (and drop it) as soon as it passes `limit` bytes. */
async function readLimited(source: Request | Response, limit: number): Promise<string | null> {
  if (!source.body) return ''
  const reader = (source.body as ReadableStream<Uint8Array>).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    all.set(c, offset)
    offset += c.byteLength
  }
  return new TextDecoder().decode(all)
}

async function isSignedIn(request: Request, env: Env): Promise<boolean> {
  const auth = request.headers.get('authorization') ?? ''
  const apikey = request.headers.get('apikey') ?? ''
  if (!/^Bearer [\w.-]{20,}$/.test(auth) || !apikey) return false
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { authorization: auth, apikey } })
  return res.ok
}

async function readReceipt(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Brug POST.' }, 405)
  let signedIn: boolean
  try {
    signedIn = await isSignedIn(request, env)
  } catch (e) {
    console.error('auth check failed', e)
    return json({ error: 'Kunne ikke tjekke login. Prøv igen om lidt.' }, 502)
  }
  if (!signedIn) return json({ error: 'Log ind igen.' }, 401)

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return json({ error: 'Billedet er for stort.' }, 413)
  const text = await readLimited(request, MAX_BODY_BYTES)
  if (text === null) return json({ error: 'Billedet er for stort.' }, 413)

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return json({ error: 'Ugyldig forespørgsel.' }, 400)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'Ugyldig forespørgsel.' }, 400)
  const body = parsed as { image?: unknown; images?: unknown; categories?: unknown }
  const images = (Array.isArray(body.images) ? body.images : [body.image]).filter((i): i is string => typeof i === 'string')
  const categories = Array.isArray(body.categories)
    ? body.categories.filter((c): c is string => typeof c === 'string' && c.length <= 60).slice(0, 40)
    : []
  if (images.length === 0 || images.length > MAX_IMAGES || !images.every((i) => IMAGE_PREFIX.test(i)))
    return json({ error: `Send 1–${MAX_IMAGES} billeder (JPEG, PNG eller WebP).` }, 400)

  // One AI call per photo, in parallel; the parts are stitched together in code.
  let parts: (ReadReceipt | null)[]
  try {
    parts = await Promise.all(images.map((image) => readPhoto(image, categories, env)))
  } catch (e) {
    console.error('AI error', e)
    return json({ error: 'Kvitteringslæseren svarer ikke. Prøv igen om lidt.' }, 502)
  }
  const receipt = mergeParts(parts.filter((p): p is ReadReceipt => p !== null))
  if (!receipt || receipt.lines.length === 0) return json({ error: 'Kunne ikke læse kvitteringen – prøv i bedre lys.' }, 422)
  return json(receipt)
}

async function readPhoto(image: string, categories: string[], env: Env): Promise<ReadReceipt | null> {
  const reply = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: buildPrompt(categories) },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this receipt.' },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
    max_tokens: 4096,
    temperature: 0,
  })
  const out = (reply ?? {}) as { response?: unknown }
  const raw = typeof out.response === 'string' ? extractJson(out.response) : out.response
  return sanitizeReceipt(raw, categories)
}

const MAX_RECIPE_IMAGES = 3
const MAX_PAGE_BYTES = 3_000_000
const MAX_REDIRECTS = 3

/** Fetch a public recipe page; every redirect target is checked with safeUrl as well. */
async function fetchPage(start: URL): Promise<{ html: string; url: URL } | { error: string; status: number }> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'da,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (compatible; HomeHubb recipe import)',
      },
    })
    if (res.status >= 300 && res.status < 400) {
      const next = safeUrl(new URL(res.headers.get('location') ?? '', url).toString())
      await res.body?.cancel()
      if (!next) return { error: 'Linket sender videre til en side, vi ikke åbner.', status: 422 }
      url = next
      continue
    }
    if (!res.ok) {
      await res.body?.cancel()
      return { error: 'Siden ville ikke dele opskriften. Tag et billede af den i stedet.', status: 422 }
    }
    if (!/html/i.test(res.headers.get('content-type') ?? '')) {
      await res.body?.cancel()
      return { error: 'Linket er ikke en webside med en opskrift.', status: 422 }
    }
    const html = await readLimited(res, MAX_PAGE_BYTES)
    if (html === null) return { error: 'Siden er for stor.', status: 413 }
    return { html, url }
  }
  return { error: 'Linket sender for mange gange videre.', status: 422 }
}

async function askModel(env: Env, content: unknown): Promise<unknown> {
  const reply = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: buildRecipePrompt() },
      { role: 'user', content },
    ],
    max_tokens: 2048,
    temperature: 0.1,
  })
  const out = (reply ?? {}) as { response?: unknown }
  return typeof out.response === 'string' ? extractJson(out.response) : out.response
}

/** The end of a recipe import: the recipe, or a message for the user with its HTTP status. */
type Outcome = { recipe: ImportedRecipe } | { error: string; status: number }
type Emit = (event: RecipeProgress) => void

async function readLink(env: Env, url: URL, emit: Emit): Promise<Outcome> {
  emit({ stage: 'fetch', host: url.hostname.replace(/^www\./, '') })
  let page: Awaited<ReturnType<typeof fetchPage>>
  try {
    page = await fetchPage(url)
  } catch (e) {
    console.error('page fetch failed', e)
    return { error: 'Siden svarer ikke. Prøv igen, eller tag et billede.', status: 422 }
  }
  if ('error' in page) return page
  const raw = findJsonLdRecipe(page.html)
  const source = raw ? describeRaw(raw) : htmlToText(page.html)
  // A recipe block is real by definition; only loose page text needs a minimum before we spend AI on it.
  if (!raw && source.length < 80) return { error: 'Kunne ikke finde en opskrift på siden.', status: 422 }
  emit(raw ? { stage: 'found', kind: 'recipe', ingredients: raw.ingredients.length } : { stage: 'found', kind: 'text' })
  emit({ stage: 'ai' })
  const recipe = sanitizeRecipe(await askModel(env, source), url.toString())
  if (!recipe) return { error: 'Kunne ikke finde en opskrift på siden.', status: 422 }
  return { recipe: { ...recipe, servings: recipe.servings ?? raw?.servings ?? null } }
}

async function readPhotos(env: Env, images: string[], emit: Emit): Promise<Outcome> {
  emit({ stage: 'photos', total: images.length })
  let read = 0
  // One call per photo (an ingredients page and a method page), joined in code. Photos are never stored.
  const parts = await Promise.all(
    images.map(async (image) => {
      const part = sanitizeRecipe(
        await askModel(env, [
          { type: 'text', text: 'Read the recipe in this photo. It may be one page of several.' },
          { type: 'image_url', image_url: { url: image } },
        ]),
        null,
        true,
      )
      emit({ stage: 'photo', done: ++read, total: images.length })
      return part
    }),
  )
  // Every photo must be readable: a lost method page would quietly give a recipe without its end.
  const failed = parts.findIndex((p) => p === null)
  if (failed !== -1)
    return {
      error:
        images.length > 1
          ? `Kunne ikke læse billede ${failed + 1}. Tag det igen i bedre lys.`
          : 'Kunne ikke læse en opskrift på billedet. Prøv i bedre lys.',
      status: 422,
    }
  const recipe = mergeRecipes(parts.filter((p): p is ImportedRecipe => p !== null))
  if (!recipe) return { error: 'Kunne ikke finde ingredienser på billederne.', status: 422 }
  return { recipe }
}

async function importRecipe(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Brug POST.' }, 405)
  let signedIn: boolean
  try {
    signedIn = await isSignedIn(request, env)
  } catch (e) {
    console.error('auth check failed', e)
    return json({ error: 'Kunne ikke tjekke login. Prøv igen om lidt.' }, 502)
  }
  if (!signedIn) return json({ error: 'Log ind igen.' }, 401)

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return json({ error: 'Billederne er for store.' }, 413)
  const text = await readLimited(request, MAX_BODY_BYTES)
  if (text === null) return json({ error: 'Billederne er for store.' }, 413)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return json({ error: 'Ugyldig forespørgsel.' }, 400)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'Ugyldig forespørgsel.' }, 400)
  const body = parsed as { url?: unknown; images?: unknown }

  // Bad input is answered with a plain status before any progress is sent.
  let work: (emit: Emit) => Promise<Outcome>
  if (body.url !== undefined) {
    const url = safeUrl(body.url)
    if (!url) return json({ error: 'Det ligner ikke et link til en opskrift.' }, 400)
    work = (emit) => readLink(env, url, emit)
  } else {
    const images = (Array.isArray(body.images) ? body.images : []).filter((i): i is string => typeof i === 'string')
    if (images.length === 0 || images.length > MAX_RECIPE_IMAGES || !images.every((i) => IMAGE_PREFIX.test(i)))
      return json({ error: `Send et link eller 1–${MAX_RECIPE_IMAGES} billeder.` }, 400)
    work = (emit) => readPhotos(env, images, emit)
  }
  const run = async (emit: Emit): Promise<Outcome> => {
    try {
      return await work(emit)
    } catch (e) {
      console.error('AI error', e)
      return { error: 'Opskriftslæseren svarer ikke. Prøv igen om lidt.', status: 502 }
    }
  }

  if (!wantsProgress(request.headers.get('accept'))) {
    const out = await run(() => {})
    return 'error' in out ? json({ error: out.error }, out.status) : json(out.recipe)
  }

  // Progress stream: the app shows how far the reading has come (page fetched, recipe found, AI writing…).
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const encoder = new TextEncoder()
  let gone = false
  let written: Promise<void> = Promise.resolve()
  const emit: Emit = (event) => {
    if (gone) return
    written = written
      .then(() => writer.write(encoder.encode(progressLine(event))))
      .catch(() => {
        gone = true // the phone went away; finish quietly
      })
  }
  ctx.waitUntil(
    (async () => {
      const out = await run(emit)
      emit('error' in out ? { stage: 'error', error: out.error } : { stage: 'done', recipe: out.recipe })
      await written
      await writer.close().catch(() => {})
    })(),
  )
  return new Response(readable, {
    headers: { 'content-type': `${PROGRESS_TYPE}; charset=utf-8`, 'cache-control': 'no-store, no-transform' },
  })
}

/**
 * Keep-alive: Supabase pauses free projects after a week without activity. The Cron Trigger in wrangler.jsonc calls
 * `public.ping()` (anon-callable on purpose) daily. It runs on Cloudflare, so unlike the GitHub workflow (disabled by
 * GitHub after 60 days without repo activity) it keeps working while the repo is quiet. A failure throws so it shows
 * as a failed invocation in the Worker's logs.
 */
async function keepAlive(env: Env): Promise<void> {
  const apikey = env.SUPABASE_PUBLISHABLE_KEY
  if (!apikey) throw new Error('Supabase keep-alive: add Secret SUPABASE_PUBLISHABLE_KEY to the Worker in Cloudflare.')
  let last = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, {
        method: 'POST',
        headers: { apikey, 'content-type': 'application/json' },
        body: '{}',
      })
      if (res.ok) return
      last = `HTTP ${res.status} ${(await res.text()).slice(0, 200)}`
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 20_000))
  }
  throw new Error(`Supabase keep-alive failed (${last}). It may be paused: dashboard → Restore project.`)
}

export default {
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(keepAlive(env))
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/receipt') return readReceipt(request, env)
    if (pathname === '/api/recipe') return importRecipe(request, env, ctx)
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404)
    return env.ASSETS.fetch(request)
  },
}
