/** Rows of the meal-plan tables (supabase/migrations/0009_meals.sql). */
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
  /** Shopping-list rows this plan created (removed again when un-planned, if not bought). */
  added_item_ids: string[]
}
