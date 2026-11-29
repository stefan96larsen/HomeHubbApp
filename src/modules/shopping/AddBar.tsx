import { useMemo, useRef, useState } from 'react'
import type { Category, HistoryEntry, ShoppingItem } from '../../core/types'
import { IconButton } from '../../ui'
import { guessCategory, parseQuantity } from './categorize'

interface Props {
  categories: Category[]
  history: HistoryEntry[]
  items: ShoppingItem[]
  onAdd: (input: { name: string; quantity: string | null; category_id: string | null }) => void
  onForget: (nameKey: string) => void
}

export function AddBar({ categories, history, items, onAdd, onForget }: Props) {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const onList = useMemo(() => new Set(items.filter((i) => !i.checked).map((i) => i.name.trim().toLowerCase())), [items])
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])

  const { name: typedName, quantity } = parseQuantity(text)
  const query = typedName.trim().toLowerCase()

  const suggestions = useMemo(() => {
    const pool = history.filter((h) => !onList.has(h.name_key))
    // Empty input: the family's most-bought items first, one tap to add.
    if (!query)
      return pool
        .slice()
        .sort((a, b) => b.use_count - a.use_count)
        .slice(0, 18)
    return pool
      .filter((h) => h.name_key.includes(query) && h.name_key !== query)
      .sort((a, b) => Number(b.name_key.startsWith(query)) - Number(a.name_key.startsWith(query)) || b.use_count - a.use_count)
      .slice(0, 6)
  }, [history, onList, query])

  const submit = (name: string, qty: string | null) => {
    if (!name.trim()) return
    onAdd({ name: name.trim(), quantity: qty, category_id: guessCategory(name, categories, history) })
    setText('')
    inputRef.current?.focus()
  }

  const guessed = query ? catById.get(guessCategory(typedName, categories, history) ?? '') : undefined

  return (
    <div className="shopping-addbar">
      {focused && suggestions.length > 0 && (
        <div className="shopping-suggest" onMouseDown={(e) => e.preventDefault()}>
          <div className="shopping-suggest__title">{query ? 'Suggestions' : 'Usual items'}</div>
          <div className={query ? 'shopping-suggest__list' : 'shopping-suggest__chips'}>
            {suggestions.map((s) => (
              <span key={s.name_key} className={query ? 'shopping-suggest__row' : 'shopping-suggest__chip'}>
                <button type="button" className="shopping-suggest__pick" onClick={() => submit(s.name, quantity)}>
                  <span>{catById.get(s.category_id ?? '')?.emoji ?? '🛒'}</span>
                  {s.name}
                </button>
                {query && (
                  <IconButton label={`Forget ${s.name}`} onClick={() => onForget(s.name_key)}>
                    ×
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
          submit(typedName, quantity)
        }}
      >
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          // Delay hiding so a tap on a suggestion still registers on iOS.
          onBlur={() => window.setTimeout(() => setFocused(document.activeElement === inputRef.current), 250)}
          placeholder="Add item… (e.g. 2 milk)"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="on"
          aria-label="Add item"
        />
        {guessed && (
          <span className="shopping-addbar__guess" title="Category">
            {guessed.emoji}
          </span>
        )}
        <IconButton type="submit" tone="accent" className="shopping-addbar__add" label="Add" disabled={!query}>
          +
        </IconButton>
      </form>
    </div>
  )
}
