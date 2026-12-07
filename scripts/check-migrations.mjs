#!/usr/bin/env node
// Guardrail for this project's security rules (see CLAUDE.md):
//  1. every table created in `public` or `private` enables Row Level Security
//  2. no table is granted to `anon` (the only anonymous entry point is ping())
//  3. every SECURITY DEFINER function pins `search_path`
//  4. no secret / service-role keys are committed anywhere in src/ or migrations
//  5. migrations are named NNNN_name.sql with unique numbers, and a new one comes after main's last
//  6. a migration already on main (= applied) is never edited, renamed or removed
//  7. a new migration that drops a table/column/schema, truncates, deletes rows or changes a
//     column's type says so with a `-- destructive-ok: <why; owner approved, date>` line
// 5–7 compare with origin/main, which may be ahead of a local branch. CI compares a pull request's
// merge commit with exactly the main it merges into (MIGRATIONS_BASE=HEAD^1) and sets
// MIGRATIONS_STRICT=1: then every migration on the base must be here, unchanged.
// The database tests (`npm run db:test`) then apply every migration to a fresh database.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = 'supabase/migrations'
const errors = []
const notes = []
// Applied before these rules existed (both 0027s are in production under these names).
const DUPLICATE_NUMBERS_OK = new Set(['0027'])

const files = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort()
const all = files.map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS, f), 'utf8') }))
const stripComments = (sql) => sql.replace(/--.*$/gm, '')
const everything = stripComments(all.map((m) => m.sql).join('\n')).toLowerCase()

for (const { file, sql } of all) {
  const clean = stripComments(sql).toLowerCase()

  // 1. RLS on every new table
  for (const m of clean.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?((?:public|private)\.\w+)/g)) {
    const table = m[1]
    const rls = new RegExp(`alter\\s+table\\s+${table.replace('.', '\\.')}\\s+enable\\s+row\\s+level\\s+security`)
    if (!rls.test(everything)) errors.push(`${file}: table ${table} never enables row level security`)
  }

  // 2. No table grants to anon
  for (const m of clean.matchAll(/grant\s+([^;]*?)\s+on\s+(?!function)(?:table\s+)?([^;]*?)\s+to\s+([^;]*);/g)) {
    if (/\banon\b/.test(m[3])) errors.push(`${file}: grants "${m[1].trim()}" on ${m[2].trim()} to anon`)
  }

  // 3. SECURITY DEFINER functions must set search_path
  for (const m of clean.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(([\s\S]*?)\$\$/g)) {
    const header = m[2]
    if (/security\s+definer/.test(header) && !/set\s+search_path/.test(header)) {
      errors.push(`${file}: security definer function ${m[1]} does not set search_path`)
    }
  }
}

// 5. Names and numbers
const number = (f) => /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f)?.[1]
const seen = new Map()
for (const f of files) {
  const n = number(f)
  if (!n) {
    errors.push(`${f}: name it NNNN_lower_snake_case.sql`)
    continue
  }
  if (seen.has(n) && !DUPLICATE_NUMBERS_OK.has(n)) errors.push(`${f}: number ${n} is already used by ${seen.get(n)}`)
  seen.set(n, f)
}

// 6 + 7 need the migrations on main
const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}
const base = process.env.MIGRATIONS_BASE || 'origin/main'
const strict = process.env.MIGRATIONS_STRICT === '1'
const listing = git('ls-tree', base, `${MIGRATIONS}/`)
let newFiles = []
if (listing === null) {
  // CI must compare (fetch-depth: 2 gives HEAD^1); elsewhere (Cloudflare's build, a fresh clone) it's a note
  if (strict) errors.push(`can't read the migrations on ${base} (checkout fetch-depth?)`)
  else notes.push(`skipped "applied migrations unchanged" and "destructive" (no ${base} here; git fetch origin main)`)
} else {
  const onBase = new Map(
    listing
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [meta, path] = l.split('\t')
        return [path.split('/').pop(), meta.split(' ')[2]]
      }),
  )
  const local = new Set(files)
  const hashes = files.length
    ? git('hash-object', ...files.map((f) => join(MIGRATIONS, f)))
        .trim()
        .split('\n')
    : []
  const localHash = new Map(files.map((f, i) => [f, hashes[i]]))
  const highestHere = Math.max(...files.map((f) => Number(number(f) ?? 0)))
  const highestOnBase = Math.max(0, ...[...onBase.keys()].map((f) => Number(number(f) ?? 0)))
  for (const [f, hash] of onBase) {
    if (!local.has(f)) {
      // a local branch made before f landed on main simply doesn't have it yet (never so in CI)
      if (strict || Number(number(f) ?? 0) <= highestHere)
        errors.push(`${f}: applied migration was removed or renamed (add a new one instead)`)
    } else if (localHash.get(f) !== hash) {
      errors.push(`${f}: applied migration was edited (it is already in the database; add a new one instead)`)
    }
  }
  newFiles = files.filter((f) => !onBase.has(f))
  for (const f of newFiles) {
    if (number(f) && Number(number(f)) <= highestOnBase)
      errors.push(`${f}: number must come after ${String(highestOnBase).padStart(4, '0')} (main's last migration)`)
  }
}

