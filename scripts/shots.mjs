#!/usr/bin/env node
// Screenshot harness: renders every screen of the built app against a fake Supabase (made-up family in
// scripts/shots/fixtures.mjs), in dark and light, online, offline and while loading. Nothing reaches the network.
//
//   npm run shots                       → .shots/current/*.png
//   npm run shots -- --compare origin/main → also builds origin/main (git fetch first) in a temporary worktree, shoots it into .shots/base,
//                                         and lists every screen that differs (diff images in .shots/diff). Exit 1 on a difference, 2 if the harness fails.
//   npm run shots -- --only liste       → only screens whose name contains "liste"
//   npm run shots -- --scale 2          → sharper pictures (for people to look at)
//
// Needs Playwright with Chromium (pre-installed in Claude's cloud sessions; it is not a dependency of the app).
// Not part of `npm run check`: Cloudflare builds have no browser.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadEnv } from 'vite'
import { NOW, RPCS, TABLES, storedSession } from './shots/fixtures.mjs'

const ROOT = resolve(import.meta.dirname, '..')
/** The VITE_ variables this checkout builds with (.env files included); the base build gets the same ones. */
const BUILD_ENV = { ...loadEnv('production', ROOT, 'VITE_'), ...process.env }
const SUPABASE_URL = BUILD_ENV.VITE_SUPABASE_URL ?? 'https://wxhxahlpatcsiteurcza.supabase.co'
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split('.')[0]
/**
 * Wait after the screen has loaded, so delayed labels settle the same way every run: "Gemmer…" shows after 1.2 s, and
 * Liste's offline banner 2 s after the signal drops (useSettledFlag in ShoppingPage.tsx), so offline waits well past it.
 */
const SETTLE_MS = { online: 1800, offline: 4500, loading: 1800 }
/** Tables the app shell needs before any page shows: answered even in the "loading" screens. */
const SHELL_TABLES = new Set(['members', 'households', 'app_owners'])

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2)
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}
const OUT = resolve(ROOT, opt('out', '.shots'))
const COMPARE = opt('compare')
if (args.includes('--compare') && (!COMPARE || COMPARE.startsWith('--'))) {
  console.error('✗ --compare needs a git ref, e.g. --compare origin/main')
  process.exit(2)
}
const ONLY = opt('only')
const SCALE = Number(opt('scale', '1'))

function playwright() {
  try {
    return createRequire(import.meta.url)('playwright')
  } catch {
    console.error(
      '✗ Playwright is not installed here. In a Claude cloud session it is pre-installed; elsewhere: npm i -g playwright, npx playwright install chromium, and set NODE_PATH to the global node_modules',
    )
    process.exit(2)
  }
}

// ---------------------------------------------------------------- screens
const place = (area, page) => ({ area, pages: { [area]: page } })
const PAGES = [
  { name: 'liste', place: place('indkoeb', 'shopping') },
  { name: 'forbrug', place: place('indkoeb', 'spending') },
  { name: 'forbrug-forrige', place: place('indkoeb', 'spending'), tap: ['Forrige måned'] },
  { name: 'forbrug-kategori', place: place('indkoeb', 'spending'), tap: [/^Mejeri/] },
  { name: 'forbrug-vare', place: place('indkoeb', 'spending'), tap: [/^Mejeri/, /^Letmælk/] },
  { name: 'madplan', place: place('indkoeb', 'meals') },
  { name: 'konto', place: place('oekonomi', 'economy') },
  { name: 'oversigt', place: place('oekonomi', 'economy-overview') },
  { name: 'opgaver', place: place('opgaver', 'todo') },
  { name: 'hjem', place: place('indkoeb', 'shopping'), tap: 'Hjem' },
  { name: 'indstillinger', place: place('indkoeb', 'shopping'), tap: 'Indstillinger' },
  { name: 'drift', place: place('indkoeb', 'shopping'), tap: ['Indstillinger', 'Drift og brug'] },
]
/** online: loaded and settled. offline: loaded, then the signal drops. loading: nothing cached and the page's own data never arrives. */
const SCENARIOS = [
  { mode: 'online', pages: PAGES.map((p) => p.name) },
  { mode: 'offline', pages: ['liste', 'opgaver', 'forbrug'] },
  { mode: 'loading', pages: ['liste', 'forbrug', 'konto', 'opgaver'] },
]
const SHOTS = SCENARIOS.flatMap(({ mode, pages }) =>
  pages.flatMap((name) =>
    ['dark', 'light'].map((theme) => ({ ...PAGES.find((p) => p.name === name), mode, theme, file: `${name}-${mode}-${theme}.png` })),
  ),
).filter((s) => !ONLY || s.file.includes(ONLY))

// ---------------------------------------------------------------- fake Supabase
const unknownRequests = new Set()

