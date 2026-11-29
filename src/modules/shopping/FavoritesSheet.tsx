import { useMemo, useState } from 'react'
import type { Favorite, HistoryEntry, ShoppingItem } from '../../core/types'
import { Button, EmptyState, Icon, IconButton, Sheet, TextInput } from '../../ui'
import { amountLabel, nameKey } from './amount'
import { favoriteSuggestions } from './favorites'

interface Props {
  favorites: Favorite[]
  items: ShoppingItem[]
  history: HistoryEntry[]
  /** Tap on a favourite: add it (or change its amount if it is already on the list). */
  onPick: (name: string) => void
  onAddFavorite: (name: string) => Promise<string | null>
  onRemoveFavorite: (id: string) => Promise<string | null>
  onMoveFavorite: (id: string, dir: -1 | 1) => Promise<string | null>
  onClose: () => void
}

/** The family's fixed quick-add list: one tap per item. "Rediger" to change the list. */
export function FavoritesSheet({ favorites, items, history, onPick, onAddFavorite, onRemoveFavorite, onMoveFavorite, onClose }: Props) {
  const [editing, setEditing] = useState(favorites.length === 0)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const onList = useMemo(() => new Map(items.filter((i) => !i.checked).map((i) => [nameKey(i.name), i])), [items])
  const suggestions = useMemo(() => favoriteSuggestions(history, favorites), [history, favorites])
  const report = (p: Promise<string | null>) => void p.then(setError)

  return (
    <Sheet
      title={editing ? 'Rediger favoritter' : 'Favoritter'}
      tall={editing}
      onClose={onClose}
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

      {editing && (
        <>
          {favorites.length === 0 && (
            <EmptyState icon="star" title="Ingen favoritter endnu">
              Tilføj de varer, I køber hver uge. Så er de ét tryk væk.
            </EmptyState>
          )}
          {favorites.length > 0 && (
            <ul className="shopping-fav-edit">
              {favorites.map((f, i) => (
                <li key={f.id}>
                  <span className="spacer">{f.name}</span>
                  <IconButton label={`Flyt ${f.name} op`} disabled={i === 0} onClick={() => report(onMoveFavorite(f.id, -1))}>
                    <Icon name="arrow-up" size={18} />
                  </IconButton>
                  <IconButton
                    label={`Flyt ${f.name} ned`}
                    disabled={i === favorites.length - 1}
                    onClick={() => report(onMoveFavorite(f.id, 1))}
                  >
                    <Icon name="arrow-down" size={18} />
                  </IconButton>
                  <IconButton label={`Fjern ${f.name} fra favoritter`} onClick={() => report(onRemoveFavorite(f.id))}>
                    <Icon name="close" size={18} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              if (!newName.trim()) return
              report(onAddFavorite(newName))
              setNewName('')
            }}
          >
            <TextInput
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ny favorit, fx Rugbrød"
              aria-label="Ny favorit"
              maxLength={120}
            />
            <Button type="submit" disabled={!newName.trim()}>
              Tilføj
            </Button>
          </form>
          {suggestions.length > 0 && (
            <div className="stack">
              <p className="tiny muted">Ofte købt</p>
              <div className="shopping-fav-suggest">
                {suggestions.map((h) => (
                  <button
                    key={h.name_key}
                    type="button"
                    className="shopping-fav-suggest__chip"
                    onClick={() => report(onAddFavorite(h.name))}
                  >
                    <span className="shopping-plus">
                      <Icon name="plus" size={14} strokeWidth={2.2} />
                    </span>
                    {h.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}
