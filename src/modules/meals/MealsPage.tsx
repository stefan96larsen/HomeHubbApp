import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, isoDay, isoWeek, mondayOf, parseDay } from '../../core/dates'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { Button, EmptyState, Icon, IconButton, Pot, Toast, usePageActive } from '../../ui'
import { CookingView } from './CookingView'
import { DaySheet } from './DaySheet'
import { DishEditorSheet, type EditorSave } from './DishEditorSheet'
import { DishPickerSheet } from './DishPickerSheet'
import type { Dish } from './types'
import { useMeals } from './useMeals'
import { capitalize } from '../../core/text'

type SheetState =
  | { kind: 'pick'; day: string }
  /** `pick`: open straight in "pick what you're missing" (from the toast after planning). */
  | { kind: 'day'; day: string; pick?: boolean }
  | {
      kind: 'edit'
      day: string | null
      dishId: string | null
      name: string
      /** The dish as it was when the editor opened: keeps the editor intact if another phone deletes it. */
      snapshot: Dish | null
      /** Id for a new dish, fixed for this editor: a retry after a lost reply updates instead of failing as a duplicate. */
      newId: string
      /** The dish was deleted elsewhere and the user has been told; the next Gem saves it as new. */
      goneConfirmed?: boolean
    }
  | null

const dayTitle = (day: string) => {
  const t = parseDay(day).toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })
  return capitalize(t)
}
const shortDay = (day: string) => parseDay(day).toLocaleDateString('da-DK', { weekday: 'short' }).replace('.', '')
const weekday = (day: string) => parseDay(day).toLocaleDateString('da-DK', { weekday: 'long' })
const editSheet = (day: string | null, dish: Dish | null, name = dish?.name ?? ''): SheetState => ({
  kind: 'edit',
  day,
  dishId: dish?.id ?? null,
  name,
  snapshot: dish,
  newId: crypto.randomUUID(),
})
const dateNum = (day: string) => parseDay(day).getDate()
const varer = (n: number) => `${n} ${n === 1 ? 'vare' : 'varer'}`

/** A short message, optionally with one action (e.g. "Fortryd"). */
type Notice = { message: string; actionLabel?: string; onAction?: () => void }