/** A PostgREST filter value ("eq.x", "in.(a,b)", "is.null", "not.is.null", …) as a test on one cell. */
function filterTest(raw) {
  const not = raw.startsWith('not.')
  const expr = not ? raw.slice(4) : raw
  const dot = expr.indexOf('.')
  const op = expr.slice(0, dot)
  const value = expr.slice(dot + 1)
  const str = (v) => (v === null || v === undefined ? null : String(v))
  let test
  if (op === 'eq') test = (v) => str(v) === value
  else if (op === 'neq') test = (v) => str(v) !== value
  else if (op === 'in') {
    const set = new Set(
      value
        .replace(/^\(|\)$/g, '')
        .split(',')
        .map((s) => s.replace(/^"|"$/g, '')),
    )
    test = (v) => set.has(str(v))
  } else if (op === 'is') test = (v) => (value === 'null' ? v === null || v === undefined : str(v) === value)
  else if (op === 'gt') test = (v) => str(v) > value
  else if (op === 'gte') test = (v) => str(v) >= value
  else if (op === 'lt') test = (v) => str(v) < value
  else if (op === 'lte') test = (v) => str(v) <= value
  else return null
  return not ? (v) => !test(v) : test
}

function selectRows(table, params) {
  let rows = [...(TABLES[table] ?? [])]
  for (const [key, value] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue
    const test = filterTest(value)
    if (test) rows = rows.filter((r) => test(r[key]))
  }
  const order = params.get('order')
  if (order) {
    const keys = order.split(',').map((part) => {
      const [col, dir] = part.split('.')
      return { col, desc: dir === 'desc' }
    })
    rows.sort((a, b) => {
      for (const { col, desc } of keys) {
        if (a[col] === b[col]) continue
        const cmp = a[col] < b[col] ? -1 : 1
        return desc ? -cmp : cmp
      }
      return 0
    })
  }
  const limit = params.get('limit')
  return limit ? rows.slice(0, Number(limit)) : rows
}

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** Answers one request to the fake Supabase. `null` = leave it hanging (the "loading" screens). */
function answer(request, mode) {
  const url = new URL(request.url())
  const path = url.pathname
  const method = request.method()
  if (path.startsWith('/auth/v1/')) {
    const session = storedSession()
    if (path === '/auth/v1/user') return json(session.user)
    if (path === '/auth/v1/token') return json(session)
    if (path === '/auth/v1/factors') return json({ all: [], totp: [], phone: [] })
    if (path === '/auth/v1/logout') return { status: 204, body: '' }
    unknownRequests.add(`${method} ${path}`)
    return json({})
  }
  if (path === '/functions/v1/admin-users') {
    // Settings reads the family's people ahead of the Administrér familien sheet; nothing else is answered.
    const action = request.postDataJSON()?.action
    if (action === 'list') {
      const people = TABLES.members.map((m) => ({
        ...m,
        email: `${m.display_name.toLowerCase()}@example.invalid`,
        last_sign_in_at: NOW,
        mfa: 'off',
      }))
      return json({ people })
    }
    unknownRequests.add(`admin-users ${action}`)
    return json({ error: 'not available in the screenshot harness' }, 400)
  }
  // Forbrug's photo sweep: no photos in the fixtures.
  if (path.startsWith('/storage/v1/object/list/')) return mode === 'loading' ? null : json([])
  if (path.startsWith('/rest/v1/rpc/')) {
    if (mode === 'loading') return null
    const name = path.slice('/rest/v1/rpc/'.length)
    if (name in RPCS) return json(RPCS[name])
    unknownRequests.add(`${method} ${path}`)
    return json(null)
  }
  if (path.startsWith('/rest/v1/')) {
    const table = path.slice('/rest/v1/'.length)
    if (mode === 'loading' && !SHELL_TABLES.has(table)) return null
    if (method === 'GET' || method === 'HEAD') {
      if (!(table in TABLES)) unknownRequests.add(`GET ${table} (no fixture: answered [])`)
      const rows = selectRows(table, url.searchParams)
      if ((request.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
        return rows.length === 1
          ? json(rows[0])
          : json({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null }, 406)
      }
      return json(rows)
    }
    // A write while taking screenshots: accept it without changing the fixtures (and say so: a screen shouldn't write on open).
    unknownRequests.add(`${method} ${table} (write accepted, not stored)`)
    const body = request.postDataJSON?.() ?? null
    const wantsRows = (request.headers()['prefer'] ?? '').includes('return=representation')
    return wantsRows ? json(Array.isArray(body) ? body : body ? [body] : [], method === 'POST' ? 201 : 200) : { status: 204, body: '' }
  }
  unknownRequests.add(`${method} ${path}`)
  return json({ message: 'not available in the screenshot harness' }, 404)
}

/** Realtime: a Phoenix socket that accepts every join with the bindings asked for, and answers heartbeats. No events. */
function fakeRealtime(ws) {
  ws.onMessage((raw) => {
    let msg
    try {
      msg = JSON.parse(String(raw))
    } catch {
      return
    }
    // Protocol 2.0.0 sends arrays: [join_ref, ref, topic, event, payload].
    const [joinRef, ref, topic, event, payload] = Array.isArray(msg) ? msg : [msg.join_ref, msg.ref, msg.topic, msg.event, msg.payload]
    let response = {}
    if (event === 'phx_join') {
      const changes = payload?.config?.postgres_changes ?? []
      response = { postgres_changes: changes.map((c, i) => ({ ...c, id: i + 1 })) }
    } else if (event !== 'heartbeat' && event !== 'phx_leave' && event !== 'access_token') return
    const reply = { status: 'ok', response }
    ws.send(
      JSON.stringify(
        Array.isArray(msg)
          ? [joinRef, ref, topic, 'phx_reply', reply]
          : { join_ref: joinRef, ref, topic, event: 'phx_reply', payload: reply },
      ),
    )
  })
}

// ---------------------------------------------------------------- build + serve
function build(srcDir, outDir) {
  console.log(`… building ${srcDir === ROOT ? 'this checkout' : srcDir}`)
  rmSync(outDir, { recursive: true, force: true })
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: srcDir,
    stdio: 'inherit',
    env: BUILD_ENV,
  })
}

