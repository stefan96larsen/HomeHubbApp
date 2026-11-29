import { Button, Sheet } from '../../ui'
import type { Dish } from './types'

interface Props {
  title: string
  dish: Dish
  onChange: () => void
  onEdit: () => void
  onRemove: () => void
  onClose: () => void
}

/** A planned day: what's for dinner and what it needs. */
export function DaySheet({ title, dish, onChange, onEdit, onRemove, onClose }: Props) {
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={onRemove}>
            Fjern
          </Button>
          <span className="spacer" />
          <Button onClick={onEdit}>Rediger ret</Button>
          <Button variant="primary" onClick={onChange}>
            Skift ret
          </Button>
        </>
      }
    >
      <p className="meals-dish-title">{dish.name}</p>
      {dish.ingredients.length > 0 ? (
        <ul className="meals-ingredients">
          {dish.ingredients.map((ing) => (
            <li key={ing.id} className="meals-ingredient">
              <div className="meals-ingredient__row">
                {ing.quantity && <b>{ing.quantity}</b>}
                <span className="spacer">{ing.name}</span>
                {ing.note && <span className="muted small">{ing.note}</span>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Ingen ingredienser endnu. Tryk på "Rediger ret" for at tilføje dem.</p>
      )}
      <p className="muted tiny">
        Ingredienserne blev sat på indkøbslisten, da retten blev planlagt. "Fjern" tager dem, der ikke er købt, af listen igen.
      </p>
    </Sheet>
  )
}
