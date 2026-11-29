#!/usr/bin/env node
// Scaffold a new HomeHubb module that already follows every architecture/UI rule.
//   npm run new:module -- meals "Meal plan" 🍽️
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [id, title, icon = '✨'] = process.argv.slice(2)
if (!id || !title || !/^[a-z][a-z0-9]*$/.test(id)) {
  console.error('Usage: npm run new:module -- <id> "<Title>" [emoji]\n  <id>: lowercase letters/digits, e.g. meals, chores')
  process.exit(1)
}
const dir = `src/modules/${id}`
if (existsSync(dir)) {
  console.error(`✗ ${dir} already exists`)
  process.exit(1)
}
const Name = id[0].toUpperCase() + id.slice(1)

const files = {
  [`${dir}/index.ts`]: `import type { HubModule } from '../../core/module'
import { ${Name}Page } from './${Name}Page'
import './${id}.css'

/** Public entry point of the ${id} module (the only file other code may import). */
export const ${id}Module: HubModule = {
  id: '${id}',
  title: '${title}',
  icon: '${icon}',
  Page: ${Name}Page,
}
`,
  [`${dir}/${Name}Page.tsx`]: `import type { ModuleProps } from '../../core/module'
import { Card, EmptyState } from '../../ui'
import { use${Name} } from './use${Name}'

export function ${Name}Page({ householdId }: ModuleProps) {
  const { loaded, error } = use${Name}(householdId)

  return (
    <main className="${id}-page">
      {error && <p className="error small">{error}</p>}
      {!loaded && <EmptyState emoji="⏳" title="Loading…" />}
      {loaded && (
        <Card title="${title}" hint="Built from the HomeHubb UI kit. See docs/UI-GUIDE.md.">
          <EmptyState emoji="${icon}" title="Nothing here yet." />
        </Card>
      )}
    </main>
  )
}
`,
  [`${dir}/use${Name}.ts`]: `import { useCallback, useEffect, useState } from 'react'

/**
 * All of the ${id} module's data access lives in hooks like this one
 * (components never import core/supabase). Pattern: load in an effect,
 * keep an offline copy with core/storage if the data is needed in the store.
 */
export function use${Name}(householdId: string) {
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    // const { data, error } = await supabase.from('${id}_items').select('…').eq('household_id', householdId)
    await Promise.resolve(householdId)
    setError(null)
    setLoaded(true)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  return { loaded, error, reload: load }
}
`,
  [`${dir}/${id}.ts`]: `/** Pure logic for the ${id} module goes here (no React, no Supabase) so it is easy to unit-test. */
export function describe${Name}(count: number): string {
  return count === 0 ? 'Nothing yet' : \`\${count} item\${count === 1 ? '' : 's'}\`
}
`,
  [`${dir}/${id}.test.ts`]: `import { describe, expect, it } from 'vitest'
import { describe${Name} } from './${id}'

describe('describe${Name}', () => {
  it('handles zero, one and many', () => {
    expect(describe${Name}(0)).toBe('Nothing yet')
    expect(describe${Name}(1)).toBe('1 item')
    expect(describe${Name}(3)).toBe('3 items')
  })
})
`,
  [`${dir}/${id}.css`]: `/* ${title} module. Every class starts with \`.${id}-\`; colours only via tokens (var(--…)). */
.${id}-page {
  padding: 0 var(--page-x) calc(2rem + var(--safe-bottom));
  display: grid;
  gap: 1rem;
}
`,
}

mkdirSync(dir, { recursive: true })
for (const [path, content] of Object.entries(files)) writeFileSync(path, content)

const registryPath = 'src/app/modules.ts'
let registry = readFileSync(registryPath, 'utf8')
registry = registry.replace(
  /^(import \{ \w+Module \} from '\.\.\/modules\/\w+'\n)(?!import \{ \w+Module)/m,
  `$1import { ${id}Module } from '../modules/${id}'\n`,
)
registry = registry.replace(
  '  // new modules are inserted above this line',
  `  ${id}Module,\n  // new modules are inserted above this line`,
)
writeFileSync(registryPath, registry)

console.log(`✓ Created ${dir} and registered it in ${registryPath}.

Next steps:
  1. Database: add supabase/migrations/NNNN_${id}.sql using the table template in docs/ARCHITECTURE.md
     (RLS + explicit grants + private.is_member policies — CI checks this).
  2. Build the screen in ${Name}Page.tsx with components from src/ui (docs/UI-GUIDE.md).
  3. Run: npm run check`)
