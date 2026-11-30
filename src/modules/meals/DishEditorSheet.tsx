import { useRef, useState } from 'react'
import { nameKey } from '../../core/amount'
import { parseUtterance } from '../../core/utterance'
import { Button, Field, Icon, IconButton, ProgressSteps, Sheet, SwipeRow, TextAreaField, TextInput } from '../../ui'
import type { Ingredient } from './plan'
import { progressSteps } from './recipeProgress'
import type { Dish, DishInput } from './types'
import { MAX_RECIPE_PHOTOS, useRecipeImport } from './useRecipeImport'

export interface EditorSave extends DishInput {
  /** "Har vi" taps made in this editor: name key -> at home. These win over the household's decision. */
  homeChoices: Record<string, boolean>
  /** Basics the recipe reader suggested; saved as "Har vi" only where the household hasn't decided yet. */
  homeSuggested: string[]
}

interface Props {
  /** Existing dish to edit, or null for a new one. */
  dish: Dish | null
  initialName: string
  /** The household's "Har vi" decisions (name key -> at home). */
  staples: Record<string, boolean>
  /** Set when the dish is being planned for a day ("Gem og planlæg"). */
  planFor: string | null
  busy: boolean
  error: string | null
  onSave: (input: EditorSave) => void
  onDelete?: () => void
  onClose: () => void
}

const toServings = (v: string) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null
}

/**
 * A dish and what goes in it. New dishes can be read from a photo or a link;
 * ingredients can also be said (keyboard dictation) or typed in one go:
 * "500 g hakket oksekød, en dåse hakkede tomater og 2 løg".
 */
