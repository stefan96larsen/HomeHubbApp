import type { Contribution } from './plan'

/** Rows of the meal-plan tables (supabase/migrations/0009_meals.sql, 0010, 0014). */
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
  /** How many people the recipe's amounts are for (null: not stated). */
  servings: number | null
  /** Link to the original recipe, if it was imported from a page. */
  source_url: string | null
  /** Short cooking steps, one sentence each. */
  steps: string[]
  ingredients: DishIngredient[]
}

/** What the recipe reader (/api/recipe) returns. */
export interface ImportedRecipe {
  name: string
  servings: number | null
  ingredients: { name: string; quantity: string | null; note: string | null; staple: boolean }[]
  steps: string[]
  source_url: string | null
}

/** What the dish editor saves. */
export interface DishInput {
  id?: string
  name: string
  servings: number | null
  source_url: string | null
  steps: string[]
  ingredients: { name: string; quantity: string | null; note: string | null }[]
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
