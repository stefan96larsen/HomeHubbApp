import { useCallback, useEffect, useRef, useState } from 'react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { guessCategory } from '../../core/categorize'
import { hasUnsavedListChanges, refreshListCache } from '../../core/listCache'
import { onRefresh } from '../../core/refresh'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import type { Category, HistoryEntry } from '../../core/types'
import { nameKey } from '../../core/amount'
import { addDish, diffList, liveKeys, MAX_QUANTITY, removeDish, type Contribution, type ListRow } from './plan'
import type { Dish, DishInput, PlanRow } from './types'

const DISH_COLUMNS =
  'id, household_id, name, use_count, servings, source_url, steps, ingredients:meals_ingredients(id, position, name, quantity, note)'
const PLAN_COLUMNS = 'id, household_id, day, dish_id, contributions'
/** Another phone changed the list or plan between our read and our write: read again and retry. */
const CONFLICT = '40001'
/** Lost a lock race with another transaction: also safe to retry. */
const DEADLOCK = '40P01'
const ATTEMPTS = 3

const capitalise = (s: string) => {
  const t = s.trim()
  return t.charAt(0).toLocaleUpperCase('da') + t.slice(1)
}
const sortIngredients = (d: Dish): Dish => ({ ...d, ingredients: [...d.ingredients].sort((a, b) => a.position - b.position) })
const withRecipeDefaults = (d: Dish): Dish => ({
  ...d,
  servings: d.servings ?? null,
  source_url: d.source_url ?? null,
  steps: d.steps ?? [],
})
const decisionsOf = (rows: { name_key: string; at_home: boolean }[]) => Object.fromEntries(rows.map((r) => [r.name_key, r.at_home]))
const othersThan = (plans: PlanRow[], skip: Set<string>): Contribution[] =>
  plans.filter((p) => !skip.has(p.id)).flatMap((p) => p.contributions)

/** What a change did to the shopping list, for the toast. */
export type PlanResult = { added: number; updated: number; removed: number } | { error: string }
/** What setListItems did: the ingredient keys on the list before (for "Fortryd") and after. */
export type ListResult = { before: string[]; after: string[] } | { error: string }
/** Unbought list rows a meal plan added to (enough to tell which of a plan's ingredients are still on the list). */
type MealRow = Pick<ListRow, 'id' | 'name' | 'meal_tag'>

type Snapshot = { list: ListRow[]; plans: PlanRow[] }
/** A change to the plan and the shopping list it leads to. */
interface Built {
  /** Plans to remove (checked against the contributions we read). */
  remove: PlanRow[]
  /** Plan to add, with what it contributed to the list. */
  add?: { day: string; dish_id: string; contributions: Contribution[] }
  deleteDish?: string
  /** The unbought list afterwards. */
  list: ListRow[]
  /** Category for each new row. */
  categories?: Map<string, string | null>
}

/**
 * The meal plan. Viewing works offline from a cached copy; changing the plan
 * needs internet because it changes the shared shopping list at the same time.
 * Each change reads the current list and plans, works out the new list (plan.ts)
 * and writes the difference in one transaction (public.meals_apply), checked
 * against what was read; if another phone got there first it reads again.
 */
