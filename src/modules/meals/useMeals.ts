import { useCallback, useEffect, useState } from 'react'
import { guessCategory } from '../../core/categorize'
import { addDays, isoDay } from '../../core/dates'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import type { Category, HistoryEntry } from '../../core/types'
import { planIngredients, type Ingredient } from './plan'
import type { Dish, PlanRow } from './types'

const DISH_COLUMNS = 'id, household_id, name, use_count, ingredients:meals_ingredients(id, position, name, quantity, note)'

const capitalise = (s: string) => {
  const t = s.trim()
  return t.charAt(0).toLocaleUpperCase('da') + t.slice(1)
}

/** What planning did, for the toast. */
export type PlanResult = { added: number; updated: number } | { error: string }

/**
 * The meal plan. Viewing works offline from a cached copy; planning needs
 * internet because it writes to the shared shopping list at the same moment.
 * Every write is awaited and its error reported; a refetch repairs the view.
 */
export function useMeals(householdId: string, userId: string | null) {
  const [dishes, setDishes] = useState<Dish[]>(() => load(`dishes:${householdId}`, []))
  const [plan, setPlan] = useState<PlanRow[]>(() => load(`plan:${householdId}`, []))
  const [loaded, setLoaded] = useState(() => load<Dish[] | null>(`dishes:${householdId}`, null) !== null)

  useEffect(() => save(`dishes:${householdId}`, dishes), [householdId, dishes])
  useEffect(() => save(`plan:${householdId}`, plan), [householdId, plan])

  const fetchAll = useCallback(async () => {
    const since = isoDay(addDays(new Date(), -63)) // the last ~9 weeks are plenty to browse back
    const [d, p] = await Promise.all([
      supabase.from('meals_dishes').select(DISH_COLUMNS).eq('household_id', householdId).order('name'),
      supabase
        .from('meals_plan')
        .select('id, household_id, day, dish_id, added_item_ids')
        .eq('household_id', householdId)
        .gte('day', since),
    ])
    if (!d.error) {
      const rows = d.data as unknown as Dish[]
      setDishes(rows.map((x) => ({ ...x, ingredients: [...x.ingredients].sort((a, b) => a.position - b.position) })))
      setLoaded(true)
    }
    if (!p.error) setPlan(p.data)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll()
    const channel = supabase
      .channel(`meals:${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meals_plan', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .subscribe()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchAll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId, fetchAll])

  const fail = useCallback(
    async (message: string) => {
      await fetchAll()
      return navigator.onLine ? message : 'Du er offline. Prøv igen, når du har forbindelse.'
    },
    [fetchAll],
  )

  /** Create or update a dish with its ingredients. Returns the dish id, or an error message. */
  const saveDish = useCallback(
    async (input: { id?: string; name: string; ingredients: Ingredient[] }): Promise<{ id: string } | { error: string }> => {
      const name = capitalise(input.name).slice(0, 80)
      if (!name) return { error: 'Giv retten et navn.' }
      const id = input.id ?? crypto.randomUUID()
      const { error } = input.id
        ? await supabase.from('meals_dishes').update({ name }).eq('id', id)
        : await supabase.from('meals_dishes').insert({ id, household_id: householdId, name })
      if (error) return { error: await fail(error.code === '23505' ? `Der findes allerede en ret, der hedder ${name}.` : error.message) }
      // Replace the ingredient list (a recipe is small; this keeps it simple and exact).
      const del = await supabase.from('meals_ingredients').delete().eq('dish_id', id)
      if (del.error) return { error: await fail(del.error.message) }
      if (input.ingredients.length) {
        const rows = input.ingredients.map((ing, position) => ({
          household_id: householdId,
          dish_id: id,
          position,
          name: capitalise(ing.name).slice(0, 120),
          quantity: ing.quantity,
          note: ing.note,
        }))
        const ins = await supabase.from('meals_ingredients').insert(rows)
        if (ins.error) return { error: await fail(ins.error.message) }
      }
      await fetchAll()
      return { id }
    },
    [householdId, fail, fetchAll],
  )

  const deleteDish = useCallback(
    async (id: string) => {
      setDishes((list) => list.filter((d) => d.id !== id))
      setPlan((list) => list.filter((p) => p.dish_id !== id))
      const { error } = await supabase.from('meals_dishes').delete().eq('id', id)
      return error ? fail(error.message) : null
    },
    [fail],
  )

  /** Take a day's dish off the plan, and its not-yet-bought ingredients off the shopping list. */
  const unplan = useCallback(
    async (day: string): Promise<string | null> => {
      const row = plan.find((p) => p.day === day)
      if (!row) return null
      setPlan((list) => list.filter((p) => p.id !== row.id))
      if (row.added_item_ids.length) {
        const { error } = await supabase.from('shopping_items').delete().in('id', row.added_item_ids).eq('checked', false)
        if (error) return fail(error.message)
      }
      const { error } = await supabase.from('meals_plan').delete().eq('id', row.id)
      return error ? fail(error.message) : null
    },
    [plan, fail],
  )

  /** Put a dish on a day and its ingredients on the shopping list. */
  const planDish = useCallback(
    async (day: string, dish: Dish): Promise<PlanResult> => {
      if (!navigator.onLine) return { error: 'Det kræver internet at planlægge.' }
      if (!userId) return { error: 'Log ind igen.' }
      const existing = plan.find((p) => p.day === day)
      if (existing?.dish_id === dish.id) return { added: 0, updated: 0 }
      if (existing) {
        const err = await unplan(day)
        if (err) return { error: err }
      }

      // The list as it is right now, plus what we need to guess categories.
      const [items, cats, hist] = await Promise.all([
        supabase.from('shopping_items').select('id, name, quantity, note').eq('household_id', householdId).eq('checked', false),
        supabase.from('categories').select('id, household_id, name, emoji, sort_order').eq('household_id', householdId),
        supabase
          .from('item_history')
          .select('household_id, name_key, name, category_id, use_count, last_used_at')
          .eq('household_id', householdId)
          .limit(500),
      ])
      if (items.error) return { error: await fail(items.error.message) }
      const categories: Category[] = cats.error ? [] : cats.data
      const history: HistoryEntry[] = hist.error ? [] : hist.data

      const changes = planIngredients(items.data, dish.ingredients, dish.name)
      const inserts = changes.inserts.map((ing) => ({
        id: crypto.randomUUID(),
        household_id: householdId,
        name: capitalise(ing.name),
        quantity: ing.quantity,
        note: ing.note,
        category_id: guessCategory(ing.name, categories, history),
        added_by: userId,
        checked: false,
      }))
      if (inserts.length) {
        const { error } = await supabase.from('shopping_items').insert(inserts)
        if (error) return { error: await fail(error.message) }
      }
      const updates = await Promise.all(
        changes.updates.map((u) => supabase.from('shopping_items').update({ quantity: u.quantity, note: u.note }).eq('id', u.id)),
      )
      const updateError = updates.find((u) => u.error)?.error
      if (updateError) console.warn('Could not merge an ingredient into the list', updateError)

      const row = { household_id: householdId, day, dish_id: dish.id, added_item_ids: inserts.map((i) => i.id) }
      const { data, error } = await supabase
        .from('meals_plan')
        .insert(row)
        .select('id, household_id, day, dish_id, added_item_ids')
        .single<PlanRow>()
      if (error) {
        // Don't leave ingredients on the list for a plan that wasn't saved.
        if (inserts.length) {
          const { error: undoErr } = await supabase.from('shopping_items').delete().in('id', row.added_item_ids)
          if (undoErr) console.warn('Could not remove ingredients again', undoErr)
        }
        return { error: await fail(error.message) }
      }
      setPlan((list) => [...list.filter((p) => p.day !== day), data])
      const { error: countErr } = await supabase
        .from('meals_dishes')
        .update({ use_count: dish.use_count + 1 })
        .eq('id', dish.id)
      if (countErr) console.warn('Could not count dish use', countErr)
      setDishes((list) => list.map((d) => (d.id === dish.id ? { ...d, use_count: d.use_count + 1 } : d)))
      return { added: inserts.length, updated: changes.updates.length - (updateError ? 1 : 0) }
    },
    [householdId, userId, plan, unplan, fail],
  )

  return { loaded, dishes, plan, saveDish, deleteDish, planDish, unplan, refresh: fetchAll }
}
