import { useEffect, useMemo, useState } from 'react'
import { useHome } from '../../core/home'
import { load, save } from '../../core/storage'
import type { ModuleProps } from '../../core/module'
import type { ShoppingItem } from '../../core/types'
import { Button, Chips, EmptyState, Icon, Toast } from '../../ui'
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
    const open = visible.filter((i) => !i.checked)
    const done = visible.filter((i) => i.checked).sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? ''))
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
    return { sections: ordered, bought: done, toBuyCount: open.length }
  }, [visible, shop.categories, store])

  const add = (name: string, quantity: string) => {
    shop.addItem({ name, quantity, category_id: guessCategory(name, shop.categories, shop.history) })
  }

  /** Add an item: typed amount > remembered default > ask. Returns false when asking. */
  const requestAdd = (name: string, quantity: string | null): boolean => {
    if (quantity) {
      add(name, quantity)
      return true
    }
    const onList = shop.items.find((i) => !i.checked && nameKey(i.name) === nameKey(name)) ?? null
    const saved = shop.defaultFor(name)
    if (saved && !onList) {
      add(name, saved)
      return true
    }
    setAmountFor({ name: onList?.name ?? name, item: onList })
    return false
  }

  const deleteItem = (item: ShoppingItem) => undo.remove([item.id], `${item.name} er slettet`)

  const renderRow = (item: ShoppingItem) => (
    <ItemRow
      key={item.id}
      item={item}
      adder={item.added_by ? memberById.get(item.added_by) : undefined}
      onToggle={() => shop.toggleItem(item)}
      onAmount={() => setAmountFor({ name: item.name, item })}
      onEdit={() => setEditing(item)}
      onDelete={() => deleteItem(item)}
    />
  )

  return (
    <>
      <div className="shopping-head">
        <p className="shopping-head__count">
          {toBuyCount === 0 ? 'Intet at købe' : `${toBuyCount} ${toBuyCount === 1 ? 'vare' : 'varer'}`}
        </p>
        {shop.syncState !== 'synced' && (
          <span className={`shopping-sync is-${shop.syncState}`}>
            <Icon name={shop.syncState === 'offline' ? 'cloud-off' : 'cloud'} size={15} />
            {shop.syncState === 'offline' ? 'Offline – gemmes senere' : 'Gemmer…'}
          </span>
        )}
      </div>

      {shop.stores.length > 1 && (
        <Chips
          label="Butik"
          value={store?.id ?? null}
          onChange={setStoreId}
          options={shop.stores.map((s) => ({ value: s.id, label: s.name }))}
        />
      )}

      <main className="shopping-list">
        {!shop.loaded && <EmptyState title="Henter listen…" />}
        {shop.loaded && toBuyCount === 0 && bought.length === 0 && (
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
        items={shop.items}
        onAdd={requestAdd}
        onForget={(k) => void shop.forgetSuggestion(k)}
        onOpenFavorites={() => setFavoritesOpen(true)}
      />

      {undo.pending && <Toast message={undo.pending.label} actionLabel="Fortryd" onAction={undo.undo} />}
      {!undo.pending && notice && <Toast message={notice} />}

      {favoritesOpen && (
        <FavoritesSheet
          favorites={shop.favorites}
          items={shop.items}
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
