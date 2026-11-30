import { useMemo, useRef, useState } from 'react'
import type { Favorite, HistoryEntry, ShoppingItem } from '../../core/types'
import { Button, EmptyState, Icon, IconButton, Sheet, SortableList, TextInput } from '../../ui'
import { amountLabel, nameKey } from '../../core/amount'
import { favoriteSuggestions } from './favorites'

interface Props {
  favorites: Favorite[]
  items: ShoppingItem[]
  history: HistoryEntry[]
  /** Tap on a favourite: add it (or change its amount if it is already on the list). */
  onPick: (name: string) => void
  onAddFavorite: (name: string) => Promise<string | null>
  onRemoveFavorite: (id: string) => Promise<string | null>
  onReorderFavorites: (ordered: Favorite[]) => Promise<string | null>
  onClose: () => void
}

/** The family's fixed quick-add list: one tap per item. "Rediger" to change the list. */
export function FavoritesSheet({ favorites, items, history, onPick, onAddFavorite, onRemoveFavorite, onReorderFavorites, onClose }: Props) {
  const [editing, setEditing] = useState(favorites.length === 0)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const onList = useMemo(() => new Map(items.filter((i) => !i.checked).map((i) => [nameKey(i.name), i])), [items])
  const suggestions = useMemo(() => favoriteSuggestions(history, favorites), [history, favorites])
  const report = (p: Promise<string | null>) => void p.then(setError)
  const inputRef = useRef<HTMLInputElement>(null)

  const add = (name: string) => {
    if (!name.trim()) return
    report(onAddFavorite(name))
    setNewName('')
    inputRef.current?.focus() // keep the keyboard up to add the next one
  }

  // Pinned above the list (Sheet toolbar), so adding never means scrolling down.
  const addBar = (
    <div className="shopping-fav-add">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          add(newName)
        }}
      >
        <TextInput
          ref={inputRef}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Ny favorit, fx Rugbrød"
          aria-label="Ny favorit"
          enterKeyHint="done"
          maxLength={120}
        />
        <Button type="submit" disabled={!newName.trim()}>
          Tilføj
        </Button>
      </form>
      {suggestions.length > 0 && (
        <div className="shopping-fav-suggest" aria-label="Ofte købt">
          {suggestions.map((h) => (
            <button
              key={h.name_key}
              type="button"
              className="shopping-fav-suggest__chip"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(h.name)}
            >
              <span className="shopping-plus">
                <Icon name="plus" size={14} strokeWidth={2.2} />
              </span>
              {h.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <Sheet
      title={editing ? 'Rediger favoritter' : 'Favoritter'}
      tall={editing}
      onClose={onClose}
      toolbar={editing && addBar}
      headerExtra={
        favorites.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setEditing((v) => !v)}>
            {editing ? 'OK' : 'Rediger'}
          </Button>
        )
      }
    >
      {error && <p className="error small">{error}</p>}

      {!editing && (
        <div className="shopping-favs">
          {favorites.map((f) => {
            const item = onList.get(f.name_key)
            return (
              <button
                key={f.id}
                type="button"
                className={`shopping-fav${item ? ' is-on-list' : ''}`}
                onClick={() => onPick(f.name)}
                aria-label={item ? `${f.name}, på listen (${amountLabel(item.quantity)}). Tryk for at ændre antal` : `Tilføj ${f.name}`}
              >
                <span className="shopping-fav__name">{f.name}</span>
                <span className="shopping-fav__state" aria-hidden="true">
                  {item ? amountLabel(item.quantity) : <Icon name="plus" size={18} />}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {editing && favorites.length === 0 && (
        <EmptyState icon="star" title="Ingen favoritter endnu">
          Tilføj de varer, I køber hver uge. Så er de ét tryk væk.
        </EmptyState>
      )}
      {editing && favorites.length > 0 && (
        <SortableList
          label="Favoritter"
          items={favorites}
          getKey={(f) => f.id}
          getLabel={(f) => f.name}
          onReorder={(list) => report(onReorderFavorites(list))}
          renderItem={(f) => (
            <>
              <span className="spacer">{f.name}</span>
              <IconButton label={`Fjern ${f.name} fra favoritter`} onClick={() => report(onRemoveFavorite(f.id))}>
                <Icon name="close" size={18} />
              </IconButton>
            </>
          )}
        />
      )}
    </Sheet>
  )
}
