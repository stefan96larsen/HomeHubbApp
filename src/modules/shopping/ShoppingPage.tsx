import { useEffect, useMemo, useState } from 'react'
import { useHome } from '../../core/home'
import { load, save } from '../../core/storage'
import type { ModuleProps } from '../../core/module'
import type { ShoppingItem } from '../../core/types'
import { Button, Chips, EmptyState } from '../../ui'
import { orderCategories } from './order'
import { AddBar } from './AddBar'
import { DealsSheet } from './DealsSheet'
import { EditSheet } from './EditSheet'
import { bestOffer, matchOffers } from './match'
import { useOffers } from './offers'
import { ItemRow } from './ItemRow'
import { guessCategory } from './categorize'
import { useShopping, type SyncState } from './useShopping'

const SYNC_LABEL: Record<SyncState, string> = {
  synced: '',
  syncing: 'Saving…',
  offline: 'Offline: changes are saved when you are back online',
}

interface Section {
  key: string
  title: string
  emoji: string
  items: ShoppingItem[]
}

export function ShoppingPage({ householdId }: ModuleProps) {
  const { session, members } = useHome()
  const shop = useShopping(householdId, session?.user.id ?? null)
  const [editing, setEditing] = useState<ShoppingItem | null>(null)
  const [showBought, setShowBought] = useState(true)
  const [storeId, setStoreId] = useState<string | null>(() => load(`store:${householdId}`, null))
  useEffect(() => save(`store:${householdId}`, storeId), [householdId, storeId])
  const store = shop.stores.find((s) => s.id === storeId) ?? shop.stores[0] ?? null
  const { offers } = useOffers(true)
  const [deals, setDeals] = useState<{ forItem?: string } | null>(null)

  // Is anything on the list on offer this week? (shown as a 🏷 tag on the row)
  const dealsByItem = useMemo(() => {
    const map = new Map<string, { best: NonNullable<ReturnType<typeof bestOffer>>; count: number }>()
    if (offers.length === 0) return map
    for (const item of shop.items) {
      if (item.checked) continue
      const m = matchOffers(item.name, offers)
      const best = bestOffer(m, store?.tjek_dealer_id)
      if (best) map.set(item.id, { best, count: new Set(m.map((o) => o.dealer_id)).size })
    }
    return map
  }, [shop.items, offers, store?.tjek_dealer_id])

  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])

  const { sections, bought, toBuyCount } = useMemo(() => {
    const open = shop.items.filter((i) => !i.checked)
    const done = shop.items.filter((i) => i.checked).sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? ''))
    const byCat = new Map<string, ShoppingItem[]>()
    for (const item of open) {
      const k = item.category_id ?? 'none'
      byCat.set(k, [...(byCat.get(k) ?? []), item])
    }
    const ordered: Section[] = orderCategories(shop.categories, store)
      .filter((c) => byCat.has(c.id))
      .map((c) => ({ key: c.id, title: c.name, emoji: c.emoji, items: byCat.get(c.id)! }))
    const known = new Set(shop.categories.map((c) => c.id))
    const rest = open.filter((i) => !i.category_id || !known.has(i.category_id))
    if (rest.length) ordered.push({ key: 'none', title: 'Uncategorised', emoji: '🛒', items: rest })
    for (const s of ordered) s.items.sort((a, b) => a.created_at.localeCompare(b.created_at))
    return { sections: ordered, bought: done, toBuyCount: open.length }
  }, [shop.items, shop.categories, store])

  return (
    <>
      {shop.stores.length > 1 && (
        <Chips
          label="Store"
          value={store?.id ?? null}
          onChange={setStoreId}
          options={shop.stores.map((s) => ({ value: s.id, label: s.name }))}
        />
      )}

      <div className="shopping-status">
        <span>{toBuyCount === 0 ? 'Nothing to buy' : `${toBuyCount} to buy`}</span>
        {offers.length > 0 && (
          <button type="button" className="shopping-deals-btn" onClick={() => setDeals({})}>
            🏷 Deals
          </button>
        )}
        {shop.syncState !== 'synced' && <span className={`shopping-sync is-${shop.syncState}`}>{SYNC_LABEL[shop.syncState]}</span>}
      </div>

      <main className="shopping-list">
        {!shop.loaded && <EmptyState emoji="⏳" title="Loading…" />}
        {shop.loaded && toBuyCount === 0 && bought.length === 0 && (
          <EmptyState emoji="🧺" title="The list is empty.">
            Add something below. Everyone in the family sees it instantly.
          </EmptyState>
        )}

        {sections.map((s) => (
          <section key={s.key} className="shopping-group">
            <h3>
              {s.emoji} {s.title}
            </h3>
            <ul>
              {s.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  adder={item.added_by ? memberById.get(item.added_by) : undefined}
                  deal={dealsByItem.get(item.id)}
                  onToggle={() => shop.toggleItem(item)}
                  onEdit={() => setEditing(item)}
                  onDeal={() => setDeals({ forItem: item.name })}
                />
              ))}
            </ul>
          </section>
        ))}

        {bought.length > 0 && (
          <section className="shopping-group">
            <div className="shopping-bought-head">
              <Button variant="ghost" size="sm" onClick={() => setShowBought((v) => !v)}>
                {showBought ? '▾' : '▸'} Bought ({bought.length})
              </Button>
              <Button size="sm" onClick={shop.clearBought}>
                Clear bought
              </Button>
            </div>
            {showBought && (
              <ul>
                {bought.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    adder={item.added_by ? memberById.get(item.added_by) : undefined}
                    onToggle={() => shop.toggleItem(item)}
                    onEdit={() => setEditing(item)}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      <AddBar
        categories={shop.categories}
        history={shop.history}
        items={shop.items}
        onAdd={shop.addItem}
        onForget={(k) => void shop.forgetSuggestion(k)}
      />

      {deals && (
        <DealsSheet
          offers={offers}
          history={shop.history}
          items={shop.items}
          preferDealer={store?.tjek_dealer_id ?? null}
          forItem={deals.forItem}
          onAdd={(name, note) => shop.addItem({ name, note, category_id: guessCategory(name, shop.categories, shop.history) })}
          onClose={() => setDeals(null)}
        />
      )}

      {editing && (
        <EditSheet
          item={editing}
          categories={shop.categories}
          members={members}
          onClose={() => setEditing(null)}
          onDelete={() => {
            shop.deleteItems([editing.id])
            setEditing(null)
          }}
          onSave={(patch) => {
            shop.updateItem(editing.id, patch)
            setEditing(null)
          }}
        />
      )}
    </>
  )
}
