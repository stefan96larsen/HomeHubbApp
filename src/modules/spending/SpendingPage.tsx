import type { ModuleProps } from '../../core/module'
import { Card, EmptyState } from '../../ui'
import { useSpending } from './useSpending'

export function SpendingPage({ householdId }: ModuleProps) {
  const { loaded, error } = useSpending(householdId)

  return (
    <main className="spending-page">
      {error && <p className="error small">{error}</p>}
      {!loaded && <EmptyState title="Henter…" />}
      {loaded && (
        <Card title="Forbrug" hint="Bygget med HomeHubbs UI-kit. Se docs/UI-GUIDE.md.">
          <EmptyState title="Intet her endnu" />
        </Card>
      )}
    </main>
  )
}
