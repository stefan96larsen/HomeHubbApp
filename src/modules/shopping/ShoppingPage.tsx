import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHome } from '../../core/home'
import { load, save } from '../../core/storage'
import type { ModuleProps } from '../../core/module'
import type { ShoppingItem } from '../../core/types'
import { Button, Dropdown, EmptyState, Icon, IconButton, Meter, Notice, PageBar, Toast, Toaster, celebrate, usePageActive } from '../../ui'
import { nameKey } from '../../core/amount'
import { AddBar } from './AddBar'
import { AmountSheet } from './AmountSheet'
import { guessCategory } from '../../core/categorize'
import { EditSheet } from './EditSheet'
import { FavoritesSheet } from './FavoritesSheet'
import { FinishedSheet } from './FinishedSheet'
import { ItemRow } from './ItemRow'
import { ShoppersNow } from './ShoppersNow'
import { StoreOrderSheet } from './StoreOrderSheet'
import { orderCategories } from './order'
import { ALL_STORES, NO_STORE, inView, resolveView } from './storeView'
import { useShopping } from './useShopping'
import { useUndoDelete } from '../../core/undoDelete'
import type { ParsedItem } from '../../core/utterance'

interface Section {
  key: string
  title: string
  items: ShoppingItem[]
}

/** Who the amount picker is for: a new item, or one already on the list. */
type AmountTarget = { name: string; note: string | null; item: ShoppingItem | null }

/** Items added in one go (a dictated sentence), so "Fortryd" can take exactly those back. */
type AddedBatch = { ids: string[]; label: string }

/** A ticked item stays in place this long (showing its check) before moving to "Købt". */
const SETTLE_MS = 650
/** Only show "Gemmer…" if saving takes longer than this, so it doesn't flash on every tap. */
const SYNC_LABEL_DELAY_MS = 1200

