import { useState } from 'react'
import { nameKey } from '../../core/amount'
import { Button, Icon, Sheet } from '../../ui'
import type { Dish } from './types'

interface Props {
  title: string
  dish: Dish
  /** The household's "Har vi" decisions (name key -> at home). */
  staples: Record<string, boolean>
  onChange: () => void
  onEdit: () => void
  onRemove: () => void
  /** Opens cooking mode (full screen). */
  onCook: () => void
  onClose: () => void
}

/** A planned day: what's for dinner and what it needs. */
export function DaySheet({ title, dish, staples, onChange, onEdit, onRemove, onCook, onClose }: Props) {
  // Removing changes the shared shopping list, so it asks once more (no undo: things may be bought meanwhile).
  const [confirming, setConfirming] = useState(false)
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        confirming ? (
          <>
            <Button onClick={() => setConfirming(false)}>Annuller</Button>
            <span className="spacer" />
            <Button variant="danger" onClick={onRemove}>
              Fjern ret og varer
            </Button>
          </>
        ) : (
          <>
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Fjern
            </Button>
            <span className="spacer" />
            <Button onClick={onEdit}>Rediger ret</Button>
            <Button onClick={onChange}>Skift ret</Button>
          </>
        )
      }
    >
      {confirming && (
        <p className="meals-confirm">Retten fjernes fra dagen, og de ingredienser, der ikke er købt endnu, fjernes fra indkøbslisten.</p>
      )}
      <p className="meals-dish-title">{dish.name}</p>
      {dish.servings && (
        <p className="meals-servings">
          <Icon name="people" size={16} />
          Til {dish.servings} {dish.servings === 1 ? 'person' : 'personer'}
        </p>
      )}
      {!confirming && (dish.steps.length > 0 || dish.ingredients.length > 0) && (
        <div className="meals-cook-start">
          <Button variant="primary" wide onClick={onCook}>
            <Icon name="pot" size={20} />
            Lav mad
          </Button>
        </div>
      )}
      {dish.ingredients.length > 0 ? (
        <ul className="meals-ingredients">
          {dish.ingredients.map((ing) => {
            const atHome = staples[nameKey(ing.name)] === true
            return (
              <li key={ing.id} className="meals-ingredient">
                <div className={`meals-ingredient__row${atHome ? ' is-home' : ''}`}>
                  {ing.quantity && <b>{ing.quantity}</b>}
                  <span className="spacer">{ing.name}</span>
                  {ing.note && <span className="muted small">{ing.note}</span>}
                  {atHome && <span className="meals-home is-on">Har vi</span>}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="muted small">Ingen ingredienser endnu. Tryk på "Rediger ret" for at tilføje dem.</p>
      )}
      {dish.steps.length > 0 && (
        <ol className="meals-steps" aria-label="Fremgangsmåde">
          {dish.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      {dish.source_url && (
        <a className="meals-source" href={dish.source_url} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={16} />
          Original opskrift
        </a>
      )}
      <p className="muted tiny">
        Ingredienserne kom på indkøbslisten, da retten blev planlagt ("Har vi" springes over). "Fjern" tager dem, der ikke er købt, af
        listen igen.
      </p>
    </Sheet>
  )
}