export function DishEditorSheet({ dish, initialName, staples, planFor, busy, error, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(dish?.name ?? initialName)
  const [ingredients, setIngredients] = useState<Ingredient[]>(dish?.ingredients ?? [])
  const [servings, setServings] = useState(dish?.servings ? String(dish.servings) : '')
  const [steps, setSteps] = useState((dish?.steps ?? []).join('\n'))
  const [sourceUrl, setSourceUrl] = useState<string | null>(dish?.source_url ?? null)
  /** Only what was tapped here; everything else follows the household's (live) decisions. */
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  /** The recipe reader's guesses; they never override a decision. */
  const [suggested, setSuggested] = useState<Set<string>>(new Set())
  const atHome = (n: string) => {
    const k = nameKey(n)
    return choices[k] ?? staples[k] ?? suggested.has(k)
  }
  const [text, setText] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const recipe = useRecipeImport()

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
  const toggleHome = (ing: Ingredient) => setChoices((c) => ({ ...c, [nameKey(ing.name)]: !atHome(ing.name) }))

  const apply = (res: Awaited<ReturnType<typeof recipe.fromLink>>) => {
    if ('error' in res) {
      setImportError(res.error)
      return
    }
    setImportError(null)
    setLink(null)
    setName((typed) => (typed.trim() ? typed : res.name)) // a name the user already typed wins
    setServings(res.servings ? String(res.servings) : '')
    setIngredients(res.ingredients.map(({ name: n, quantity, note }) => ({ name: n, quantity, note })))
    setSteps(res.steps.join('\n'))
    setSourceUrl(res.source_url)
    // Basics the reader spotted start as "Har vi", unless the family already decided about them.
    setSuggested(new Set(res.ingredients.filter((i) => i.staple).map((i) => nameKey(i.name))))
  }

  const openLink = async () => {
    setImportError(null)
    let pasted = ''
    try {
      pasted = (await navigator.clipboard.readText()).trim()
    } catch {
      // No clipboard access: the field below takes a long-press paste.
    }
    setLink(/^https?:\/\//.test(pasted) ? pasted : '')
  }

  const save = () => {
    const list = withPending(ingredients)
    const keys = new Set(list.map((i) => nameKey(i.name)))
    onSave({
      name,
      servings: toServings(servings),
      source_url: sourceUrl,
      steps: steps.split('\n'),
      ingredients: list,
      homeChoices: Object.fromEntries(Object.entries(choices).filter(([k]) => keys.has(k))),
      homeSuggested: [...suggested].filter((k) => keys.has(k) && !(k in choices)),
    })
  }

  // Stays visible while reading, so progress and errors never disappear mid-import.
  const showImport = !dish && (ingredients.length === 0 || recipe.reading)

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
            // While a recipe is being read its ingredients replace the list: no typing meanwhile.
            disabled={recipe.reading}
          />
          <Button type="submit" disabled={!text.trim() || recipe.reading}>
            Tilføj
          </Button>
        </form>
      }
      footer={
        <Button variant="primary" wide disabled={busy || recipe.reading || !name.trim()} onClick={save}>
          {busy ? 'Gemmer…' : planFor ? `Gem og planlæg ${planFor}` : 'Gem'}
        </Button>
      }
    >
      {showImport && (
        <div className="meals-import">
          <div className="meals-import__buttons">
            <Button disabled={recipe.reading} onClick={() => fileRef.current?.click()}>
              <Icon name="camera" size={18} />
              Fra billede
            </Button>
            <Button disabled={recipe.reading} onClick={() => void openLink()}>
              <Icon name="link" size={18} />
              Fra link
            </Button>
          </div>
          <input
            ref={fileRef}
            className="meals-file"
            type="file"
            accept="image/*"
            multiple
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []).slice(0, MAX_RECIPE_PHOTOS)
              e.target.value = ''
              if (files.length) void recipe.fromPhotos(files).then(apply)
            }}
          />
          {link !== null && (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                if (link.trim()) void recipe.fromLink(link).then(apply)
              }}
            >
              <TextInput
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="Indsæt link til opskriften"
                aria-label="Link til opskriften"
                inputMode="url"
                autoFocus
              />
              <Button type="submit" variant="primary" disabled={recipe.reading || !link.trim()}>
                Hent
              </Button>
            </form>
          )}
          {recipe.progress && (
            <ProgressSteps
              label={recipe.progress.source === 'link' ? 'Henter opskriften' : 'Læser billederne'}
              steps={progressSteps(recipe.progress)}
            />
          )}
          {!recipe.reading && !importError && link === null && (
            <p className="muted tiny">Op til {MAX_RECIPE_PHOTOS} billeder, fx ingredienser og fremgangsmåde. Billederne gemmes ikke.</p>
          )}
          {importError && (
            <p className="error small" role="alert">
              {importError}
            </p>
          )}
        </div>
      )}

      <div className="meals-editor__fields">
        <Field label="Ret" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <Field
          label="Antal personer"
          value={servings}
          onChange={(e) => setServings(e.target.value.replace(/\D/g, '').slice(0, 2))}
          inputMode="numeric"
          placeholder="4"
        />
      </div>
      {error && <p className="error small">{error}</p>}

      {ingredients.length === 0 ? (
        !showImport && <p className="muted small">Fx: 500 g hakket oksekød, en dåse hakkede tomater, lasagneplader og 2 løg</p>
      ) : (
        <>
          <ul className="meals-ingredients" aria-label="Ingredienser">
            {ingredients.map((ing) => {
              const home = atHome(ing.name)
              return (
                <SwipeRow key={nameKey(ing.name)} className="meals-ingredient" actionLabel="Fjern" onSwipe={() => remove(ing)}>
                  <div className={`meals-ingredient__row${home ? ' is-home' : ''}`}>
                    {ing.quantity && <b>{ing.quantity}</b>}
                    <span className="spacer">{ing.name}</span>
                    {ing.note && <span className="muted small">{ing.note}</span>}
                    <button
                      type="button"
                      className={`meals-home${home ? ' is-on' : ''}`}
                      aria-pressed={home}
                      aria-label={`${ing.name}: har vi altid`}
                      onClick={() => toggleHome(ing)}
                    >
                      Har vi
                    </button>
                    <IconButton label={`Fjern ${ing.name}`} className="meals-ingredient__remove" onClick={() => remove(ing)}>
                      <Icon name="close" size={16} />
                    </IconButton>
                  </div>
                </SwipeRow>
              )
            })}
          </ul>
          <p className="muted tiny">"Har vi" kommer ikke på indkøbslisten, når retten planlægges. Det huskes for hele husstanden.</p>
        </>
      )}

      <TextAreaField
        label="Fremgangsmåde (et trin pr. linje)"
        value={steps}
        onChange={(e) => setSteps(e.target.value)}
        rows={Math.min(10, Math.max(4, steps.split('\n').length + 1))}
        placeholder={'Brun kødet med løget, 5 min.\nBag ved 200° i 35 min.'}
      />
      {sourceUrl && (
        <a className="meals-source" href={sourceUrl} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={16} />
          Original opskrift
        </a>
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