/** true once `on` has been true for `ms` (resets as soon as it turns false). */
/** `on`, but only after it has held for showMs (turning on) or hideMs (turning off). */
function useSettledFlag(on: boolean, showMs: number, hideMs: number): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (on === shown) return
    const t = window.setTimeout(() => setShown(on), on ? showMs : hideMs)
    return () => window.clearTimeout(t)
  }, [on, shown, showMs, hideMs])
  return shown
}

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
  const { session, members, me } = useHome()
  const shop = useShopping(householdId, session?.user.id ?? null)
  const [editing, setEditing] = useState<ShoppingItem | null>(null)
  const [amountFor, setAmountFor] = useState<AmountTarget | null>(null)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const [routeOpen, setRouteOpen] = useState(false)
  const [showBought, setShowBought] = useState(false) // "Købt" starts folded: the list is what's left to buy
  const [notice, setNotice] = useState<string | null>(null)
  const [added, setAdded] = useState<AddedBatch | null>(null)
  const [finished, setFinished] = useState<number | null>(null) // items in the basket when the last one was ticked here
  // The list's view: a store's id (its items + those without a store, in its walking order), "all" or "none".
  const [storeId, setStoreId] = useState<string | null>(() => load(`store:${householdId}`, null))
  useEffect(() => void save(`store:${householdId}`, storeId), [householdId, storeId])
  const view = resolveView(storeId, shop.stores)
  const store = shop.stores.find((s) => s.id === view) ?? null
  const storeIds = useMemo(() => new Set(shop.stores.map((s) => s.id)), [shop.stores])
  const storeNames = useMemo(() => new Map(shop.stores.map((s) => [s.id, s.name])), [shop.stores])
  const undo = useUndoDelete(shop.deleteItems)
  const showSaving = useDelayedFlag(shop.syncState === 'syncing', SYNC_LABEL_DELAY_MS)

  // Items just ticked off: shown checked but kept in their section for a moment.
  const [settling, setSettling] = useState<ReadonlySet<string>>(() => new Set())
  const settleTimers = useRef(new Map<string, number>())
  useEffect(() => {
    const timers = settleTimers.current
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])

  // Messages' clocks run only while this page is on screen (SwipePages), so they wait to be read.
  const active = usePageActive()
  useEffect(() => {
    if (!added || !active) return
    const t = window.setTimeout(() => setAdded(null), 5000)
    return () => window.clearTimeout(t)
  }, [added, active])

  // The clock only runs while the notice is actually shown (an undo toast takes precedence).
  const noticeShown = !!notice && !undo.pending && !added && active
  useEffect(() => {
    if (!noticeShown) return
    const t = window.setTimeout(() => setNotice(null), 3500)
    return () => window.clearTimeout(t)
  }, [noticeShown, notice])
  // A change the server refused for good (not a network problem) must not vanish silently.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (shop.dropped > 0) setNotice('En ændring kunne ikke gemmes. Tjek listen.')
  }, [shop.dropped])
  const report = (p: Promise<string | null>) => void p.then((err) => err && setNotice(err))

  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  // Every row on the list (for "already on the list"), and the rows this view shows.
  const listed = useMemo(() => shop.items.filter((i) => !undo.hidden.has(i.id)), [shop.items, undo.hidden])
  const visible = useMemo(() => listed.filter((i) => inView(i, view, storeIds)), [listed, view, storeIds])
  // Items still to buy that this view leaves out (another store's, or any store's in "Uden butik").
  const elsewhere = useMemo(() => listed.filter((i) => !i.checked && !inView(i, view, storeIds)).length, [listed, view, storeIds])
  const openCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of visible) if (!i.checked && i.category_id) m.set(i.category_id, (m.get(i.category_id) ?? 0) + 1)
    return m
  }, [visible])
  const favoriteKeys = useMemo(() => new Set(shop.favorites.map((f) => f.name_key)), [shop.favorites])

  const { sections, bought } = useMemo(() => {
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
    return { sections: ordered, bought: done }
  }, [visible, shop.categories, store, settling])

  // "x af y i kurven" counts every visible row, settling ones too, so the numbers never flicker mid-tick.
  const listTotal = visible.length
  const inBasket = visible.filter((i) => i.checked).length
  const offline = shop.syncState === 'offline'
  // In a shop the signal comes and goes: the banner waits a moment both ways, so the list doesn't keep jumping.
  const showOffline = useSettledFlag(offline, 2000, 4000)
  // The offline banner explains it in the list; the header keeps only the short "Gemmer…" hint.
  const showSyncLabel = showSaving && !offline

  // The family's most bought items, offered on an empty list ("Plejer I at mangle").
  const usual = useMemo(() => [...shop.history].sort((a, b) => b.use_count - a.use_count).slice(0, 4), [shop.history])

  const add = (name: string, quantity: string | null, note: string | null = null) =>
    shop.addItem({ name, quantity, note, category_id: guessCategory(name, shop.categories, shop.history) })

  // Re-adding something that was just deleted (and can still be undone):
  // finish that delete first, so the new item isn't swept away with it.
  const finishDeletesOf = (names: string[]) => {
    const keys = new Set(names.map(nameKey))
    if (shop.items.some((i) => undo.hidden.has(i.id) && keys.has(nameKey(i.name)))) undo.commitNow()
  }

  // Adding something already on the list for a store this view leaves out updates that row (like any
  // duplicate), so say where it is instead of letting the add look like it did nothing.
  const sayIfElsewhere = (names: string[]) => {
    for (const name of names) {
      const k = nameKey(name)
      const same = listed.filter((i) => nameKey(i.name) === k)
      const row = same.find((i) => !i.checked) ?? same.find((i) => i.checked) // the row addItem will touch
      if (row && !inView(row, view, storeIds)) {
        setNotice(`${row.name} står på listen til ${storeNames.get(row.store_id ?? '') ?? 'en anden butik'}`)
        return
      }
    }
  }

  /** Add one item: typed/spoken amount > remembered default > ask. Returns false when asking. */
  const requestAdd = (name: string, quantity: string | null, note: string | null = null): boolean => {
    finishDeletesOf([name])
    sayIfElsewhere([name])
    if (quantity) {
      add(name, quantity, note)
      return true
    }
    const onList = listed.find((i) => !i.checked && nameKey(i.name) === nameKey(name)) ?? null
    const saved = shop.defaultFor(name)
    if (saved && !onList) {
      add(name, saved, note)
      return true
    }
    setAmountFor({ name: onList?.name ?? name, note, item: onList })
    return false
  }

  /** Several items at once: never asks; spoken amount > remembered default > none. */
  const addMany = (list: ParsedItem[]) => {
    finishDeletesOf(list.map((p) => p.name))
    sayIfElsewhere(list.map((p) => p.name))
    const ids = list.map((p) => add(p.name, p.quantity ?? shop.defaultFor(p.name), p.note)).filter((id): id is string => id !== null)
    // Only new rows count as "tilføjet" (and only they can be undone); the rest were already on the list.
    const updated = list.length - ids.length
    const label =
      ids.length === 0
        ? 'Varerne var allerede på listen'
        : `${ids.length} ${ids.length === 1 ? 'vare' : 'varer'} tilføjet${updated ? `, ${updated} opdateret` : ''}`
    setAdded({ ids, label })
  }

  // Stable handlers, so memoised rows don't re-render when something else changes.
  const removeLater = undo.remove
  const deleteItem = useCallback((item: ShoppingItem) => removeLater([item.id], `${item.name} er slettet`), [removeLater])
  const toggle = shop.toggleItem
  // Latest list for the stable tick handler: did this tick empty the list?
  const visibleRef = useRef(visible)
  useEffect(() => {
    visibleRef.current = visible
  }, [visible])
  const finishTimer = useRef<number | undefined>(undefined)
  // Ticked ids at the last celebration (kept on the phone, so leaving the page doesn't reset it):
  // unticking and re-ticking the same basket doesn't celebrate again.
  const celebratedKey = `celebrated:${householdId}`
  useEffect(() => () => window.clearTimeout(finishTimer.current), [])
  // Something to buy again (added here, on another phone, or an undone delete): the sheet no longer fits.
  const hasOpen = visible.some((i) => !i.checked)
  // Reset (not just hide) so only a new local completion can open the sheet again (render-time update, no effect).
  if (finished !== null && hasOpen) setFinished(null)
  const onToggle = useCallback(
    (item: ShoppingItem) => {
      if (!item.checked) {
        const list = visibleRef.current
        const othersOpen = list.some((i) => !i.checked && i.id !== item.id)
        if (!othersOpen) {
          // The last item, ticked on this phone: confetti, then "Alt er i kurven" (docs/archive/HOMIE-PLAN.md phase 4).
          window.clearTimeout(finishTimer.current)
          finishTimer.current = window.setTimeout(() => {
            // Check again: another phone may have added something, or the row was deleted meanwhile.
            const now = visibleRef.current
            if (now.some((i) => !i.checked) || !now.some((i) => i.id === item.id && i.checked)) return
            const basket = now.filter((i) => i.checked).map((i) => i.id)
            const before = new Set(load<string[]>(celebratedKey, []))
            if (basket.every((id) => before.has(id))) return
            save(celebratedKey, basket)
            celebrate(members.map((m) => m.color))
            setFinished(basket.length)
          }, 350)
        }
      } else window.clearTimeout(finishTimer.current)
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
    [toggle, members, celebratedKey],
  )
  const onAmount = useCallback((item: ShoppingItem) => setAmountFor({ name: item.name, note: null, item }), [])
  const onEdit = useCallback((item: ShoppingItem) => setEditing(item), [])

  const renderRow = (item: ShoppingItem) => (
    <ItemRow
      key={item.id}
      item={item}
      checked={item.checked}
      adder={item.added_by ? memberById.get(item.added_by) : undefined}
      storeName={view === ALL_STORES && item.store_id ? storeNames.get(item.store_id) : undefined}
      onToggle={onToggle}
      onAmount={onAmount}
      onEdit={onEdit}
      onDelete={deleteItem}
      waiting={offline && shop.pendingIds.has(item.id)}
    />
  )

  return (
    <>
      <div className="shopping-head">
        {shop.stores.length > 0 && (
          <Dropdown
            label="Butik"
            value={view}
            onChange={setStoreId}
            options={[
              { value: ALL_STORES, label: 'Alle butikker' },
              ...shop.stores.map((s) => ({ value: s.id, label: s.name })),
              { value: NO_STORE, label: 'Uden butik' },
            ]}
          />
        )}
        {store && (
          <IconButton label={`Rediger ruten i ${store.name}`} className="shopping-head__route" onClick={() => setRouteOpen(true)}>
            <Icon name="route" size={20} />
          </IconButton>
        )}
        <span className="spacer" />
        {showSyncLabel && (
          <span className={`shopping-sync is-${shop.syncState}`}>
            <Icon name="cloud" size={15} />
            Gemmer…
          </span>
        )}
        <p className="shopping-head__count">
          {!shop.loaded
            ? ''
            : listTotal === 0
              ? 'Intet at købe'
              : inBasket === 0
                ? `${listTotal} ${listTotal === 1 ? 'vare' : 'varer'}`
                : `${inBasket} af ${listTotal}${showSyncLabel ? '' : ' i kurven'}`}
        </p>
      </div>
      {/* Always there while the list has items, so the rows never jump when the first one is ticked. */}
      {listTotal > 0 && (
        <div className="shopping-progress">
          <Meter value={inBasket / listTotal} label="Varer i kurven" />
        </div>
      )}

      <main className="shopping-list">
        <ShoppersNow
          items={shop.items}
          members={members}
          meId={session?.user.id ?? null}
          hidden={showOffline || !shop.loaded || !hasOpen}
        />
        {showOffline && (
          <div className="shopping-offline">
            <Notice
              title={
                <>
                  <Icon name="cloud-off" size={16} /> Ingen forbindelse
                </>
              }
            >
              Bare kryds af. Det sendes til de andre, så snart der er signal igen.
            </Notice>
          </div>
        )}
        {!shop.loaded &&
          (offline ? (
            <EmptyState mascot="sover" title="Ingen forbindelse">
              Listen hentes, så snart der er signal.
            </EmptyState>
          ) : (
            <Toaster mode="loading" caption="Rister listen…" />
          ))}
        {shop.loaded && sections.length === 0 && bought.length === 0 && elsewhere > 0 && (
          <EmptyState
            mascot="sover"
            title={store ? `Intet at købe i ${store.name}` : 'Alt har en butik'}
            extra={<Button onClick={() => setStoreId(ALL_STORES)}>Vis alle butikker</Button>}
          >
            {elsewhereLabel(elsewhere, !!store)}.
          </EmptyState>
        )}
        {shop.loaded && sections.length === 0 && bought.length === 0 && elsewhere === 0 && (
          <EmptyState
            mascot="sover"
            title="Listen er tom"
            extra={
              usual.length > 0 && (
                <div className="shopping-usual">
                  <p className="shopping-usual__title">Plejer I at mangle</p>
                  <div className="shopping-usual__list">
                    {usual.map((h) => (
                      <Button key={h.name_key} aria-label={`Tilføj ${h.name}`} onClick={() => requestAdd(h.name, null, null)}>
                        <Icon name="plus" size={14} strokeWidth={2.4} />
                        {h.name}
                      </Button>
                    ))}
                  </div>
                </div>
              )
            }
          >
            Toasten tager en lur. Skriv det, I mangler, så er listen klar til næste tur.
          </EmptyState>
        )}

        {sections.map((s) => (
          <section key={s.key} className="shopping-group">
            <h3>{s.title}</h3>
            <ul>{s.items.map(renderRow)}</ul>
          </section>
        ))}

        {elsewhere > 0 && (sections.length > 0 || bought.length > 0) && (
          <div className="shopping-elsewhere">
            <span>{elsewhereLabel(elsewhere, !!store)}</span>
            <Button variant="ghost" size="sm" onClick={() => setStoreId(ALL_STORES)}>
              Vis alle
            </Button>
          </div>
        )}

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

      <PageBar>
        <AddBar
          categories={shop.categories}
          history={shop.history}
          favorites={shop.favorites}
          items={listed}
          onAdd={requestAdd}
          onAddMany={addMany}
          onForget={(k) => void shop.forgetSuggestion(k)}
          onOpenFavorites={() => setFavoritesOpen(true)}
        />
      </PageBar>

      {undo.pending ? (
        <Toast message={undo.pending.label} actionLabel="Fortryd" onAction={undo.undo} />
      ) : added ? (
        <Toast
          message={added.label}
          actionLabel={added.ids.length ? 'Fortryd' : undefined}
          onAction={() => {
            shop.deleteItems(added.ids)
            setAdded(null)
          }}
        />
      ) : (
        notice && <Toast message={notice} />
      )}

      {finished !== null && (
        <FinishedSheet
          name={me?.display_name ?? null}
          count={finished}
          onClose={() => setFinished(null)}
          onClear={() => {
            const done = visibleRef.current.filter((i) => i.checked)
            setFinished(null)
            if (done.length)
              undo.remove(
                done.map((i) => i.id),
                `${done.length} ${done.length === 1 ? 'købt vare' : 'købte varer'} er ryddet`,
              )
          }}
        />
      )}

      {routeOpen && store && (
        <StoreOrderSheet
          store={store}
          categories={shop.categories}
          counts={openCounts}
          onReorder={(ids) => report(shop.setStoreOrder(store.id, ids))}
          onClose={() => setRouteOpen(false)}
        />
      )}

      {favoritesOpen && (
        <FavoritesSheet
          favorites={shop.favorites}
          items={listed}
          history={shop.history}
          onPick={(name) => void requestAdd(name, null)}
          onAddFavorite={shop.addFavorite}
          onRemoveFavorite={shop.removeFavorite}
          onReorderFavorites={shop.reorderFavorites}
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
            if (amountFor.item) shop.updateItem(amountFor.item.id, amountFor.note ? { quantity, note: amountFor.note } : { quantity })
            else add(amountFor.name, quantity, amountFor.note)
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
          stores={shop.stores}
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
            // Send only what was changed here, so a partner's newer change to another field survives.
            const changed = Object.fromEntries(
              Object.entries(patch).filter(([k, v]) => v !== editing[k as keyof typeof patch]),
            ) as typeof patch
            if (Object.keys(changed).length) shop.updateItem(editing.id, changed)
            // Moved to a store this view doesn't show: say where it went instead of letting it vanish.
            if (changed.store_id && !inView({ store_id: changed.store_id }, view, storeIds))
              setNotice(`${patch.name} er flyttet til ${storeNames.get(changed.store_id) ?? 'en anden butik'}`)
            setEditing(null)
          }}
        />
      )}
    </>
  )
}

/** "2 varer til andre butikker" (a store's view) or "2 varer har en butik" ("Uden butik"). */
function elsewhereLabel(n: number, inStore: boolean): string {
  const items = `${n} ${n === 1 ? 'vare' : 'varer'}`
  return inStore ? `${items} til andre butikker` : `${items} har en butik`
}
