import { useMemo, useRef, useState } from 'react'
import type { Category, Favorite, HistoryEntry, ShoppingItem } from '../../core/types'
import { Icon, IconButton } from '../../ui'
import { nameKey } from '../../core/amount'
import { guessCategory } from '../../core/categorize'
import { parseUtterance, type ParsedItem } from '../../core/utterance'

interface Props {
  categories: Category[]
  history: HistoryEntry[]
  favorites: Favorite[]
  items: ShoppingItem[]
  /**
   * quantity is null when none was typed: the page then asks (or uses the default).
   * Returns false when it is asking, so the keyboard gets out of the way.
   */
  onAdd: (name: string, quantity: string | null, note: string | null) => boolean
  /** Two or more items at once (a dictated sentence like "mælk, æg og 2 poser kaffe"). */
  onAddMany: (items: ParsedItem[]) => void
  onForget: (nameKey: string) => void
  onOpenFavorites: () => void
}

interface Suggestion {
  key: string
  name: string
}

export function AddBar({ categories, history, favorites, items, onAdd, onAddMany, onForget, onOpenFavorites }: Props) {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const onList = useMemo(() => new Set(items.filter((i) => !i.checked).map((i) => nameKey(i.name))), [items])
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  // Everything typed or dictated goes through the sentence parser, so
  // "2 mælk", "rugbrød af schulstad" and "mælk, æg og kaffe" all just work.
  const parsed = useMemo(() => parseUtterance(text), [text])
  const single = parsed.length === 1 ? parsed[0] : null
  const many = parsed.length > 1
  const typedName = single?.name ?? ''
  const query = nameKey(typedName)

  // Empty input: the favourites (or, until there are some, the most-bought items).
  // Typing: matching items the family has bought before.
  const { title, list } = useMemo((): { title: string; list: Suggestion[] } => {
    if (!query) {
      const favs = favorites.filter((f) => !onList.has(f.name_key)).map((f) => ({ key: f.name_key, name: f.name }))
      if (favorites.length > 0) return { title: 'Favoritter', list: favs }
      const top = history
        .filter((h) => !onList.has(h.name_key))
        .sort((a, b) => b.use_count - a.use_count)
        .slice(0, 12)
      return { title: 'Ofte købt', list: top.map((h) => ({ key: h.name_key, name: h.name })) }
    }
    const matches = history
      .filter((h) => !onList.has(h.name_key) && h.name_key.includes(query) && h.name_key !== query)
      .sort((a, b) => Number(b.name_key.startsWith(query)) - Number(a.name_key.startsWith(query)) || b.use_count - a.use_count)
      .slice(0, 6)
    return { title: 'Forslag', list: matches.map((h) => ({ key: h.name_key, name: h.name })) }
  }, [favorites, history, onList, query])

  const submit = (name: string, qty: string | null, note: string | null) => {
    if (!name.trim()) return
    const added = onAdd(name.trim(), qty, note)
    setText('')
    if (added) inputRef.current?.focus()
    else inputRef.current?.blur()
  }

  const submitAll = () => {
    if (many) {
      onAddMany(parsed)
      setText('')
      inputRef.current?.focus()
    } else if (single) {
      submit(single.name, single.quantity, single.note)
    }
  }

  const guessed = query ? catById.get(guessCategory(typedName, categories, history) ?? '') : undefined

  return (
    <div className="shopping-addbar">
      {many && (
        <div className="shopping-suggest" aria-live="polite">
          <p className="shopping-suggest__title">{parsed.length} varer</p>
          <div className="shopping-suggest__chips">
            {parsed.map((p) => (
              <span key={nameKey(p.name)} className="shopping-preview">
                {p.quantity && <b>{p.quantity}</b>}
                {p.name}
                {p.note && <span className="muted"> · {p.note}</span>}
              </span>
            ))}
          </div>
        </div>
      )}
      {!many && focused && list.length > 0 && (
        <div className="shopping-suggest" onMouseDown={(e) => e.preventDefault()}>
          <p className="shopping-suggest__title">{title}</p>
          <div className={query ? 'shopping-suggest__list' : 'shopping-suggest__chips'}>
            {list.map((s) => (
              <span key={s.key} className={query ? 'shopping-suggest__row' : 'shopping-suggest__chip'}>
                <button
                  type="button"
                  className="shopping-suggest__pick"
                  onClick={() => submit(s.name, single?.quantity ?? null, single?.note ?? null)}
                >
                  {!query && (
                    <span className="shopping-plus">
                      <Icon name="plus" size={14} strokeWidth={2.2} />
                    </span>
                  )}
                  {s.name}
                </button>
                {query && (
                  <IconButton label={`Glem ${s.name}`} onClick={() => onForget(s.key)}>
                    <Icon name="close" size={16} />
                  </IconButton>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
      <form
        className="shopping-addbar__form"
        onSubmit={(e) => {
          e.preventDefault()
          submitAll()
        }}
      >
        <IconButton label="Favoritter" className="shopping-addbar__fav" onClick={onOpenFavorites}>
          <Icon name="star" size={22} />
        </IconButton>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          // Delay hiding so a tap on a suggestion still registers on iOS.
          onBlur={() => window.setTimeout(() => setFocused(document.activeElement === inputRef.current), 250)}
          placeholder="Skriv eller indtal varer"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="on"
          aria-label="Tilføj vare"
        />
        {guessed && <span className="shopping-addbar__guess">{guessed.name}</span>}
        <IconButton
          type="submit"
          tone="accent"
          className="shopping-addbar__add"
          label={many ? `Tilføj ${parsed.length} varer` : 'Tilføj'}
          disabled={parsed.length === 0}
        >
          <Icon name="plus" size={20} strokeWidth={2.4} />
        </IconButton>
      </form>
    </div>
  )
}
