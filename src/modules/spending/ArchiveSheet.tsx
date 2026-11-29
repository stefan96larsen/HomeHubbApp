import { EmptyState, Sheet } from '../../ui'
import { ReceiptRow } from './ReceiptRow'
import type { SpendingReceipt } from './types'

/** "Alle kvitteringer": every receipt, newest first, grouped by month. */
export function ArchiveSheet({
  receipts,
  onOpen,
  onClose,
}: {
  receipts: SpendingReceipt[]
  onOpen: (r: SpendingReceipt) => void
  onClose: () => void
}) {
  const months = new Map<string, SpendingReceipt[]>()
  for (const r of receipts) {
    const key = r.bought_on.slice(0, 7)
    months.set(key, [...(months.get(key) ?? []), r])
  }
  return (
    <Sheet title="Alle kvitteringer" tall onClose={onClose}>
      {receipts.length === 0 && <EmptyState icon="receipt" title="Ingen kvitteringer endnu" />}
      {[...months.entries()].map(([month, list]) => (
        <section key={month} className="spending-section">
          <h3>{new Date(`${month}-01T12:00:00`).toLocaleDateString('da-DK', { month: 'long', year: 'numeric' })}</h3>
          <ul className="spending-list">
            {list.map((r) => (
              <ReceiptRow key={r.id} receipt={r} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  )
}
