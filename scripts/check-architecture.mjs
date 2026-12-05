#!/usr/bin/env node
// Architecture & UI-consistency guardrail (see docs/ARCHITECTURE.md and docs/UI-GUIDE.md).
// Runs in CI on every pull request. Each rule prints *why* it exists, so a failing
// build explains how to fix it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, sep } from 'node:path'

const SRC = 'src'
const problems = []
const fail = (file, rule, msg) => problems.push({ file, rule, msg })

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
const files = walk(SRC).map((p) => p.split(sep).join('/'))
const code = files.filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts'))
const css = files.filter((f) => f.endsWith('.css'))
const isTest = (f) => /\.test\.tsx?$/.test(f)
const read = (f) => readFileSync(f, 'utf8')
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** Which layer a src path belongs to: core | ui | app | test | main | module:<id> */
function layerOf(path) {
  const parts = path.split('/')
  if (parts[1] === 'modules') return `module:${parts[2]}`
  if (['core', 'ui', 'app', 'test'].includes(parts[1])) return parts[1]
  return 'main'
}

function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null // npm package or virtual module
  return normalize(join(dirname(from), spec))
    .split(sep)
    .join('/')
}

// ---------------------------------------------------------------- 1. layer boundaries
const ALLOWED = {
  core: ['core'],
  ui: ['ui', 'core'],
  app: ['app', 'core', 'ui', 'module-index'],
  main: ['app', 'core', 'ui', 'main'],
  test: ['test', 'core'],
}
for (const f of code) {
  const from = layerOf(f)
  const text = read(f)
  for (const m of text.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g)) {
    const spec = m[1] ?? m[2]
    const target = resolveImport(f, spec)
    if (!target) continue
    const to = layerOf(target)
    // src/test is test support (a fake Supabase client …): any *.test.ts may use it, the app never.
    if (to === 'test') {
      if (!isTest(f) && from !== 'test')
        fail(f, 'test-only', `imports "${spec}". src/test is for unit tests only; the app must not depend on it.`)
      continue
    }
    const isModuleIndex = /^src\/modules\/[^/]+(\/index)?$/.test(target)

    if (to === 'ui' && from !== 'ui' && !/^src\/ui(\/index)?$/.test(target) && !target.endsWith('.css')) {
      fail(f, 'ui-entry', `imports "${spec}". Import UI components from the kit's index ('…/ui'), not its files.`)
    }
    if (from.startsWith('module:')) {
      if (to.startsWith('module:') && to !== from)
        fail(
          f,
          'module-isolation',
          `imports "${spec}" from another module. Modules must not depend on each other; move shared code to src/core.`,
        )
      if (to === 'app') fail(f, 'module-isolation', `imports "${spec}" from src/app. Modules receive what they need through props/core.`)
      continue
    }
    const allowed = ALLOWED[from] ?? []
    if (to.startsWith('module:')) {
      if (!(allowed.includes('module-index') && isModuleIndex))
        fail(f, 'module-entry', `imports "${spec}". Use a module only through its public index (src/modules/<id>).`)
    } else if (!allowed.includes(to)) {
      fail(f, 'layering', `${from} must not import from ${to} ("${spec}").`)
    }
  }
}