async function serve(outDir) {
  const { preview } = await import('vite')
  const server = await preview({
    root: ROOT,
    logLevel: 'error',
    build: { outDir },
    preview: { port: 4173, strictPort: false, open: false },
  })
  return { url: server.resolvedUrls.local[0].replace(/\/$/, ''), close: () => server.close() }
}

// ---------------------------------------------------------------- shooting
async function shoot(browser, appUrl, outDir, { base = false } = {}) {
  rmSync(outDir, { recursive: true, force: true }) // pictures from an earlier run must never be compared
  mkdirSync(outDir, { recursive: true })
  for (const shot of SHOTS) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: SCALE,
      isMobile: true,
      hasTouch: true,
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      colorScheme: shot.theme,
      serviceWorkers: 'block', // the app's service worker would hide requests from the fake Supabase
    })
    await context.clock.setFixedTime(new Date(NOW))
    const storage = {
      [`sb-${PROJECT_REF}-auth-token`]: JSON.stringify(storedSession()),
      'hh-theme': shot.theme,
      'homehubb:place': JSON.stringify(shot.place),
    }
    await context.addInitScript((entries) => {
      // Same "random" picks (cheers, mascot lines) every run.
      let seed = 42
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
      if (!sessionStorage.getItem('shots-seeded')) {
        for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v)
        sessionStorage.setItem('shots-seeded', '1')
      }
    }, storage)
    await context.route('**/*', async (route) => {
      const url = route.request().url()
      if (url.startsWith(SUPABASE_URL)) {
        const res = answer(route.request(), shot.mode)
        if (res) await route.fulfill(res)
        return // null: never answered (loading)
      }
      if (url.startsWith(`${appUrl}/api/`)) return route.fulfill(json({ error: 'not available in the screenshot harness' }, 404))
      if (url.startsWith(appUrl) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue()
      return route.abort() // nothing else leaves the machine
    })
    await context.routeWebSocket(/\/realtime\/v1\/websocket/, fakeRealtime)

    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(appUrl, { waitUntil: shot.mode === 'loading' ? 'load' : 'networkidle' })
    // tap: a button's exact name, or several in turn (a RegExp matches the start of a longer name).
    // The base may not have a screen this checkout adds: it is then left out there (compare lists it as new).
    try {
      for (const name of [shot.tap ?? []].flat())
        await page
          .getByRole('button', { name, exact: true })
          .first()
          .click(base ? { timeout: 5000 } : undefined)
    } catch (e) {
      if (!base) throw e
      console.warn(`  ! ${shot.file}: not on the base`)
      await context.close()
      continue
    }
    if (shot.mode === 'offline') await context.setOffline(true)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(SETTLE_MS[shot.mode])
    await page.screenshot({ path: join(outDir, shot.file), fullPage: true, animations: 'disabled', caret: 'hide' })
    if (errors.length) console.warn(`  ! ${shot.file}: ${errors.join(' | ')}`)
    await context.close()
  }
  console.log(`✓ ${SHOTS.length} screenshots in ${outDir}`)
}