export function MealsPage({ householdId }: ModuleProps) {
  const { session } = useHome()
  const m = useMeals(householdId, session?.user.id ?? null)
  const [today, setToday] = useState(() => isoDay(new Date()))
  const [monday, setMonday] = useState(() => isoDay(mondayOf(new Date())))
  // Left open over midnight (or Sunday into Monday): move "today", and the week if it was the current one.
  const todayRef = useRef(today)
  useEffect(() => {
    const rollover = () => {
      const now = isoDay(new Date())
      if (now === todayRef.current) return
      const oldMonday = isoDay(mondayOf(parseDay(todayRef.current)))
      todayRef.current = now
      setToday(now)
      setMonday((m) => (m === oldMonday ? isoDay(mondayOf(new Date())) : m))
    }
    // On screen at midnight: a timer to just after it. Back from the background: check on wake.
    let timer = 0
    const schedule = () => {
      const next = new Date()
      next.setHours(24, 0, 5, 0)
      timer = window.setTimeout(() => {
        rollover()
        schedule()
      }, next.getTime() - Date.now())
    }
    schedule()
    const onVisible = () => document.visibilityState === 'visible' && rollover()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  /** Days being planned or cleared right now: shown as busy and not tappable, so nothing is sent twice. */
  const [pending, setPending] = useState<ReadonlyMap<string, string | null>>(() => new Map())
  const mark = (day: string, label: string | null | undefined) =>
    setPending((p) => {
      const next = new Map(p)
      if (label === undefined) next.delete(day)
      else next.set(day, label)
      return next
    })
  const [sheet, setSheet] = useState<SheetState>(null)
  /** Dish shown in cooking mode (over the day sheet, which is still there when you close it). */
  const [cookingId, setCookingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [notice, setNoticeState] = useState<Notice | null>(null)
  const setNotice = (n: Notice | string | null) => setNoticeState(typeof n === 'string' ? { message: n } : n)
  // The message's clock runs only while this page is on screen (SwipePages), so it waits to be read.
  const active = usePageActive()
  useEffect(() => {
    if (!notice || !active) return
    // A message with an action stays a little longer, so there's time to tap it.
    const t = window.setTimeout(() => setNoticeState(null), notice.onAction ? 6000 : 4000)
    return () => window.clearTimeout(t)
  }, [notice, active])

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoDay(addDays(parseDay(monday), i))), [monday])
  const dishById = useMemo(() => new Map(m.dishes.map((d) => [d.id, d])), [m.dishes])
  const planByDay = useMemo(() => new Map(m.plan.map((p) => [p.day, p])), [m.plan])
  const thisWeek = monday === isoDay(mondayOf(parseDay(today)))
  const weekLabel = `Uge ${isoWeek(parseDay(monday))}`
  const range = `${dateNum(days[0])}. ${parseDay(days[0]).toLocaleDateString('da-DK', { month: 'short' })} – ${dateNum(days[6])}. ${parseDay(days[6]).toLocaleDateString('da-DK', { month: 'short' })}`

  const plan = async (day: string, dish: Pick<Dish, 'id' | 'name'>) => {
    setSheet(null)
    if (pending.has(day)) return
    mark(day, dish.name)
    const res = await m.planDish(day, dish).finally(() => mark(day, undefined))
    if ('error' in res) setNotice(res.error)
    else {
      const message =
        res.removed || res.updated ? `${dish.name} er planlagt. Den gamle rets varer er taget af listen.` : `${dish.name} er planlagt`
      // Straight on to "what are we missing?" (not for a dish without ingredients).
      const noIngredients = dishById.get(dish.id)?.ingredients.length === 0
      setNotice(
        noIngredients
          ? message
          : {
              message,
              actionLabel: 'Vælg varer',
              onAction: () => {
                setNoticeState(null)
                setSheet({ kind: 'day', day, pick: true })
              },
            },
      )
    }
  }

  /**
   * Put exactly these ingredients of the day's dish on the shopping list (none: take them off), with "Fortryd".
   * `expect`: only if the day's items are still these (an undo must not undo another phone's change too).
   */
  const setList = async (day: string, dish: Pick<Dish, 'id' | 'name'>, keys: string[], expect?: string[]) => {
    setSheet(null)
    if (pending.has(day)) return
    mark(day, dish.name)
    const res = await m.setListItems(day, dish.id, keys, expect).finally(() => mark(day, undefined))
    if ('error' in res) {
      setNotice(res.error)
      return
    }
    setNotice({
      message: res.after.length
        ? `${dish.name}: ${varer(res.after.length)} på indkøbslisten`
        : res.before.length
          ? `${dish.name}: varerne er taget af listen`
          : `${dish.name}: ingen varer på listen`,
      actionLabel: 'Fortryd',
      onAction: () => {
        setNoticeState(null)
        void setList(day, dish, res.before, res.after)
      },
    })
  }

  const saveFromEditor = async (state: Extract<SheetState, { kind: 'edit' }>, input: EditorSave) => {
    setBusy(true)
    setEditError(null)
    // Deleted on another phone while open: say so once; the next Gem saves it as a new dish.
    const gone = state.dishId !== null && !dishById.has(state.dishId)
    if (gone && !state.goneConfirmed) {
      setBusy(false)
      setEditError('Retten er slettet på en anden telefon. Tryk Gem igen for at gemme den som en ny ret.')
      setSheet({ ...state, goneConfirmed: true })
      return
    }
    const { homeChoices, homeSuggested, ...dishInput } = input
    const id = state.dishId && !gone ? state.dishId : state.newId
    const res = await m.saveDish({ ...dishInput, id }, homeChoices, homeSuggested)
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
  const editingDish = editing?.dishId ? (dishById.get(editing.dishId) ?? editing.snapshot) : null
  const dayPlan = sheet && sheet.kind !== 'edit' ? planByDay.get(sheet.day) : undefined
  const dayDish = dayPlan ? (dishById.get(dayPlan.dish_id) ?? null) : null
  const { onList } = m
  const dayOnList = useMemo(() => new Set(dayPlan ? onList(dayPlan) : []), [dayPlan, onList])
  const cookingDish = cookingId ? (dishById.get(cookingId) ?? null) : null
  // The day's plan was removed on another phone while its sheet was open: close it.
  const dayGone = sheet?.kind === 'day' && !dayDish && m.loaded
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (dayGone) setSheet(null)
  }, [dayGone])

  // "I aften": today's dinner with a shortcut to cooking mode, or a nudge to pick one (always today, whatever week is shown).
  const tonightPlan = planByDay.get(today)
  const tonight = tonightPlan ? (dishById.get(tonightPlan.dish_id) ?? null) : null
  const tonightBusy = pending.has(today)

  return (
    <>
      <main className="meals-page">
        {m.loaded && (
          <section className="meals-tonight" aria-label="I aften">
            <Pot size={64} />
            <div className="meals-tonight__text">
              <p className="meals-tonight__label">I aften</p>
              <p className="meals-tonight__dish">
                {tonightBusy ? (pending.get(today) ?? 'Fjerner…') : tonight ? tonight.name : 'Hvad skal I have?'}
              </p>
              {tonight && !tonightBusy && (
                <p className="muted small">
                  {tonight.servings ? `Til ${tonight.servings} · ` : ''}
                  {tonight.ingredients.length} {tonight.ingredients.length === 1 ? 'ingrediens' : 'ingredienser'}
                </p>
              )}
            </div>
            <div className="meals-tonight__action">
              {tonight ? (
                <Button variant="primary" wide disabled={tonightBusy} onClick={() => setCookingId(tonight.id)}>
                  <Icon name="pot" size={20} />
                  Lav mad
                </Button>
              ) : (
                <Button wide disabled={tonightBusy} onClick={() => setSheet({ kind: 'pick', day: today })}>
                  Vælg ret
                </Button>
              )}
            </div>
          </section>
        )}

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
            const busyDay = pending.has(day)
            const listed = p ? m.onList(p).length : 0
            return (
              <li key={day}>
                <button
                  type="button"
                  className={`meals-day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}${busyDay ? ' is-busy' : ''}`}
                  disabled={busyDay}
                  aria-busy={busyDay}
                  onClick={() => setSheet(dish ? { kind: 'day', day } : { kind: 'pick', day })}
                >
                  <span className="meals-day__date">
                    <span>{shortDay(day)}</span>
                    <b>{dateNum(day)}</b>
                  </span>
                  {busyDay ? (
                    <span className="meals-day__dish">{pending.get(day) ?? 'Fjerner…'}</span>
                  ) : dish ? (
                    <span className="meals-day__dish">{dish.name}</span>
                  ) : (
                    <span className="meals-day__empty">
                      <Icon name="plus" size={16} strokeWidth={2.2} />
                      Tilføj ret
                    </span>
                  )}
                  {dish && !busyDay && listed > 0 && (
                    <span className="meals-day__onlist" title={`${varer(listed)} på indkøbslisten`}>
                      <Icon name="basket" size={16} />
                      <span className="sr-only">, {varer(listed)} på indkøbslisten</span>
                    </span>
                  )}
                  {dish && !busyDay && (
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
            <Button variant="ghost" onClick={() => setSheet(editSheet(null, null))}>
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
                    <button type="button" className="meals-row" onClick={() => setSheet(editSheet(null, d))}>
                      <span className="meals-row__text">
                        <span>{d.name}</span>
                        <span className="meals-row__meta">
                          {d.servings ? `Til ${d.servings} · ` : ''}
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

      {notice && <Toast message={notice.message} actionLabel={notice.actionLabel} onAction={notice.onAction} />}

      {sheet?.kind === 'pick' && (
        <DishPickerSheet
          title={dayTitle(sheet.day)}
          dishes={m.dishes}
          currentDishId={dayPlan?.dish_id ?? null}
          onPick={(dish) => void plan(sheet.day, dish)}
          onNew={(name) => {
            setEditError(null)
            setSheet(editSheet(sheet.day, null, name))
          }}
          onClose={() => setSheet(null)}
        />
      )}

      {sheet?.kind === 'day' && dayDish && (
        <DaySheet
          // A new day or dish (changed on another phone) starts fresh: no ticks carried over.
          key={`${sheet.day}:${dayDish.id}`}
          title={dayTitle(sheet.day)}
          dish={dayDish}
          staples={m.staples}
          onList={dayOnList}
          startPicking={sheet.pick}
          onSetList={(keys) => void setList(sheet.day, dayDish, keys)}
          onChange={() => setSheet({ kind: 'pick', day: sheet.day })}
          onEdit={() => {
            setEditError(null)
            setSheet(editSheet(null, dayDish))
          }}
          onRemove={() => {
            const day = sheet.day
            const dish = dayDish
            setSheet(null)
            if (pending.has(day)) return
            mark(day, null)
            void m
              .unplan(day)
              .then((err) => setNotice(err ?? `${dish.name} er fjernet`))
              .finally(() => mark(day, undefined))
          }}
          onCook={() => setCookingId(dayDish.id)}
          onClose={() => setSheet(null)}
        />
      )}

      {cookingDish && <CookingView dish={cookingDish} onClose={() => setCookingId(null)} />}

      {editing && (
        <DishEditorSheet
          key={editing.dishId ?? editing.newId}
          dish={editingDish}
          staples={m.staples}
          initialName={editing.name}
          planFor={editing.day ? weekday(editing.day) : null}
          busy={busy}
          error={editError}
          onSave={(input) => void saveFromEditor(editing, input)}
          onDelete={
            editingDish && editing.dishId && dishById.has(editing.dishId)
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