export function useMeals(householdId: string, userId: string | null) {
  // Dishes cached by an older app version have no servings/steps/link yet.
  const [dishes, setDishes] = useState<Dish[]>(() => load<Dish[]>(`dishes:${householdId}`, []).map(withRecipeDefaults))
  const [plan, setPlan] = useState<PlanRow[]>(() => load(`plan:${householdId}`, []))
  // Ids we show, for matching unfiltered realtime deletes.
  const dishIdsRef = useRef<Set<string>>(new Set())
  const planIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    dishIdsRef.current = new Set(dishes.map((d) => d.id))
    planIdsRef.current = new Set(plan.map((p) => p.id))
  }, [dishes, plan])
  const [loaded, setLoaded] = useState(() => load<Dish[] | null>(`dishes:${householdId}`, null) !== null)
  /**
   * "Har vi" decisions per ingredient (name key -> at home?). true = always at home, skipped when a
   * dish is planned; false = the family said no, so the recipe reader's suggestion doesn't apply.
   */
  const [staples, setStaples] = useState<Record<string, boolean>>(() => load(`staples:${householdId}`, {}))
  /** Unbought rows that carry a meal tag: what the plans still have on the list. */
  const [mealRows, setMealRows] = useState<MealRow[]>(() => load(`meal-rows:${householdId}`, []))
  const mealRowIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    mealRowIdsRef.current = new Set(mealRows.map((r) => r.id))
  }, [mealRows])

  useEffect(() => save(`dishes:${householdId}`, dishes), [householdId, dishes])
  useEffect(() => save(`plan:${householdId}`, plan), [householdId, plan])
  useEffect(() => save(`staples:${householdId}`, staples), [householdId, staples])
  useEffect(() => save(`meal-rows:${householdId}`, mealRows), [householdId, mealRows])

  const fetchMealRows = useCallback(async () => {
    const { data, error } = await supabase
      .from('shopping_items')
      .select('id, name, meal_tag')
      .eq('household_id', householdId)
      .eq('checked', false)
      .not('meal_tag', 'is', null)
    if (error) console.warn('Could not load what the plans have on the list', error)
    else setMealRows(data)
  }, [householdId])

  const fetchAll = useCallback(async () => {
    // All plans: one small row per day, so years of dinners are still a tiny fetch.
    const [d, p, st] = await Promise.all([
      supabase.from('meals_dishes').select(DISH_COLUMNS).eq('household_id', householdId).order('name'),
      supabase.from('meals_plan').select(PLAN_COLUMNS).eq('household_id', householdId),
      supabase.from('meals_staples').select('name_key, at_home').eq('household_id', householdId),
    ])
    if (st.error) console.warn('Could not load "har vi"', st.error)
    else setStaples(decisionsOf(st.data))
    if (d.error) console.warn('Could not load dishes', d.error)
    else {
      setDishes((d.data as unknown as Dish[]).map((x) => sortIngredients(withRecipeDefaults(x))))
      setLoaded(true)
    }
    if (p.error) console.warn('Could not load the meal plan', p.error)
    else setPlan(p.data)
    await fetchMealRows()
  }, [householdId, fetchMealRows])

  useEffect(() => {
    let timer = 0
    const listSoon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void fetchMealRows(), 800)
    }
    const channel = supabase
      .channel(`meals:${householdId}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meals_plan', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meals_dishes', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll() // a dish saved on another phone (meals_save_dish always touches the dish row)
      })
      // Realtime can't filter deletes by household: reload when a dish or plan we have is deleted.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'meals_dishes' }, (p) => {
        if (dishIdsRef.current.has((p.old as { id?: string }).id ?? '')) void fetchAll()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'meals_plan' }, (p) => {
        if (planIdsRef.current.has((p.old as { id?: string }).id ?? '')) void fetchAll()
      })
      // Bought, deleted or renamed on the list: which ingredients are "on the list" changes (a burst while shopping: wait a moment).
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_items', filter: `household_id=eq.${householdId}` }, () =>
        listSoon(),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shopping_items' }, (p) => {
        if (mealRowIdsRef.current.has((p.old as { id?: string }).id ?? '')) listSoon()
      })
      .subscribe((status) => {
        // Runs on first connect and after every reconnect, when events may have been missed.
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) void fetchAll()
      })
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchAll()
    }
    document.addEventListener('visibilitychange', onVisible)
    const offRefresh = onRefresh(fetchAll) // pull down to refresh
    return () => {
      window.clearTimeout(timer)
      offRefresh()
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId, fetchAll, fetchMealRows])

  const fail = useCallback(
    async (message: string) => {
      await fetchAll()
      return navigator.onLine ? message : 'Du er offline. Prøv igen, når du har forbindelse.'
    },
    [fetchAll],
  )

  /** The unbought list and every plan, as they are right now. */
  const snapshot = useCallback(async (): Promise<Snapshot | { error: string }> => {
    const [items, plans] = await Promise.all([
      supabase
        .from('shopping_items')
        .select('id, name, quantity, note, from_meal, meal_tag')
        .eq('household_id', householdId)
        .eq('checked', false),
      supabase.from('meals_plan').select(PLAN_COLUMNS).eq('household_id', householdId),
    ])
    if (items.error) return { error: items.error.message }
    if (plans.error) return { error: plans.error.message }
    return { list: items.data, plans: plans.data as unknown as PlanRow[] }
  }, [householdId])

  /** Work out a change from a fresh snapshot and write it in one transaction; retried on a conflict. */
  const apply = useCallback(
    async (build: (s: Snapshot) => Built | { error: string } | Promise<Built | { error: string }>): Promise<PlanResult> => {
      if (!navigator.onLine) return { error: 'Det kræver internet at ændre madplanen.' }
      // The list must match the server before we merge into it, or a queued change would be lost.
      if (hasUnsavedListChanges(householdId))
        return { error: 'Indkøbslisten har ændringer, der ikke er gemt endnu. Åbn Indkøb et øjeblik, og prøv igen.' }
      for (let attempt = 1; ; attempt++) {
        const snap = await snapshot()
        if ('error' in snap) return { error: await fail(snap.error) }
        const built = await build(snap)
        if ('error' in built) return { error: await fail(built.error) }
        const diff = diffList(snap.list, built.list)
        const tooLong = [...diff.inserts, ...diff.updates.map((u) => ({ ...u.set, name: u.expect.name }))].find(
          (r) => (r.quantity?.length ?? 0) > MAX_QUANTITY,
        )
        if (tooLong) return { error: `Mængden af ${tooLong.name} bliver for lang til listen. Ret den på indkøbslisten, og prøv igen.` }
        const { error } = await supabase.rpc('meals_apply', {
          p_household: householdId,
          p_ops: {
            plan_deletes: built.remove.map((p) => ({ id: p.id, contributions: p.contributions })),
            item_deletes: diff.deletes,
            item_updates: diff.updates,
            item_inserts: diff.inserts.map((r) => ({
              id: r.id,
              name: r.name,
              quantity: r.quantity,
              note: r.note,
              category_id: built.categories?.get(r.id) ?? null,
              meal_tag: r.meal_tag,
            })),
            ...(built.add ? { plan_insert: built.add } : {}),
            ...(built.deleteDish ? { dish_delete: built.deleteDish } : {}),
          },
        })
        if ((error?.code === CONFLICT || error?.code === DEADLOCK) && attempt < ATTEMPTS) continue
        if (error) {
          const message =
            error.code === '23505'
              ? 'Dagen har allerede en ret. Træk ned for at hente den nyeste plan.'
              : error.code === CONFLICT
                ? 'Listen blev ændret imens. Prøv igen.'
                : error.message
          return { error: await fail(message) }
        }
        // Keep the shopping list's offline copy current too (Indkøb isn't mounted right now).
        await Promise.all([fetchAll(), refreshListCache(householdId)])
        return { added: diff.inserts.length, updated: diff.updates.length, removed: diff.deletes.length }
      }
    },
    [householdId, snapshot, fail, fetchAll],
  )

  /**
   * Create or update a dish with its ingredients, servings, steps, link and the "Har vi" choices made
   * in the editor, in one transaction. Returns the dish id, or an error message.
   */
  const saveDish = useCallback(
    async (
      input: DishInput,
      homeChoices: Record<string, boolean> = {},
      homeSuggested: string[] = [],
    ): Promise<{ id: string } | { error: string }> => {
      const name = capitalise(input.name).slice(0, 80)
      if (!name) return { error: 'Giv retten et navn.' }
      const id = input.id ?? crypto.randomUUID()
      const steps = input.steps
        .map((t) => t.trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 15)
      const choices = Object.entries(homeChoices)
        .map(([k, at_home]) => ({ name_key: nameKey(k), at_home, suggested: false }))
        .filter((c) => c.name_key)
      // Suggestions only fill gaps; the database keeps any decision that exists by then.
      const suggestions = homeSuggested.map((k) => ({ name_key: nameKey(k), at_home: true, suggested: true })).filter((c) => c.name_key)
      const { error } = await supabase.rpc('meals_save_dish', {
        p_household: householdId,
        p_id: id,
        p_name: name,
        p_ingredients: input.ingredients.map((ing) => ({
          name: capitalise(ing.name).slice(0, 120),
          quantity: ing.quantity,
          note: ing.note,
        })),
        p_servings: input.servings !== null && input.servings >= 1 && input.servings <= 50 ? Math.round(input.servings) : null,
        p_source_url: input.source_url && /^https?:\/\//.test(input.source_url) ? input.source_url.slice(0, 500) : null,
        p_steps: steps,
        p_staples: [...choices, ...suggestions],
      })
      if (error) return { error: await fail(error.code === '23505' ? `Der findes allerede en ret, der hedder ${name}.` : error.message) }
      setStaples((cur) => ({
        ...Object.fromEntries(suggestions.map((c) => [c.name_key, true])),
        ...cur,
        ...Object.fromEntries(choices.map((c) => [c.name_key, c.at_home])),
      }))
      await fetchAll()
      return { id }
    },
    [householdId, fail, fetchAll],
  )

  /** Take a day's dish off the plan, and its share of the unbought list with it. */
  const unplan = useCallback(
    async (day: string): Promise<string | null> => {
      const res = await apply(({ list, plans }) => {
        const row = plans.find((p) => p.day === day)
        if (!row) return { remove: [], list }
        return { remove: [row], list: removeDish(list, row.contributions, othersThan(plans, new Set([row.id]))) }
      })
      return 'error' in res ? res.error : null
    },
    [apply],
  )

  /** Delete a dish; every day that has it is taken off the plan (and its unbought share off the list) first. */
  const deleteDish = useCallback(
    async (id: string): Promise<string | null> => {
      const res = await apply(({ list, plans }) => {
        const going = plans.filter((p) => p.dish_id === id)
        // One plan at a time: those not removed yet still count as "others" until their turn.
        const removed = new Set<string>()
        let rows = list
        for (const p of going) {
          removed.add(p.id)
          rows = removeDish(rows, p.contributions, othersThan(plans, removed))
        }
        return { remove: going, deleteDish: id, list: rows }
      })
      return 'error' in res ? res.error : null
    },
    [apply],
  )

  /**
   * Put a dish on a day (replacing what was there). Nothing goes on the shopping list yet: the family picks
   * what they're missing with setListItems. A replaced dish's unbought share is taken off the list.
   */
  const planDish = useCallback(
    async (day: string, dish: Pick<Dish, 'id'>): Promise<PlanResult> => {
      if (!userId) return { error: 'Log ind igen.' }
      return apply(async ({ list, plans }) => {
        const existing = plans.find((p) => p.day === day)
        if (existing?.dish_id === dish.id) return { remove: [], list } // already planned: keep its list items
        const fresh = await supabase.from('meals_dishes').select('id').eq('id', dish.id).single()
        if (fresh.error) return { error: fresh.error.code === 'PGRST116' ? 'Retten findes ikke længere.' : fresh.error.message }
        const others = othersThan(plans, new Set(existing ? [existing.id] : []))
        return {
          remove: existing ? [existing] : [],
          add: { day, dish_id: dish.id, contributions: [] },
          list: existing ? removeDish(list, existing.contributions, others) : list,
        }
      })
    },
    [userId, apply],
  )

  /**
   * Make the day's dish own exactly these ingredients (name keys) on the shopping list: adds the new ones,
   * takes back the unbought share of the ones left out. An empty list takes it all off again.
   */
  const setListItems = useCallback(
    async (day: string, dishId: string, keys: string[], expect?: string[]): Promise<ListResult> => {
      if (!userId) return { error: 'Log ind igen.' }
      let before: string[] = []
      let after: string[] = []
      const res = await apply(async ({ list, plans }) => {
        const existing = plans.find((p) => p.day === day)
        if (!existing || existing.dish_id !== dishId) return { error: 'Dagens ret blev ændret imens. Prøv igen.' }
        before = liveKeys(existing.contributions, list)
        // "Fortryd": only if nobody changed the day's items since (or it would undo their change too).
        if (expect && (expect.length !== before.length || expect.some((k) => !before.includes(k))))
          return { error: 'Varerne blev ændret på en anden telefon imens.' }
        // The recipe as it is now (someone may have edited it on another phone).
        const [fresh, cats, hist] = await Promise.all([
          supabase.from('meals_dishes').select(DISH_COLUMNS).eq('id', dishId).single(),
          supabase.from('categories').select('id, household_id, name, emoji, sort_order').eq('household_id', householdId),
          supabase
            .from('item_history')
            .select('household_id, name_key, name, category_id, use_count, last_used_at')
            .eq('household_id', householdId)
            .limit(500),
        ])
        if (fresh.error) return { error: fresh.error.code === 'PGRST116' ? 'Retten findes ikke længere.' : fresh.error.message }
        const current = sortIngredients(fresh.data)
        const categories: Category[] = cats.error ? [] : cats.data
        const history: HistoryEntry[] = hist.error ? [] : hist.data

        const others = othersThan(plans, new Set([existing.id]))
        const cleared = removeDish(list, existing.contributions, others)
        const wanted = new Set(keys)
        const recipe = current.ingredients.filter((i) => wanted.has(nameKey(i.name))).map((i) => ({ ...i, name: capitalise(i.name) }))
        const added = addDish(cleared, recipe, current.name, others, () => crypto.randomUUID())
        after = [...new Set(added.contributions.map((c) => c.key))]
        const known = new Set(list.map((r) => r.id))
        const guessed = new Map(added.list.filter((r) => !known.has(r.id)).map((r) => [r.id, guessCategory(r.name, categories, history)]))
        return {
          remove: [existing],
          add: { day, dish_id: existing.dish_id, contributions: added.contributions },
          list: added.list,
          categories: guessed,
        }
      })
      return 'error' in res ? res : { before, after }
    },
    [householdId, userId, apply],
  )

  /** Which of a plan's ingredients (name keys) are on the list right now. */
  const onList = useCallback((p: PlanRow) => liveKeys(p.contributions, mealRows), [mealRows])

  return { loaded, dishes, plan, staples, saveDish, deleteDish, planDish, setListItems, onList, unplan, refresh: fetchAll }
}