/** Pixel-compares two folders of screenshots in the browser; writes a red-on-grey diff image for each difference. */
async function compare(browser, baseDir, currentDir, diffDir) {
  rmSync(diffDir, { recursive: true, force: true })
  const page = await browser.newPage()
  const changed = []
  for (const { file } of SHOTS) {
    const basePath = join(baseDir, file)
    if (!existsSync(basePath) || !existsSync(join(currentDir, file))) {
      changed.push(`${file}: missing in ${existsSync(basePath) ? 'this checkout' : 'the base'}`)
      continue
    }
    const a = readFileSync(basePath)
    const b = readFileSync(join(currentDir, file))
    if (a.equals(b)) continue
    const result = await page.evaluate(
      async ([srcA, srcB]) => {
        const img = async (src) => {
          const i = new Image()
          i.src = src
          await i.decode()
          return i
        }
        const [ia, ib] = await Promise.all([img(srcA), img(srcB)])
        if (ia.width !== ib.width || ia.height !== ib.height) return { pixels: -1 }
        const canvas = (i) => {
          const c = document.createElement('canvas')
          c.width = i.width
          c.height = i.height
          const ctx = c.getContext('2d')
          ctx.drawImage(i, 0, 0)
          return ctx
        }
        const ca = canvas(ia)
        const da = ca.getImageData(0, 0, ia.width, ia.height)
        const db = canvas(ib).getImageData(0, 0, ib.width, ib.height)
        const out = ca.createImageData(ia.width, ia.height)
        let pixels = 0
        for (let p = 0; p < da.data.length; p += 4) {
          const same = da.data[p] === db.data[p] && da.data[p + 1] === db.data[p + 1] && da.data[p + 2] === db.data[p + 2]
          const grey = (da.data[p] + da.data[p + 1] + da.data[p + 2]) / 3
          if (!same) pixels++
          out.data.set(same ? [grey, grey, grey, 60] : [255, 0, 0, 255], p)
        }
        ca.putImageData(out, 0, 0)
        return { pixels, png: ca.canvas.toDataURL('image/png') }
      },
      [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`],
    )
    if (result.pixels === 0) continue
    if (result.png) {
      mkdirSync(diffDir, { recursive: true })
      writeFileSync(join(diffDir, file), Buffer.from(result.png.split(',')[1], 'base64'))
    }
    changed.push(`${file}: ${result.pixels < 0 ? 'size changed' : `${result.pixels} pixels differ`}`)
  }
  await page.close()
  if (changed.length) {
    console.log(`✗ ${changed.length} screen(s) differ from the base (diff images in ${diffDir}):`)
    for (const c of changed) console.log(`  - ${c}`)
  } else console.log('✓ Every screen is identical to the base.')
  return changed.length === 0
}

// ---------------------------------------------------------------- main
// Exit codes: 0 = done (and identical), 1 = screens differ, 2 = the harness itself failed.
const { chromium } = playwright()
const browser = await chromium.launch()
let identical = true
let worktree = null
const removeWorktree = () => {
  if (!worktree) return
  try {
    execFileSync('git', ['worktree', 'remove', '--force', worktree], { cwd: ROOT, stdio: 'ignore' })
  } catch {
    execFileSync('git', ['worktree', 'prune'], { cwd: ROOT, stdio: 'ignore' })
  }
  worktree = null
}
process.on('SIGINT', () => {
  removeWorktree()
  process.exit(2)
})
try {
  const currentBuild = join(OUT, 'build-current')
  build(ROOT, currentBuild)
  const current = await serve(currentBuild)
  try {
    await shoot(browser, current.url, join(OUT, 'current'))
  } finally {
    await current.close()
  }

  if (COMPARE) {
    // The base is built with this checkout's node_modules: across a dependency bump, both sides use the new versions.
    worktree = join(tmpdir(), `homehubb-shots-${Date.now()}`)
    execFileSync('git', ['worktree', 'add', '--detach', worktree, COMPARE], { cwd: ROOT, stdio: 'ignore' })
    try {
      symlinkSync(join(ROOT, 'node_modules'), join(worktree, 'node_modules'), 'dir')
      const baseBuild = join(OUT, 'build-base')
      build(worktree, baseBuild)
      const base = await serve(baseBuild)
      try {
        await shoot(browser, base.url, join(OUT, 'base'), { base: true })
      } finally {
        await base.close()
      }
    } finally {
      removeWorktree()
    }
    identical = await compare(browser, join(OUT, 'base'), join(OUT, 'current'), join(OUT, 'diff'))
  }
} catch (e) {
  console.error(`✗ The screenshot harness failed: ${e instanceof Error ? e.message : e}`)
  removeWorktree()
  await browser.close()
  process.exit(2)
} finally {
  await browser.close()
}
if (unknownRequests.size) {
  console.log('Requests the fixtures did not cover (extend scripts/shots/fixtures.mjs if a screen needs them):')
  for (const r of [...unknownRequests].sort()) console.log(`  · ${r}`)
}
process.exit(identical ? 0 : 1)