// ---------------------------------------------------------------- 2. components don't talk to the database
for (const f of code.filter((f) => f.endsWith('.tsx') && !f.startsWith('src/core/'))) {
  if (/from\s+['"][./]*(?:\.\.\/)*core\/supabase['"]/.test(read(f)))
    fail(f, 'data-in-hooks', 'React components must not call Supabase. Put data access in a use*.ts hook next to the component.')
}

// ---------------------------------------------------------------- 3. visual consistency in TSX
const COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\(/
for (const f of code.filter((f) => !isTest(f))) {
  const text = stripComments(read(f))
  if (!f.startsWith('src/ui/') && /\bstyle=\{\{/.test(text))
    fail(f, 'no-inline-style', 'Inline styles are reserved for the UI kit. Use a class in the module stylesheet with tokens.')
  if (f !== 'src/ui/palette.ts' && COLOR.test(text.replace(/['"`]#[\w-]+['"`]/g, (s) => (/^.#[0-9a-fA-F]+.$/.test(s) ? s : ''))))
    fail(f, 'tokens-only', 'Colour literal found. Use a design token (var(--…)) or MEMBER_COLORS from the UI kit.')
  if (!f.startsWith('src/ui/')) {
    for (const m of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g)) {
      const cls = m[1] ?? m[2] ?? m[3] ?? ''
      if (/(^|\s)ui-/.test(cls))
        fail(f, 'use-the-kit', `uses kit class "${cls.trim()}" directly. Use the component from src/ui instead (Button, Sheet, Card, …).`)
    }
  }
}

// ---------------------------------------------------------------- 4. CSS: tokens only, prefixed classes
const UTILITIES = new Set(['muted', 'small', 'tiny', 'error', 'spacer', 'row', 'stack'])
for (const f of css) {
  const text = stripComments(read(f))
  const NAMED = /:\s*(?:[^;{}]*\s)?(red|blue|green|white|black|gr[ae]y|orange|yellow|purple|pink|brown)\b/i
  if (f !== 'src/ui/tokens.css' && (COLOR.test(text) || NAMED.test(text)))
    fail(f, 'tokens-only', 'Colour literal in CSS. Colours are defined only in src/ui/tokens.css; use var(--…).')

  let prefix = null
  if (f.startsWith('src/modules/')) prefix = `${f.split('/')[2]}-`
  else if (f.startsWith('src/app/')) prefix = 'app-'
  if (!prefix) continue

  for (const m of text.matchAll(/([^{}]+)\{/g)) {
    const selector = m[1].trim()
    if (!selector || selector.startsWith('@') || /^(from|to|\d+%)/.test(selector)) continue
    for (const part of selector.split(',')) {
      const classes = [...part.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((c) => c[1])
      if (classes.length === 0)
        fail(f, 'scoped-css', `selector "${part.trim()}" styles bare elements globally. Scope it under a .${prefix}… class.`)
      for (const c of classes) {
        if (!c.startsWith(prefix) && !c.startsWith('is-') && !UTILITIES.has(c))
          fail(f, 'scoped-css', `class ".${c}" must start with "${prefix}" (or be an is-* state class) so modules never clash.`)
      }
    }
  }
}

// ---------------------------------------------------------------- 5. modules use the core data parts
// One tested way to do each (docs/ARCHITECTURE.md → Data patterns), so a module can't quietly get it wrong.
const CORE_PARTS = [
  [
    /\blocalStorage\b/,
    'no-local-storage',
    'uses localStorage. Keep a copy with useCachedState / load / save from core/storage (guarded: iOS can refuse storage).',
  ],
  [
    /visibilitychange/,
    'use-on-resume',
    'listens for visibilitychange. Use useOnResume or useRefetchOn from core/refresh (and useToday from core/today).',
  ],
  [
    /\.channel\(/,
    'household-channel',
    'opens a realtime channel. Use householdChannel from core/realtime (filters by family, handles deletes and reconnects).',
  ],
]
for (const f of code.filter((f) => f.startsWith('src/modules/') && !isTest(f))) {
  const text = stripComments(read(f))
  for (const [pattern, rule, msg] of CORE_PARTS) if (pattern.test(text)) fail(f, rule, msg)
}

// ---------------------------------------------------------------- 6. module contract
const registry = existsSync('src/app/modules.ts') ? read('src/app/modules.ts') : ''
for (const id of readdirSync('src/modules').filter((d) => statSync(join('src/modules', d)).isDirectory())) {
  const dir = `src/modules/${id}`
  const index = `${dir}/index.ts`
  if (!existsSync(index)) {
    fail(dir, 'module-contract', 'every module needs an index.ts exporting a HubModule (run `npm run new:module`).')
    continue
  }
  const idx = read(index)
  if (!new RegExp(`id:\\s*['"]${id}['"]`).test(idx)) fail(index, 'module-contract', `the HubModule id must be "${id}" (the folder name).`)
  if (!/:\s*HubModule\b/.test(idx)) fail(index, 'module-contract', 'export a value typed as HubModule.')
  if (!registry.includes(`'../modules/${id}'`)) fail(index, 'module-contract', `module "${id}" is not registered in src/app/modules.ts.`)
  // Tests are required where they earn their keep (CLAUDE.md → test policy), not per module.
}

// ---------------------------------------------------------------- report
if (problems.length) {
  console.error(`✗ ${problems.length} architecture/UI rule violation(s):`)
  for (const p of problems) console.error(`  - [${p.rule}] ${relative('.', p.file)}: ${p.msg}`)
  console.error('\nSee docs/ARCHITECTURE.md and docs/UI-GUIDE.md.')
  process.exit(1)
}
console.log(`✓ architecture OK: ${code.length} source files, ${css.length} stylesheets, modules follow the contract`)
