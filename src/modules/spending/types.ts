/** Rows of the spending tables (see supabase/migrations/0007_spending.sql). Amounts in øre. */
export interface SpendingLine {
  id: string
  receipt_id: string
  position: number
  name: string
  raw_text: string | null
  quantity: number | null
  unit: string | null
  amount_ore: number
  category_id: string | null
}

export interface SpendingReceipt {
  id: string
  household_id: string
  store_id: string | null
  store_name: string | null
  /** YYYY-MM-DD */
  bought_on: string
  total_ore: number
  created_at: string
  /** Stored photo copies (bucket receipt-photos), kept 30 days; [] when none or deleted. */
  photo_paths: string[]
  lines: SpendingLine[]
}

/** What /api/receipt returns (worker/receipt.ts ReadReceipt). Amounts in kroner. */
export interface ReadReceipt {
  store: string | null
  date: string | null
  total: number | null
  lines: { text: string; name: string; qty: number | null; unit: string | null; amount: number; category: string | null }[]
}

/** A cleaned line, ready to save. */
export type DraftLine = Omit<SpendingLine, 'id' | 'receipt_id' | 'position'>
