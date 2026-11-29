export interface Household {
  id: string
  name: string
}

export interface Member {
  user_id: string
  household_id: string
  display_name: string
  color: string
}

export interface Category {
  id: string
  household_id: string
  name: string
  emoji: string
  sort_order: number
}

export interface ShoppingItem {
  id: string
  household_id: string
  name: string
  quantity: string | null
  note: string | null
  category_id: string | null
  added_by: string | null
  checked: boolean
  checked_by: string | null
  checked_at: string | null
  created_at: string
  updated_at: string
}

export interface HistoryEntry {
  household_id: string
  name_key: string
  name: string
  category_id: string | null
  use_count: number
  last_used_at: string
}

export interface Store {
  id: string
  household_id: string
  name: string
  category_order: string[]
  sort_order: number
  tjek_dealer_id: string | null
}

export interface Offer {
  id: string
  dealer_id: string
  dealer_name: string
  heading: string
  description: string | null
  price: number | null
  pre_price: number | null
  quantity_text: string | null
  image_url: string | null
  run_from: string | null
  run_till: string | null
}
