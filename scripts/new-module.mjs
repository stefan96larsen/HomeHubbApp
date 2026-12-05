#!/usr/bin/env node
// Scaffold a new Homie module that already follows every architecture/UI rule.
//   npm run new:module -- meals "Madplan"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [id, title] = process.argv.slice(2)
if (!id || !title || !/^[a-z][a-z0-9]*$/.test(id)) {
  console.error('Usage: npm run new:module -- <id> "<Title>"\n  <id>: lowercase letters/digits, e.g. meals, chores')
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
  Page: ${Name}Page,
}
`,
  [`${dir}/${Name}Page.tsx`]: `import type { ModuleProps } from '../../core/module'
import { Card, EmptyState, Notice, Toaster } from '../../ui'
import { describe${Name} } from './${id}'
import { use${Name} } from './use${Name}'

export function ${Name}Page({ householdId }: ModuleProps) {
  const { items, loaded, failed } = use${Name}(householdId)

  return (
    <main className="${id}-page">
      {!loaded &&
        (failed ? (
          <Notice mood="sover" title="Kunne ikke hente ${title.toLowerCase()}" alert>
            Tjek forbindelsen, og træk ned for at prøve igen.
          </Notice>
        ) : (
          <Toaster mode="loading" caption="Henter…" />
        ))}
      {loaded && (
        <Card title="${title}" hint="Bygget med Homies UI-kit. Se docs/UI-GUIDE.md.">
          <EmptyState title={describe${Name}(items.length)} />
        </Card>
      )}
    </main>
  )
}
`,
  [`${dir}/use${Name}.ts`]: `import { useCallback, useState } from 'react'
import { useRefetchOn } from '../../core/refresh'
import { isKept, useCachedState } from '../../core/storage'

export interface ${Name}Item {
  id: string
  name: string
}

/**
 * All of the ${id} module's data access lives in hooks like this one (components never import core/supabase). It uses
 * the core data parts (docs/ARCHITECTURE.md → Data patterns): a copy kept on the phone, saved only once a read has
 * worked (useCachedState), read again on mount, on resume and on pull to refresh (useRefetchOn). Add live changes from
 * other phones with householdChannel (core/realtime) and offline writes with useOfflineQueue (core/offlineQueue);
 * Opgaver's useTodo.ts is the small example of both.
 */
export function use${Name}(householdId: string) {
  // Its own name space: a plain word (\`plan:\`, \`queue:\`, …) may already be another page's kept copy.
  const key = \`${id}-items:\${householdId}\`
  const [loaded, setLoaded] = useState(() => isKept(key))
  const [items, setItems] = useCachedState<${Name}Item[]>(key, [], { keep: loaded })
  /** The last read failed (no signal): with nothing kept, the page says so instead of loading forever. */
  const [failed, setFailed] = useState(false)

  const fetchAll = useCallback(async () => {
    // const { data, error } = await supabase.from('${id}_items').select('id, name').eq('household_id', householdId)
    const { data, error } = await Promise.resolve({ data: [] as ${Name}Item[], error: null as { message: string } | null })
    setFailed(!!error)
    if (error) {
      console.warn('Could not load ${id}', error) // what is shown (and kept) stays as it was
      return
    }
    setItems(data)
    setLoaded(true)
  }, [setItems])

  useRefetchOn(fetchAll, { mount: true, resume: true, refresh: true })

  return { items, loaded, failed, reload: fetchAll }
}
`,
  [`${dir}/${id}.ts`]: `/** Pure logic for the ${id} module goes here (no React, no Supabase); add a ${id}.test.ts once it has rules worth guarding. */
export function describe${Name}(count: number): string {
  return count === 0 ? 'Intet endnu' : \`\${count} \${count === 1 ? 'element' : 'elementer'}\`
}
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
  '      // new modules are inserted above this line',
  `      ${id}Module,\n      // new modules are inserted above this line`,
)
writeFileSync(registryPath, registry)

console.log(`✓ Created ${dir} and registered it in ${registryPath}.

Next steps:
  1. Database: add supabase/migrations/NNNN_${id}.sql using the table template in docs/ARCHITECTURE.md
     (RLS + explicit grants + private.is_member policies — CI checks this).
  2. Build the screen in ${Name}Page.tsx with components from src/ui (docs/UI-GUIDE.md).
  3. Run: npm run check`)
