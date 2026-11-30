import { useEffect, useMemo, useState } from 'react'
import { addDays, isoDay, isoWeek, mondayOf, parseDay } from '../../core/dates'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { Button, EmptyState, Icon, IconButton, Toast } from '../../ui'
import { DaySheet } from './DaySheet'
import { DishEditorSheet } from './DishEditorSheet'
import { DishPickerSheet } from './DishPickerSheet'
import type { Ingredient } from './plan'
import type { Dish } from './types'
import { useMeals } from './useMeals'

type SheetState =
  | { kind: 'pick'; day: string }
  | { kind: 'day'; day: string }
  | { kind: 'edit'; day: string | null; dishId: string | null; name: string }
  | null

const dayTitle = (day: string) => {
  const t = parseDay(day).toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })
  return t.charAt(0).toLocaleUpperCase('da') + t.slice(1)
}
const shortDay = (day: string) => parseDay(day).toLocaleDateString('da-DK', { weekday: 'short' }).replace('.', '')
const dateNum = (day: string) => parseDay(day).getDate()

export function MealsPage({ householdId }: ModuleProps) {
  const { session } = useHome()
  const m = useMeals(householdId, session?.user.id ?? null)
  const today = isoDay(new Date())
  const [monday, setMonday] = useState(() => isoDay(mondayOf(new Date())))
  const [sheet, setSheet] = useState<SheetState>(null)
  const [busy, setBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** "Fortryd" for the last removal (puts the dish back on its day). */
  const [undo, setUndo] = useState<(() => void) | null>(null)

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => {
      setNotice(null)
      setUndo(null)
    }, 5000)
    return () => window.clearTimeout(t)
  }, [notice])

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoDay(addDays(parseDay(monday), i))), [monday])
  const dishById = useMemo(() => new Map(m.dishes.map((d) => [d.id, d])), [m.dishes])
  const planByDay = useMemo(() => new Map(m.plan.map((p) => [p.day, p])), [m.plan])
  const thisWeek = monday === isoDay(mondayOf(new Date()))
  const weekLabel = `Uge ${isoWeek(parseDay(monday))}`
  const range = `${dateNum(days[0])}. ${parseDay(days[0]).toLocaleDateString('da-DK', { month: 'short' })} – ${dateNum(days[6])}. ${parseDay(days[6]).toLocaleDateString('da-DK', { month: 'short' })}`

  const plan = async (day: string, dish: Pick<Dish, 'id' | 'name'>) => {
    setSheet(null)
    const res = await m.planDish(day, dish)
    setUndo(null)
    if ('error' in res) setNotice(res.error)
    else if (res.added || res.updated)
      setNotice(`${dish.name}: ${res.added + res.updated} ${res.added + res.updated === 1 ? 'vare' : 'varer'} på indkøbslisten`)
    else setNotice(`${dish.name} er planlagt`)
  }

  const saveFromEditor = async (state: Extract<SheetState, { kind: 'edit' }>, input: { name: string; ingredients: Ingredient[] }) => {
    setBusy(true)
    setEditError(null)
    const res = await m.saveDish({ id: state.dishId ?? undefined, ...input })
    setBusy(false)
    if ('error' in res) {
      setEditError(res.error)
      return
    }
    if (state.day) {
      await plan(state.day, { id: res.id, name: input.name.trim() })
    } else {
      setSheet(null)
    }
  }

  const editing = sheet?.kind === 'edit' ? sheet : null
  const editingDish = editing?.dishId ? (dishById.get(editing.dishId) ?? null) : null
  const dayPlan = sheet && sheet.kind !== 'edit' ? planByDay.get(sheet.day) : undefined
  const dayDish = dayPlan ? (dishById.get(dayPlan.dish_id) ?? null) : null

  return (
    <>
      <main className="meals-page">
        <div className="meals-week">
          <IconButton label="Forrige uge" onClick={() => setMonday(isoDay(addDays(parseDay(monday), -7)))}>
            <Icon name="chevron-left" size={20} />
          </IconButton>
          <button type="button" className="meals-week__label" onClick={() => setMonday(isoDay(mondayOf(new Date())))} disabled={thisWeek}>
            <span>{thisWeek ? 'Denne uge' : weekLabel}</span>
            <span className="meals-week__range">
              {thisWeek ? `${weekLabel}, ` : ''}
              {range}
            </span>
          </button>
          <IconButton label="Næste uge" onClick={() => setMonday(isoDay(addDays(parseDay(monday), 7)))}>
            <Icon name="chevron-right" size={20} />
          </IconButton>
        </div>

        <ul className="meals-days">
          {days.map((day) => {
            const p = planByDay.get(day)
            const dish = p ? dishById.get(p.dish_id) : undefined
            return (
              <li key={day}>
                <button
                  type="button"
                  className={`meals-day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}`}
                  onClick={() => setSheet(dish ? { kind: 'day', day } : { kind: 'pick', day })}
                >
                  <span className="meals-day__date">
                    <span>{shortDay(day)}</span>
                    <b>{dateNum(day)}</b>
                  </span>
                  {dish ? (
                    <span className="meals-day__dish">{dish.name}</span>
                  ) : (
                    <span className="meals-day__empty">
                      <Icon name="plus" size={16} strokeWidth={2.2} />
                      Tilføj ret
                    </span>
                  )}
                  {dish && (
                    <span className="meals-chevron">
                      <Icon name="chevron-right" size={16} strokeWidth={2} />
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>

        <section className="meals-section">
          <div className="meals-section__head">
            <h3>Jeres retter</h3>
            <Button variant="ghost" onClick={() => setSheet({ kind: 'edit', day: null, dishId: null, name: '' })}>
              <Icon name="plus" size={16} strokeWidth={2.2} />
              Ny ret
            </Button>
          </div>
          {m.loaded && m.dishes.length === 0 ? (
            <EmptyState icon="basket" title="Ingen retter endnu">
              Tryk på en dag for at planlægge aftensmaden. Retten bliver gemt til næste gang.
            </EmptyState>
          ) : (
            <ul className="meals-list">
              {[...m.dishes]
                .sort((a, b) => a.name.localeCompare(b.name, 'da'))
                .map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className="meals-row"
                      onClick={() => setSheet({ kind: 'edit', day: null, dishId: d.id, name: d.name })}
                    >
                      <span className="meals-row__text">
                        <span>{d.name}</span>
                        <span className="meals-row__meta">
                          {d.ingredients.length} {d.ingredients.length === 1 ? 'ingrediens' : 'ingredienser'}
                        </span>
                      </span>
                      <span className="meals-chevron">
                        <Icon name="chevron-right" size={16} strokeWidth={2} />
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </main>

      {notice && !sheet && (
        <Toast
          message={notice}
          actionLabel={undo ? 'Fortryd' : undefined}
          onAction={
            undo
              ? () => {
                  undo()
                  setUndo(null)
                }
              : undefined
          }
        />
      )}

      {sheet?.kind === 'pick' && (
        <DishPickerSheet
          title={dayTitle(sheet.day)}
          dishes={m.dishes}
          currentDishId={dayPlan?.dish_id ?? null}
          onPick={(dish) => void plan(sheet.day, dish)}
          onNew={(name) => {
            setEditError(null)
            setSheet({ kind: 'edit', day: sheet.day, dishId: null, name })
          }}
          onClose={() => setSheet(null)}
        />
      )}

      {sheet?.kind === 'day' && dayDish && (
        <DaySheet
          title={dayTitle(sheet.day)}
          dish={dayDish}
          onChange={() => setSheet({ kind: 'pick', day: sheet.day })}
          onEdit={() => {
            setEditError(null)
            setSheet({ kind: 'edit', day: null, dishId: dayDish.id, name: dayDish.name })
          }}
          onRemove={() => {
            const day = sheet.day
            const dish = dayDish
            setSheet(null)
            void m.unplan(day).then((err) => {
              setUndo(err ? null : () => () => void plan(day, dish))
              setNotice(err ?? `${dish.name} er fjernet`)
            })
          }}
          onClose={() => setSheet(null)}
        />
      )}

      {editing && (
        <DishEditorSheet
          key={editing.dishId ?? `new-${editing.name}`}
          dish={editingDish}
          initialName={editing.name}
          planFor={editing.day ? shortDay(editing.day) : null}
          busy={busy}
          error={editError}
          onSave={(input) => void saveFromEditor(editing, input)}
          onDelete={
            editingDish
              ? () => {
                  setSheet(null)
                  void m.deleteDish(editingDish.id).then((err) => err && setNotice(err))
                }
              : undefined
          }
          onClose={() => setSheet(null)}
        />
      )}
    </>
  )
}
