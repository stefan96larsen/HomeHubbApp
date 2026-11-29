import { nameKey, normaliseAmount } from '../../core/amount'

/**
 * Putting a planned dish's ingredients on the shopping list. Pure (plan.test.ts):
 * the hook fetches the current list, asks for the changes, then writes them.
 */

export interface Ingredient {
  name: string
  quantity: string | null
  note: string | null
}

/** The bits of a shopping-list row this needs. */
export interface ListRow {
  id: string
  name: string
  quantity: string | null
  note: string | null
}

export interface ListChanges {
  /** New rows to insert (the hook adds ids, category and household). */
  inserts: Ingredient[]
  /** Rows already on the list that get a combined amount and the dish in their note. */
  updates: { id: string; quantity: string | null; note: string | null }[]
}

const AMOUNT = /^(\d+(?:,\d+)?)(?:\s(.+))?$/

const toNumber = (s: string) => Number(s.replace(',', '.'))
const fromNumber = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',')

/**
 * "2" + "1" -> "3", "500 g" + "250 g" -> "750 g", "1 dåse" + "2 dåse" -> "3 dåse";
 * different units are kept side by side ("500 g + 1 pakke"). A missing amount
 * adds nothing ("we need some" is covered by the other amount).
 */
export function combineQuantity(a: string | null, b: string | null): string | null {
  const x = normaliseAmount(a)
  const y = normaliseAmount(b)
  if (!x) return y
  if (!y) return x
  const mx = x.match(AMOUNT)
  const my = y.match(AMOUNT)
  if (mx && my && (mx[2] ?? '') === (my[2] ?? '')) {
    const sum = fromNumber(toNumber(mx[1]) + toNumber(my[1]))
    return mx[2] ? `${sum} ${mx[2]}` : sum
  }
  return `${x} + ${y}`.slice(0, 40)
}

/** Add a dish name to a note once: "Schulstad" + "Lasagne" -> "Schulstad, Lasagne". */
export function addToNote(note: string | null, label: string): string {
  const parts = (note ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  if (!parts.some((p) => p.toLocaleLowerCase('da') === label.toLocaleLowerCase('da'))) parts.push(label)
  return parts.join(', ').slice(0, 200)
}

/** What to change on the shopping list so a dish's ingredients are on it. */
export function planIngredients(list: ListRow[], ingredients: Ingredient[], dishName: string): ListChanges {
  // Same ingredient twice in one recipe: count it once, with the amounts combined.
  const merged = new Map<string, Ingredient>()
  for (const ing of ingredients) {
    const k = nameKey(ing.name)
    if (!k) continue
    const prev = merged.get(k)
    merged.set(k, prev ? { ...prev, quantity: combineQuantity(prev.quantity, ing.quantity) } : ing)
  }
  const onList = new Map(list.map((r) => [nameKey(r.name), r]))
  const changes: ListChanges = { inserts: [], updates: [] }
  for (const [k, ing] of merged) {
    const row = onList.get(k)
    if (row) {
      changes.updates.push({ id: row.id, quantity: combineQuantity(row.quantity, ing.quantity), note: addToNote(row.note, dishName) })
    } else {
      changes.inserts.push({ name: ing.name, quantity: normaliseAmount(ing.quantity), note: addToNote(ing.note, dishName) })
    }
  }
  return changes
}
