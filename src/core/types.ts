import type { FigureSex } from './figure'
export interface Household {
  id: string
  name: string
}

export interface Member {
  user_id: string
  household_id: string
  display_name: string
  color: string
  /** "admin" can manage the family's accounts (Settings → Administrér familien). Missing in old caches. */
  role?: 'admin' | 'member'
  /** Toast figure (migration 0020); missing in old caches and until chosen. */
  figure_sex?: FigureSex | null
  birth_year?: number | null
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
  /** The store it is bought in (migration 0027); null = any store. Missing in old caches. */
  store_id?: string | null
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
}

/** One entry in the family's fixed quick-add list. */
export interface Favorite {
  id: string
  household_id: string
  name: string
  name_key: string
  sort_order: number
}

/** "Always add this many": an item added without asking for the amount. */
export interface ItemDefault {
  household_id: string
  name_key: string
  quantity: string
}
