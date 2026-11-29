import type { Category, Store } from '../../core/types'
import { Icon, Sheet, SortableList } from '../../ui'
import { orderCategories } from './order'

interface Props {
  store: Store
  categories: Category[]
  /** Item count per category id on the current list (shown so you know which sections matter today). */
  counts: Map<string, number>
  onReorder: (categoryIds: string[]) => void
  onClose: () => void
}

/**
 * "Ruten i Netto": the sections in the order you walk past them, from the
 * entrance to the checkout. Drag ≡ to move a section; saved on drop, and the
 * shopping list follows immediately.
 */
export function StoreOrderSheet({ store, categories, counts, onReorder, onClose }: Props) {
  const ordered = orderCategories(categories, store)
  return (
    <Sheet title={`Ruten i ${store.name}`} tall onClose={onClose}>
      <p className="muted small">Træk i ≡, så afdelingerne står i den rækkefølge, du møder dem i butikken.</p>
      <div className="shopping-route">
        <p className="shopping-route__end">
          <Icon name="route" size={18} />
          Indgang
        </p>
        <SortableList
          label={`Afdelinger i ${store.name}`}
          items={ordered}
          getKey={(c) => c.id}
          getLabel={(c) => c.name}
          onReorder={(list) => onReorder(list.map((c) => c.id))}
          renderItem={(c, i) => (
            <>
              <span className="shopping-route__step">{i + 1}</span>
              <span className="shopping-route__name">{c.name}</span>
              {(counts.get(c.id) ?? 0) > 0 && <span className="shopping-route__count">{counts.get(c.id)}</span>}
            </>
          )}
        />
        <p className="shopping-route__end">
          <Icon name="basket" size={18} />
          Kasse
        </p>
      </div>
    </Sheet>
  )
}
