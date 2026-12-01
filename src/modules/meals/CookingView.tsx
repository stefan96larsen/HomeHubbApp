import { useMemo, useRef, useState } from 'react'
import { load, save } from '../../core/storage'
import { useWakeLock, wakeLockSupported } from '../../core/wakeLock'
import { Button, FullScreen, Icon } from '../../ui'
import { moveStep, prepHints, stepParts } from './cooking'
import type { Dish, DishIngredient } from './types'

const KEEP_AWAKE = 'cooking:keep-awake'

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Cooking mode: the recipe on the whole screen in large, calm type. What must be cut, chopped or grated
 * comes first, so you can get it ready; tick off ingredients as you use them, follow the steps with
 * "Næste trin" (or tap a step), and keep the screen on (small switch in the top bar).
 * Nothing here is saved except the screen-on choice.
 */
export function CookingView({ dish, onClose }: { dish: Dish; onClose: () => void }) {
  const [keepAwake, setKeepAwake] = useState(() => load(KEEP_AWAKE, true))
  const awake = useWakeLock(keepAwake)
  const setAwake = (on: boolean) => {
    setKeepAwake(on)
    save(KEEP_AWAKE, on)
  }
  const [current, setCurrent] = useState(0)
  const [used, setUsed] = useState<ReadonlySet<string>>(() => new Set())
  const stepEls = useRef<(HTMLLIElement | null)[]>([])
  const steps = dish.steps
  // The recipe can be edited on another phone meanwhile: never point past its last step.
  const shown = Math.min(current, Math.max(steps.length - 1, 0))

  const goTo = (i: number) => {
    const next = moveStep(i, 0, steps.length)
    setCurrent(next)
    stepEls.current[next]?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  const toggleUsed = (id: string) =>
    setUsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const hints = useMemo(() => prepHints(dish.ingredients, steps), [dish.ingredients, steps])
  const prep = dish.ingredients.filter((ing) => hints.has(ing.id))
  const rest = dish.ingredients.filter((ing) => !hints.has(ing.id))

  const ingredientRow = (ing: DishIngredient) => {
    const done = used.has(ing.id)
    const hint = hints.get(ing.id)
    return (
      <li key={ing.id}>
        <button
          type="button"
          className={`meals-cook__ingredient${done ? ' is-done' : ''}`}
          aria-pressed={done}
          onClick={() => toggleUsed(ing.id)}
        >
          <span className="meals-cook__tick" aria-hidden="true">
            {done && <Icon name="check" size={16} strokeWidth={2.4} />}
          </span>
          <span className="meals-cook__ingredient-text">
            <span>
              {ing.quantity && <b>{ing.quantity} </b>}
              {ing.name}
              {ing.note && <span className="muted"> · {ing.note}</span>}
            </span>
            {hint && hint !== ing.note && <span className="meals-cook__prep">{hint}</span>}
          </span>
        </button>
      </li>
    )
  }

  // Compact switch in the top bar: on by default, remembered per phone. After a refusal a tap asks again.
  const awakeOn = keepAwake && awake !== 'failed'
  const awakeSwitch = wakeLockSupported() ? (
    <Button
      variant="ghost"
      className={`meals-awake${awakeOn ? ' is-on' : ''}`}
      aria-label="Hold skærmen tændt"
      aria-pressed={awakeOn}
      onClick={() => {
        if (awake === 'failed') {
          setKeepAwake(false)
          window.setTimeout(() => setAwake(true), 0)
        } else setAwake(!keepAwake)
      }}
    >
      <Icon name="sun" size={16} />
      <span className="meals-awake__label">{awake === 'failed' ? 'Prøv igen' : keepAwake ? 'Skærm tændt' : 'Skærm slukker'}</span>
    </Button>
  ) : undefined

  const last = steps.length - 1
  const footer =
    steps.length > 0 ? (
      <>
        <Button onClick={() => goTo(shown - 1)} disabled={shown === 0}>
          <Icon name="chevron-left" size={18} />
          Forrige
        </Button>
        <span className="meals-cook__progress muted small" aria-live="polite">
          Trin {shown + 1} af {steps.length}
        </span>
        {shown < last ? (
          <Button variant="primary" onClick={() => goTo(shown + 1)}>
            Næste trin
            <Icon name="chevron-right" size={18} />
          </Button>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Færdig
          </Button>
        )}
      </>
    ) : undefined

  return (
    <FullScreen title="Madlavning" onClose={onClose} footer={footer} headerExtra={awakeSwitch}>
      <article className="meals-cook">
        {keepAwake && awake === 'failed' && (
          <p className="meals-cook__notice muted small" role="status">
            Telefonen tillod ikke at holde skærmen tændt. Tryk "Prøv igen" øverst.
          </p>
        )}
        <h1 className="meals-cook__title">{dish.name}</h1>
        {dish.servings && (
          <p className="meals-servings">
            <Icon name="people" size={16} />
            Til {dish.servings} {dish.servings === 1 ? 'person' : 'personer'}
          </p>
        )}

        {prep.length > 0 && (
          <section className="meals-cook__section" aria-label="Forbered først">
            <h2 className="meals-cook__heading">Forbered først</h2>
            <ul className="meals-cook__ingredients">{prep.map(ingredientRow)}</ul>
          </section>
        )}

        {rest.length > 0 && (
          <section className="meals-cook__section" aria-label="Ingredienser">
            <h2 className="meals-cook__heading">{prep.length > 0 ? 'Øvrige ingredienser' : 'Ingredienser'}</h2>
            <ul className="meals-cook__ingredients">{rest.map(ingredientRow)}</ul>
          </section>
        )}

        <section className="meals-cook__section" aria-label="Fremgangsmåde">
          <h2 className="meals-cook__heading">Fremgangsmåde</h2>
          {steps.length > 0 ? (
            <ol className="meals-cook__steps">
              {steps.map((step, i) => (
                <li
                  key={i}
                  ref={(el) => {
                    stepEls.current[i] = el
                  }}
                  className={`meals-cook__step${i === shown ? ' is-current' : ''}${i < shown ? ' is-done' : ''}`}
                >
                  <button type="button" onClick={() => goTo(i)} aria-current={i === shown ? 'step' : undefined}>
                    <span className="meals-cook__num" aria-hidden="true">
                      {i < shown ? <Icon name="check" size={16} strokeWidth={2.4} /> : i + 1}
                    </span>
                    <span className="meals-cook__text">
                      {stepParts(step).map((p, k) => (p.strong ? <strong key={k}>{p.text}</strong> : <span key={k}>{p.text}</span>))}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">Der er ingen fremgangsmåde gemt. Tilføj trin under "Rediger ret".</p>
          )}
        </section>

        {dish.source_url && (
          <a className="meals-source" href={dish.source_url} target="_blank" rel="noopener noreferrer">
            <Icon name="external" size={16} />
            Original opskrift
          </a>
        )}
      </article>
    </FullScreen>
  )
}
