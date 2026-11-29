import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHome } from '../../core/home'
import { load, save } from '../../core/storage'
import type { ModuleProps } from '../../core/module'
import type { ShoppingItem } from '../../core/types'
import { Button, Dropdown, EmptyState, Icon, Toast } from '../../ui'
import { nameKey } from './amount'
import { AddBar } from './AddBar'
import { AmountSheet } from './AmountSheet'
import { guessCategory } from './categorize'
import { EditSheet } from './EditSheet'
import { FavoritesSheet } from './FavoritesSheet'
import { ItemRow } from './ItemRow'
import { orderCategories } from './order'
import { useShopping } from './useShopping'
import { useUndoDelete } from './useUndoDelete'

interface Section {
  key: string
  title: string
  items: ShoppingItem[]
}

/** Who the amount picker is for: a new item, or one already on the list. */
type AmountTarget = { name: string; item: ShoppingItem | null }

/** A ticked item stays in place this long (showing its check) before moving to "Købt". */
const SETTLE_MS = 650
/** Only show "Gemmer…" if saving takes longer than this, so it doesn't flash on every tap. */
const SYNC_LABEL_DELAY_MS = 1200

/** true once `on` has been true for `ms` (resets as soon as it turns false). */
function useDelayedFlag(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!on) return
    const t = window.setTimeout(() => setShown(true), ms)
    return () => {
      window.clearTimeout(t)
      setShown(false)
    }
  }, [on, ms])
  return on && shown
}

