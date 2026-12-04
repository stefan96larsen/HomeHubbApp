import { useState } from 'react'
import { nameKey } from '../../core/amount'
import { Button, Icon, Sheet } from '../../ui'
import type { Dish } from './types'

interface Props {
  title: string
  dish: Dish
  /** The household's "Har vi" decisions (name key -> at home). */
  staples: Record<string, boolean>
  /** Name keys of the ingredients this day has on the shopping list (not bought yet). */
  onList: ReadonlySet<string>
  /** Open straight in "pick what you're missing" (from the toast after planning). */
  startPicking?: boolean
  /** Put exactly these ingredients (name keys) on the list; an empty list takes them all off. */
  onSetList: (keys: string[]) => void
  onChange: () => void
  onEdit: () => void
  onRemove: () => void
  /** Opens cooking mode (full screen). */
  onCook: () => void
  onClose: () => void
}

type Mode = 'view' | 'pick' | 'confirm'

const varer = (n: number) => `${n} ${n === 1 ? 'vare' : 'varer'}`

/** A planned day: what's for dinner, what it needs, and which of it is on the shopping list. */
export function DaySheet({ title, dish, staples, onList, startPicking, onSetList, onChange, onEdit, onRemove, onCook, onClose }: Props) {
  // Removing changes the shared shopping list, so it asks once more (no undo: things may be bought meanwhile).
  const [mode, setMode] = useState<Mode>(startPicking && dish.ingredients.length > 0 ? 'pick' : 'view')
  // Ingredients once each (a recipe can name the same thing twice), in recipe order.
  const keys = [...new Set(dish.ingredients.map((i) => nameKey(i.name)).filter(Boolean))]
  // On the list in the recipe's order; `onList.size` also counts ingredients renamed or removed in the recipe since.
  const listed = keys.filter((k) => onList.has(k))
  const listedCount = onList.size
  /** Ticked in "pick": what's on the list now, or (nothing yet) everything that isn't a "Har vi" basic. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(listed.length ? listed : keys.filter((k) => staples[k] !== true)))
  const startPick = () => {
    setPicked(new Set(listed.length ? listed : keys.filter((k) => staples[k] !== true)))
    setMode('pick')
  }
  const toggle = (k: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  const chosen = keys.filter((k) => picked.has(k))
  const unchanged = chosen.length === listedCount && chosen.every((k) => onList.has(k))

  const footer =
    mode === 'confirm' ? (
      <>
        <Button onClick={() => setMode('view')}>Annuller</Button>
        <span className="spacer" />
        <Button variant="danger" onClick={onRemove}>
          Fjern ret og varer
        </Button>
      </>
    ) : mode === 'pick' ? (
      <>
        <Button onClick={() => setMode('view')}>Annuller</Button>
        <span className="spacer" />
        {chosen.length === 0 && listedCount > 0 ? (
          <Button variant="danger" onClick={() => onSetList([])}>
            Fjern fra listen
          </Button>
        ) : (
          <Button variant="primary" disabled={chosen.length === 0} onClick={() => (unchanged ? setMode('view') : onSetList(chosen))}>
            {listedCount ? `Gem (${varer(chosen.length)})` : `Læg ${varer(chosen.length)} på listen`}
          </Button>
        )}
      </>
    ) : (
      <>
        <Button variant="danger" onClick={() => setMode('confirm')}>
          Fjern ret
        </Button>
        <span className="spacer" />
        <Button onClick={onEdit}>Rediger ret</Button>
        <Button onClick={onChange}>Skift ret</Button>
      </>
    )

  return (
    <Sheet title={title} onClose={onClose} footer={footer}>
      {mode === 'confirm' && (
        <p className="meals-confirm">
          {listedCount
            ? `Retten fjernes fra dagen, og dens ${varer(listedCount)} på indkøbslisten fjernes også.`
            : 'Retten fjernes fra dagen.'}
        </p>
      )}
      <p className="meals-dish-title">{dish.name}</p>
      {dish.servings && (
        <p className="meals-servings">
          <Icon name="people" size={16} />
          Til {dish.servings} {dish.servings === 1 ? 'person' : 'personer'}
        </p>
      )}

      {mode === 'pick' ? (
        <>
          <div className="meals-pick-head">
            <p className="muted small spacer">Sæt flueben ved det, I mangler. Resten kommer ikke på listen.</p>
            <Button variant="ghost" onClick={() => setPicked(new Set(chosen.length === keys.length ? [] : keys))}>
              {chosen.length === keys.length ? 'Fravælg alle' : 'Vælg alle'}
            </Button>
          </div>
          <ul className="meals-ingredients">
            {dish.ingredients
              .filter((ing, i, all) => all.findIndex((o) => nameKey(o.name) === nameKey(ing.name)) === i)
              .map((ing) => {
                const k = nameKey(ing.name)
                const on = picked.has(k)
                return (
                  <li key={ing.id} className="meals-ingredient">
                    <button type="button" className={`meals-pick${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(k)}>
                      <span className="meals-pick__tick" aria-hidden="true">
                        {on && <Icon name="check" size={16} strokeWidth={2.4} />}
                      </span>
                      {ing.quantity && <b>{ing.quantity}</b>}
                      <span className="spacer">{ing.name}</span>
                      {staples[k] === true && <span className="meals-home">Har vi</span>}
                    </button>
                  </li>
                )
              })}
          </ul>
        </>
      ) : (
        <>
          {mode === 'view' && (dish.steps.length > 0 || dish.ingredients.length > 0) && (
            <div className="meals-cook-start">
              <Button variant="primary" wide onClick={onCook}>
                <Icon name="pot" size={20} />
                Lav mad
              </Button>
            </div>
          )}
          {mode === 'view' && (dish.ingredients.length > 0 || listedCount > 0) && (
            <div className={`meals-list-status${listedCount ? ' is-on' : ''}`}>
              <span className="meals-list-status__icon">
                <Icon name="basket" size={20} />
              </span>
              <span className="spacer">{listedCount ? `${varer(listedCount)} på listen` : 'Ikke på indkøbslisten'}</span>
              {listedCount ? (
                <>
                  <Button variant="ghost" onClick={startPick} disabled={keys.length === 0}>
                    Ret
                  </Button>
                  <Button
                    variant="ghost"
                    className="meals-list-status__remove"
                    aria-label="Fjern varerne fra listen"
                    onClick={() => onSetList([])}
                  >
                    Fjern
                  </Button>
                </>
              ) : (
                <Button onClick={startPick}>Vælg varer</Button>
              )}
            </div>
          )}
          {dish.ingredients.length > 0 ? (
            <ul className="meals-ingredients">
              {dish.ingredients.map((ing) => {
                const k = nameKey(ing.name)
                const atHome = staples[k] === true
                const listedHere = onList.has(k)
                return (
                  <li key={ing.id} className="meals-ingredient">
                    <div className={`meals-ingredient__row${atHome && !listedHere ? ' is-home' : ''}`}>
                      {ing.quantity && <b>{ing.quantity}</b>}
                      <span className="spacer">{ing.name}</span>
                      {ing.note && <span className="muted small">{ing.note}</span>}
                      {listedHere ? (
                        <span className="meals-onlist" title="På indkøbslisten">
                          <Icon name="basket" size={16} />
                          <span className="sr-only">På indkøbslisten</span>
                        </span>
                      ) : (
                        atHome && <span className="meals-home is-on">Har vi</span>
                      )}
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
        </>
      )}
    </Sheet>
  )
}
