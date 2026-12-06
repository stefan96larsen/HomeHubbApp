import { useState } from 'react'
import type { Category } from '../../core/types'
import { Button, EmptyState, Icon, SelectField, Sheet } from '../../ui'
import type { CategoryGroup, ItemTotal } from './periods'
import { formatKr } from './receipt'
import { ReceiptRow } from './ReceiptRow'
import type { SpendingLine, SpendingReceipt } from './types'

const times = (n: number) => (n === 1 ? 'én gang' : `${n} gange`)

/**
 * What a category row on Forbrug is made of: the items bought in the period, biggest first ("Andet" split
 * into its categories). Tap an item to see each purchase, or to move it to another category.
 */
export function CategorySheet({
  title,
  period,
  groups,
  categories,
  onOpen,
  onMove,
  onClose,
}: {
  title: string
  /** "i november", "denne uge" … */
  period: string
  groups: CategoryGroup[]
  categories: Category[]
  onOpen: (r: SpendingReceipt) => void
  /** Saves the lines in another category (null = none); returns an error message or null. */
  onMove: (lines: SpendingLine[], categoryId: string | null) => Promise<string | null>
  onClose: () => void
}) {
  // As tapped: saving a move takes the item out of this category at once, but its sheet must stay to show an error.
  const [picked, setPicked] = useState<{ group: string; item: ItemTotal } | null>(null)
  if (picked) {
    const item = groups.find((g) => g.id === picked.group)?.items.find((i) => i.key === picked.item.key) ?? picked.item
    return (
      <ItemSheet
        key={`${picked.group}|${item.key}`}
        item={item}
        categoryId={picked.group}
        period={period}
        categories={categories}
        onOpen={onOpen}
        onMove={onMove}
        onBack={() => setPicked(null)}
      />
    )
  }

  const total = groups.reduce((s, g) => s + g.ore, 0)
  return (
    <Sheet title={title} tall onClose={onClose}>
      {groups.length === 0 ? (
        <EmptyState icon="receipt" title="Intet købt her" />
      ) : (
        <div className="spending-sheet">
          <p className="muted small">
            {formatKr(total, true)} {period}. Tryk på en vare for at se købene eller flytte den til en anden kategori.
          </p>
          {groups.map((g) => (
            <section key={g.id} className="spending-section">
              {groups.length > 1 && (
                <h3 className="spending-group">
                  <span>{g.name}</span>
                  <span className="spending-amount">{formatKr(g.ore, true)}</span>
                </h3>
              )}
              <ul className="spending-list">
                {g.items.map((i) => (
                  <li key={i.key}>
                    <button type="button" className="spending-row" onClick={() => setPicked({ group: g.id, item: i })}>
                      <span className="spending-row__text">
                        <span>{i.name}</span>
                        {i.buys.length > 1 && <span className="spending-row__meta">{times(i.buys.length)}</span>}
                      </span>
                      <span className="spending-amount">{formatKr(i.ore)}</span>
                      <span className="spending-chevron">
                        <Icon name="chevron-right" size={16} strokeWidth={2} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Sheet>
  )
}

/** One item in the period: each purchase (tap to open the receipt), and which category it counts in. */
function ItemSheet({
  item,
  categoryId,
  period,
  categories,
  onOpen,
  onMove,
  onBack,
}: {
  item: ItemTotal
  categoryId: string
  period: string
  categories: Category[]
  onOpen: (r: SpendingReceipt) => void
  onMove: (lines: SpendingLine[], categoryId: string | null) => Promise<string | null>
  onBack: () => void
}) {
  const [chosen, setChosen] = useState(categoryId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setSaving(true)
    setError(null)
    const err = await onMove(
      item.buys.map((b) => b.line),
      chosen || null,
    )
    setSaving(false)
    if (err) setError(err)
    else onBack() // the item now counts elsewhere: back to the category
  }
  return (
    <Sheet
      title={item.name}
      tall
      closeLabel="Tilbage"
      onClose={onBack}
      locked={saving}
      footer={
        <>
          <span className="spacer" />
          <Button variant="primary" disabled={chosen === categoryId || saving} onClick={() => void save()}>
            {saving ? 'Gemmer…' : 'Gem'}
          </Button>
        </>
      }
    >
      <div className="spending-sheet">
        <p className="muted small">
          Købt {times(item.buys.length)} {period} for {formatKr(item.ore)} i alt.
        </p>
        <SelectField label="Kategori" value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">Uden kategori</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        {chosen !== categoryId && (
          <p className="muted tiny">
            Flytter {item.buys.length === 1 ? 'købet' : `alle ${item.buys.length} køb`} {period}. Nye kategorier laver du under
            Indstillinger → Indkøb → Kategorier.
          </p>
        )}
        {error && <p className="error small">{error}</p>}
        <section className="spending-section">
          <h3>Køb</h3>
          <ul className="spending-list">
            {item.buys.map((b) => (
              <ReceiptRow key={b.line.id} receipt={b.receipt} amount={b.line.amount_ore} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      </div>
    </Sheet>
  )
}

/** "Ikke fordelt": receipts whose total is more than their lines, with the part not read as lines. */
export function UnassignedSheet({
  receipts,
  period,
  onOpen,
  onClose,
}: {
  receipts: { receipt: SpendingReceipt; ore: number }[]
  period: string
  onOpen: (r: SpendingReceipt) => void
  onClose: () => void
}) {
  return (
    <Sheet title="Ikke fordelt" tall onClose={onClose}>
      <div className="spending-sheet">
        <p className="muted small">Den del af kvitteringerne {period}, der ikke er læst som varer. Åbn en kvittering for at se den.</p>
        {receipts.length === 0 ? (
          <EmptyState icon="receipt" title="Alt er fordelt" />
        ) : (
          <ul className="spending-list">
            {receipts.map((x) => (
              <ReceiptRow key={x.receipt.id} receipt={x.receipt} amount={x.ore} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
