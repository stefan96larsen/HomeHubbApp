#!/usr/bin/env node
// Guardrail for this project's security rules (see CLAUDE.md):
//  1. every table created in `public` or `private` enables Row Level Security
//  2. no table is granted to `anon` (the only anonymous entry point is ping())
//  3. every SECURITY DEFINER function pins `search_path`
//  4. no secret / service-role keys are committed anywhere in src/ or migrations
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = 'supabase/migrations'
const errors = []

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
console.log(`✓ ${files.length} migrations checked: RLS on every table, no anon table grants, search_path pinned; no secrets found`)