export function ShoppingPage({ householdId }: ModuleProps) {
  const { session, members } = useHome()
  const shop = useShopping(householdId, session?.user.id ?? null)
  const [editing, setEditing] = useState<ShoppingItem | null>(null)
  const [amountFor, setAmountFor] = useState<AmountTarget | null>(null)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const [showBought, setShowBought] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [storeId, setStoreId] = useState<string | null>(() => load(`store:${householdId}`, null))
  useEffect(() => save(`store:${householdId}`, storeId), [householdId, storeId])
  const store = shop.stores.find((s) => s.id === storeId) ?? shop.stores[0] ?? null
  const undo = useUndoDelete(shop.deleteItems)
  const showSaving = useDelayedFlag(shop.syncState === 'syncing', SYNC_LABEL_DELAY_MS)

  // Items just ticked off: shown checked but kept in their section for a moment.
  const [settling, setSettling] = useState<ReadonlySet<string>>(() => new Set())
  const settleTimers = useRef(new Map<string, number>())
  useEffect(() => {
    const timers = settleTimers.current
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 3500)
    return () => window.clearTimeout(t)
  }, [notice])
  const report = (p: Promise<string | null>) => void p.then((err) => err && setNotice(err))

  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  const visible = useMemo(() => shop.items.filter((i) => !undo.hidden.has(i.id)), [shop.items, undo.hidden])
  const favoriteKeys = useMemo(() => new Set(shop.favorites.map((f) => f.name_key)), [shop.favorites])

  const { sections, bought, toBuyCount } = useMemo(() => {
    const open = visible.filter((i) => !i.checked || settling.has(i.id))
    const done = visible
      .filter((i) => i.checked && !settling.has(i.id))
      .sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? ''))
    const byCat = new Map<string, ShoppingItem[]>()
    for (const item of open) {
      const k = item.category_id ?? 'none'
      byCat.set(k, [...(byCat.get(k) ?? []), item])
    }
    const ordered: Section[] = orderCategories(shop.categories, store)
      .filter((c) => byCat.has(c.id))
      .map((c) => ({ key: c.id, title: c.name, items: byCat.get(c.id)! }))
    const known = new Set(shop.categories.map((c) => c.id))
    const rest = open.filter((i) => !i.category_id || !known.has(i.category_id))
    if (rest.length) ordered.push({ key: 'none', title: 'Uden kategori', items: rest })
    for (const s of ordered) s.items.sort((a, b) => a.created_at.localeCompare(b.created_at))
    return { sections: ordered, bought: done, toBuyCount: open.filter((i) => !i.checked).length }
  }, [visible, shop.categories, store, settling])

  const add = (name: string, quantity: string) => {
    shop.addItem({ name, quantity, category_id: guessCategory(name, shop.categories, shop.history) })
  }

  /** Add an item: typed amount > remembered default > ask. Returns false when asking. */
  const requestAdd = (name: string, quantity: string | null): boolean => {
    // Re-adding something that was just deleted (and can still be undone):
    // finish that delete first, so the new item isn't swept away with it.
    if (shop.items.some((i) => undo.hidden.has(i.id) && nameKey(i.name) === nameKey(name))) undo.commitNow()
    if (quantity) {
      add(name, quantity)
      return true
    }
    const onList = visible.find((i) => !i.checked && nameKey(i.name) === nameKey(name)) ?? null
    const saved = shop.defaultFor(name)
    if (saved && !onList) {
      add(name, saved)
      return true
    }
    setAmountFor({ name: onList?.name ?? name, item: onList })
    return false
  }

  // Stable handlers, so memoised rows don't re-render when something else changes.
  const removeLater = undo.remove
  const deleteItem = useCallback((item: ShoppingItem) => removeLater([item.id], `${item.name} er slettet`), [removeLater])
  const toggle = shop.toggleItem
  const onToggle = useCallback(
    (item: ShoppingItem) => {
      const timers = settleTimers.current
      window.clearTimeout(timers.get(item.id))
      if (!item.checked) {
        setSettling((set) => new Set(set).add(item.id))
        timers.set(
          item.id,
          window.setTimeout(() => {
            timers.delete(item.id)
            setSettling((set) => {
              const next = new Set(set)
              next.delete(item.id)
              return next
            })
          }, SETTLE_MS),
        )
      } else {
        timers.delete(item.id)
        setSettling((set) => {
          if (!set.has(item.id)) return set
          const next = new Set(set)
          next.delete(item.id)
          return next
        })
      }
      toggle(item)
    },
    [toggle],
  )
  const onAmount = useCallback((item: ShoppingItem) => setAmountFor({ name: item.name, item }), [])
  const onEdit = useCallback((item: ShoppingItem) => setEditing(item), [])

  const renderRow = (item: ShoppingItem) => (
    <ItemRow
      key={item.id}
      item={item}
      checked={item.checked}
      adder={item.added_by ? memberById.get(item.added_by) : undefined}
      onToggle={onToggle}
      onAmount={onAmount}
      onEdit={onEdit}
      onDelete={deleteItem}
    />
  )

  return (
    <>
      <div className="shopping-head">
        {shop.stores.length > 0 && (
          <Dropdown
            label="Butik"
            value={store?.id ?? null}
            onChange={setStoreId}
            options={shop.stores.map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
        <span className="spacer" />
        {(shop.syncState === 'offline' || showSaving) && (
          <span className={`shopping-sync is-${shop.syncState}`}>
            <Icon name={shop.syncState === 'offline' ? 'cloud-off' : 'cloud'} size={15} />
            {shop.syncState === 'offline' ? 'Offline' : 'Gemmer…'}
          </span>
        )}
        <p className="shopping-head__count">
          {toBuyCount === 0 ? 'Intet at købe' : `${toBuyCount} ${toBuyCount === 1 ? 'vare' : 'varer'}`}
        </p>
      </div>

      <main className="shopping-list">
        {!shop.loaded && <EmptyState title="Henter listen…" />}
        {shop.loaded && sections.length === 0 && bought.length === 0 && (
          <EmptyState icon="basket" title="Listen er tom">
            Tilføj en vare nedenfor, eller tryk på stjernen for jeres favoritter.
          </EmptyState>
        )}

        {sections.map((s) => (
          <section key={s.key} className="shopping-group">
            <h3>{s.title}</h3>
            <ul>{s.items.map(renderRow)}</ul>
          </section>
        ))}

        {bought.length > 0 && (
          <section className="shopping-group">
            <div className="shopping-bought-head">
              <button type="button" className="shopping-bought-toggle" onClick={() => setShowBought((v) => !v)} aria-expanded={showBought}>
                <Icon name={showBought ? 'chevron-down' : 'chevron-right'} size={14} strokeWidth={2.4} />
                Købt ({bought.length})
              </button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  undo.remove(
                    bought.map((i) => i.id),
                    `${bought.length} ${bought.length === 1 ? 'købt vare' : 'købte varer'} er ryddet`,
                  )
                }
              >
                Ryd købte
              </Button>
            </div>
            {showBought && <ul>{bought.map(renderRow)}</ul>}
          </section>
        )}
      </main>

      <AddBar
        categories={shop.categories}
        history={shop.history}
        favorites={shop.favorites}
        items={visible}
        onAdd={requestAdd}
        onForget={(k) => void shop.forgetSuggestion(k)}
        onOpenFavorites={() => setFavoritesOpen(true)}
      />

      {undo.pending && <Toast message={undo.pending.label} actionLabel="Fortryd" onAction={undo.undo} />}
      {!undo.pending && notice && <Toast message={notice} />}

      {favoritesOpen && (
        <FavoritesSheet
          favorites={shop.favorites}
          items={visible}
          history={shop.history}
          onPick={(name) => void requestAdd(name, null)}
          onAddFavorite={shop.addFavorite}
          onRemoveFavorite={shop.removeFavorite}
          onMoveFavorite={shop.moveFavorite}
          onClose={() => setFavoritesOpen(false)}
        />
      )}

      {amountFor && (
        <AmountSheet
          key={amountFor.name}
          name={amountFor.name}
          current={amountFor.item?.quantity ?? null}
          savedDefault={shop.defaultFor(amountFor.name)}
          onPick={(quantity, remember) => {
            if (amountFor.item) shop.updateItem(amountFor.item.id, { quantity })
            else add(amountFor.name, quantity)
            if (remember && shop.defaultFor(amountFor.name) !== quantity) report(shop.setDefaultAmount(amountFor.name, quantity))
            setAmountFor(null)
          }}
          onForgetDefault={() => report(shop.setDefaultAmount(amountFor.name, null))}
          onClose={() => setAmountFor(null)}
        />
      )}

      {editing && (
        <EditSheet
          item={editing}
          categories={shop.categories}
          members={members}
          isFavorite={favoriteKeys.has(nameKey(editing.name))}
          onToggleFavorite={(on) => {
            const fav = shop.favorites.find((f) => f.name_key === nameKey(editing.name))
            if (on && !fav) report(shop.addFavorite(editing.name))
            if (!on && fav) report(shop.removeFavorite(fav.id))
          }}
          onClose={() => setEditing(null)}
          onDelete={() => {
            deleteItem(editing)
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
