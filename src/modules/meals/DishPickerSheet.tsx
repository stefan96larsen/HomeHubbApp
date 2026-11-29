import { useMemo, useState } from 'react'
import { nameKey } from '../../core/amount'
import { Icon, Sheet, TextInput } from '../../ui'
import type { Dish } from './types'

interface Props {
  title: string
  dishes: Dish[]
  currentDishId: string | null
  onPick: (dish: Dish) => void
  /** No such dish yet: open the editor with this name. */
  onNew: (name: string) => void
  onClose: () => void
}

/** Pick the day's dinner: one tap on a saved dish, or type a new one. */
export function DishPickerSheet({ title, dishes, currentDishId, onPick, onNew, onClose }: Props) {
  const [query, setQuery] = useState('')
  const q = nameKey(query)
  const list = useMemo(
    () =>
      dishes
        .filter((d) => !q || nameKey(d.name).includes(q))
        .sort((a, b) => b.use_count - a.use_count || a.name.localeCompare(b.name, 'da')),
    [dishes, q],
  )
  const exact = dishes.find((d) => nameKey(d.name) === q)

  return (
    <Sheet
      title={title}
      tall
      onClose={onClose}
      toolbar={
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!q) return
            if (exact) onPick(exact)
            else onNew(query.trim())
          }}
        >
          <TextInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={dishes.length ? 'Søg, eller skriv en ny ret' : 'Skriv en ret, fx Lasagne'}
            aria-label="Søg eller ny ret"
            enterKeyHint="go"
            maxLength={80}
          />
        </form>
      }
    >
      <ul className="meals-list">
        {q && !exact && (
          <li>
            <button type="button" className="meals-row meals-row--new" onClick={() => onNew(query.trim())}>
              <span className="meals-plus">
                <Icon name="plus" size={18} strokeWidth={2.2} />
              </span>
              <span className="meals-row__text">Ny ret: {query.trim()}</span>
            </button>
          </li>
        )}
        {list.map((d) => (
          <li key={d.id}>
            <button type="button" className={`meals-row${d.id === currentDishId ? ' is-current' : ''}`} onClick={() => onPick(d)}>
              <span className="meals-row__text">
                <span>{d.name}</span>
                <span className="meals-row__meta">
                  {d.ingredients.length} {d.ingredients.length === 1 ? 'ingrediens' : 'ingredienser'}
                </span>
              </span>
              {d.id === currentDishId && (
                <span className="meals-plus">
                  <Icon name="check" size={18} strokeWidth={2.4} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {dishes.length === 0 && !q && (
        <p className="muted small">Skriv navnet på en ret. Bagefter siger eller skriver du, hvad der skal i den.</p>
      )}
    </Sheet>
  )
}
