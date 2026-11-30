import type { Contribution } from './plan'

/** Rows of the meal-plan tables (supabase/migrations/0009_meals.sql, 0010). */
export interface DishIngredient {
  id: string
  position: number
  name: string
  quantity: string | null
  note: string | null
}

export interface Dish {
  id: string
  household_id: string
  name: string
  use_count: number
  ingredients: DishIngredient[]
}

export interface PlanRow {
  id: string
  household_id: string
  /** YYYY-MM-DD */
  day: string
  dish_id: string
  /** What this plan added to each shopping-list row (taken back again when un-planned, if not bought). */
  contributions: Contribution[]
}