// 7. Destructive statements in new migrations need a stated reason. Function bodies run later (and
// only touch what their callers pass), so they are skipped; `do $$ … $$` blocks run now, so they count.
const COL = '("[^"]+"|\\w+)'
const DESTRUCTIVE = [
  [/\bdrop\s+table\b/, 'drops a table'],
  [/\bdrop\s+column\b/, 'drops a column'],
  // `alter table t drop c` (COLUMN is optional) — but not drop constraint/default/not null/…
  [/\balter\s+table\b[^;]*\bdrop\s+(?!column\b|constraint\b|default\b|not\s+null\b|expression\b|identity\b)\S/, 'drops a column'],
  [/\bdrop\s+schema\b/, 'drops a schema'],
  [/\btruncate\b(?!\s*,|\s+on\b)/, 'truncates a table'],
  [/\bdelete\s+from\b/, 'deletes rows'],
  [new RegExp(`\\balter\\s+table\\b[^;]*\\balter\\s+(column\\s+)?${COL}\\s+(set\\s+data\\s+)?type\\b`), "changes a column's type"],
]
for (const f of newFiles) {
  const { sql } = all.find((m) => m.file === f)
  const topLevel = stripComments(sql)
    .replace(/\bas\s+\$(\w*)\$[\s\S]*?\$\1\$/gi, "as ''") // function and procedure bodies
    .replace(/'(?:[^']|'')*'/g, "''") // string literals (comments, messages)
    .replace(/\balter\s+publication\b[^;]*/gi, '') // Realtime membership, not data
    .toLowerCase()
  const found = DESTRUCTIVE.filter(([re]) => re.test(topLevel)).map(([, what]) => what)
  if (found.length && !/^--\s*destructive-ok:\s*\S/im.test(sql)) {
    errors.push(
      `${f}: ${found.join(', ')}. Real data can be lost (no backups on Free): ask the owner, ` +
        'take a pg_dump, then add a line "-- destructive-ok: <why; owner approved, date>"',
    )
  }
}

// 4. Secret scan (cheap, project-specific; gitleaks runs in CI as well)
const SECRET_PATTERNS = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, 'Supabase secret key'],
  [/service_role["']?\s*[:=]\s*["']ey/i, 'service_role JWT'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS[A-Za-z0-9_-]*/, 'JWT with role=service_role'],
  [/sk-ant-[A-Za-z0-9_-]{10,}/, 'Anthropic API key'],
  [/AIza[0-9A-Za-z_-]{30,}/, 'Google API key'],
]
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx|js|mjs|sql|json|yml|yaml|html|md)$/.test(name)) {
      const text = readFileSync(p, 'utf8')
      for (const [re, what] of SECRET_PATTERNS) if (re.test(text)) errors.push(`${p}: looks like a ${what}`)
    }
  }
}
for (const dir of ['src', 'supabase', '.github', 'scripts']) {
  try {
    walk(dir)
  } catch {
    /* folder may not exist */
  }
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s):\n  - ` + errors.join('\n  - '))
  process.exit(1)
}
console.log(
  `✓ ${files.length} migrations checked (${newFiles.length} new): RLS on every table, no anon table grants, ` +
    'search_path pinned, numbering, applied ones unchanged, destructive steps flagged; no secrets found',
)
for (const n of notes) console.log(`  note: ${n}`)
