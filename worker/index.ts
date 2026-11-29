/**
 * HomeHubb Worker. Static files are served straight from the assets (free, no
 * Worker run); only /api/* reaches this code (`run_worker_first` in wrangler.jsonc).
 *
 * POST /api/receipt  { image: "data:image/jpeg;base64,…", categories: string[] }
 *   -> 200 ReadReceipt | 400 bad input | 401 not signed in | 413 too big | 422 unreadable | 502 AI error
 *
 * Security: the caller must send their Supabase session (Authorization: Bearer
 * <access token> + apikey: <publishable key>), checked against our own Supabase
 * project's /auth/v1/user. Only family accounts exist (sign-ups are off). The
 * Worker holds no secrets, never stores the photo and never writes to the
 * database; the app saves the result under Row Level Security.
 */
import { buildPrompt, extractJson, sanitizeReceipt } from './receipt'

interface Env {
  AI: { run(model: string, input: unknown): Promise<unknown> }
  ASSETS: { fetch(request: Request): Promise<Response> }
  SUPABASE_URL: string
}

/** Mistral Small 3.1: reads images, Apache-2.0 licence (fine for EU users), zero data retention on Workers AI. */
const MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'
/** The app shrinks photos to ≤ 2000 px JPEG (≈ 0.5–1.5 MB); base64 adds a third. */
const MAX_BODY_BYTES = 3_000_000
const IMAGE_PREFIX = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

/** Read the body, but stop (and drop it) as soon as it passes `limit` bytes. */
async function readLimited(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return ''
  const reader = (request.body as ReadableStream<Uint8Array>).getReader()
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
  const body = parsed as { image?: unknown; categories?: unknown }
  const image = typeof body.image === 'string' ? body.image : ''
  const categories = Array.isArray(body.categories)
    ? body.categories.filter((c): c is string => typeof c === 'string' && c.length <= 60).slice(0, 40)
    : []
  if (!IMAGE_PREFIX.test(image)) return json({ error: 'Send et billede (JPEG, PNG eller WebP).' }, 400)

  let reply: unknown
  try {
    reply = await env.AI.run(MODEL, {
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
  } catch (e) {
    console.error('AI error', e)
    return json({ error: 'Kvitteringslæseren svarer ikke. Prøv igen om lidt.' }, 502)
  }

  const out = (reply ?? {}) as { response?: unknown }
  const raw = typeof out.response === 'string' ? extractJson(out.response) : out.response
  const receipt = sanitizeReceipt(raw, categories)
  if (!receipt || receipt.lines.length === 0) return json({ error: 'Kunne ikke læse kvitteringen – prøv i bedre lys.' }, 422)
  return json(receipt)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/receipt') return readReceipt(request, env)
    if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404)
    return env.ASSETS.fetch(request)
  },
}
