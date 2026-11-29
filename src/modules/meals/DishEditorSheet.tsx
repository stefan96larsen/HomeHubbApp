import { useRef, useState } from 'react'
import { nameKey } from '../../core/amount'
import { parseUtterance } from '../../core/utterance'
import { Button, Field, Icon, IconButton, Sheet, SwipeRow, TextInput } from '../../ui'
import type { Ingredient } from './plan'

interface Props {
  /** Existing dish to edit, or null for a new one. */
  dish: { name: string; ingredients: Ingredient[] } | null
  initialName: string
  /** Set when the dish is being planned for a day ("Gem og planlæg"). */
  planFor: string | null
  busy: boolean
  error: string | null
  onSave: (input: { name: string; ingredients: Ingredient[] }) => void
  onDelete?: () => void
  onClose: () => void
}

/**
 * A dish and what goes in it. Ingredients are said (keyboard dictation) or
 * typed in one go: "500 g hakket oksekød, en dåse hakkede tomater og 2 løg".
 */
export function DishEditorSheet({ dish, initialName, planFor, busy, error, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(dish?.name ?? initialName)
  const [ingredients, setIngredients] = useState<Ingredient[]>(dish?.ingredients ?? [])
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  /** The list with whatever is still in the input added (a later mention of an ingredient wins). */
  const withPending = (list: Ingredient[]) => {
    const parsed = parseUtterance(text)
    const keys = new Set(parsed.map((p) => nameKey(p.name)))
    return [...list.filter((i) => !keys.has(nameKey(i.name))), ...parsed]
  }
  const addFromText = () => {
    if (!text.trim()) return
    setIngredients(withPending)
    setText('')
    inputRef.current?.focus()
  }
  const remove = (ing: Ingredient) => setIngredients((list) => list.filter((i) => nameKey(i.name) !== nameKey(ing.name)))

  return (
    <Sheet
      title={dish ? 'Rediger ret' : 'Ny ret'}
      tall
      closeLabel="Annuller"
      onClose={onClose}
      toolbar={
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            addFromText()
          }}
        >
          <TextInput
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Sig eller skriv ingredienser"
            aria-label="Tilføj ingredienser"
            enterKeyHint="done"
            autoFocus={!dish && !!initialName}
          />
          <Button type="submit" disabled={!text.trim()}>
            Tilføj
          </Button>
        </form>
      }
      footer={
        <Button
          variant="primary"
          wide
          disabled={busy || !name.trim()}
          onClick={() => onSave({ name, ingredients: withPending(ingredients) })}
        >
          {busy ? 'Gemmer…' : planFor ? `Gem og planlæg ${planFor}` : 'Gem'}
        </Button>
      }
    >
      <Field label="Ret" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      {error && <p className="error small">{error}</p>}
      {ingredients.length === 0 ? (
        <p className="muted small">Fx: 500 g hakket oksekød, en dåse hakkede tomater, lasagneplader og 2 løg</p>
      ) : (
        <ul className="meals-ingredients" aria-label="Ingredienser">
          {ingredients.map((ing) => (
            <SwipeRow key={nameKey(ing.name)} className="meals-ingredient" actionLabel="Fjern" onSwipe={() => remove(ing)}>
              <div className="meals-ingredient__row">
                {ing.quantity && <b>{ing.quantity}</b>}
                <span className="spacer">{ing.name}</span>
                {ing.note && <span className="muted small">{ing.note}</span>}
                <IconButton label={`Fjern ${ing.name}`} className="meals-ingredient__remove" onClick={() => remove(ing)}>
                  <Icon name="close" size={16} />
                </IconButton>
              </div>
            </SwipeRow>
          ))}
        </ul>
      )}
      {onDelete && (
        <Button
          variant="ghost"
          className="meals-delete"
          onClick={() => {
            if (window.confirm(`Slet retten "${dish?.name}"? Den forsvinder også fra madplanen.`)) onDelete()
          }}
        >
          Slet ret
        </Button>
      )}
    </Sheet>
  )
}
