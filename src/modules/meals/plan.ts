import { nameKey, normaliseAmount } from '../../core/amount'

/**
 * Putting a planned dish's ingredients on the shopping list, and taking them off
 * again. Pure (plan.test.ts): the hook reads the current list and plans, works
 * out the new list with these functions, and sends the difference to the
 * database in one transaction (public.meals_apply).
 *
 * Every plan remembers what it contributed to each row (amount and note labels),
 * so removing one dish only takes back its own share, even when two dishes
 * share an ingredient or the row was already on the list.
 */

export interface Ingredient {
  name: string
  quantity: string | null
  note: string | null
}

/** An unbought shopping-list row. `from_meal`: created by a meal plan. */
export interface ListRow {
  id: string
  name: string
  quantity: string | null
  note: string | null
  from_meal: boolean
  /**
   * Meal "life" of the row: set when a plan first adds to it, cleared by the
   * database when the row is bought. A contribution only counts while the row
   * still has the tag it was made under, so old plans can't touch a re-added item.
   */
  meal_tag: string | null
}

/** What one plan added to one shopping-list row. */
export interface Contribution {
  id: string
  /** Row's meal tag when this was added (see ListRow.meal_tag). */
  tag: string
  /** Ingredient name key: a row renamed since is left alone. */
  key: string
  /** Amount this plan added (null: "some"). */
  quantity: string | null
  /** Note labels this plan owns on the row (dish name, brand…). */
  labels: string[]
}

export interface ListDiff {
  inserts: ListRow[]
  updates: {
    id: string
    expect: { name: string; quantity: string | null; note: string | null; meal_tag: string | null }
    set: { quantity: string | null; note: string | null; meal_tag: string | null }
  }[]
  deletes: { id: string; name: string; quantity: string | null; note: string | null; meal_tag: string | null }[]
}

const AMOUNT = /^(\d+(?:,\d+)?)(?:\s(.+))?$/

const toNumber = (s: string) => Number(s.replace(',', '.'))
const fromNumber = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',')
const lower = (s: string) => s.toLocaleLowerCase('da')

/**
 * "2" + "1" -> "3", "500 g" + "250 g" -> "750 g", "1 dåse" + "2 dåse" -> "3 dåse";
 * different units are kept side by side ("500 g + 1 pakke"). A missing amount
 * adds nothing ("we need some" is covered by the other amount).
 */
export function combineQuantity(a: string | null, b: string | null): string | null {
  // A compound amount ("2 dl + 1 dåse") is added one part at a time.
  if (b?.includes(' + ')) return b.split(' + ').reduce<string | null>((acc, part) => combineQuantity(acc, part), a)
  const x = normaliseAmount(a)
  const y = normaliseAmount(b)
  if (!x) return y
  if (!y) return x
  const parts = x.split(' + ')
  const my = y.match(AMOUNT)
  if (my) {
    const i = parts.findIndex((p) => {
      const mp = p.match(AMOUNT)
      return mp && (mp[2] ?? '') === (my[2] ?? '')
    })
    if (i >= 0) {
      const mp = parts[i].match(AMOUNT)!
      const sum = fromNumber(toNumber(mp[1]) + toNumber(my[1]))
      parts[i] = my[2] ? `${sum} ${my[2]}` : sum
      return fit(parts)
    }
  }
  return fit([...parts, y])
}

/** Every part is kept: cutting ("… + 3") or dropping one would lose amounts. Too long for the list is refused by apply(). */
const fit = (parts: string[]) => parts.join(' + ')

/** The list's quantity column holds 40 characters. */
export const MAX_QUANTITY = 40

/** A dish name as a note label: commas would split it into several labels ("Kylling, ris og salat"). */
export const dishLabel = (name: string) =>
  name
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const COUNT = /^\d+$/

/**
 * The list shows a missing amount as 1, so on a row the family added, next to a
 * plain count it *is* 1: "Løg" (no amount) + "2" -> "3", not "2". Next to "500 g"
 * or another missing amount it still means "some", and so does a recipe's own
 * missing amount on a row a plan made (that's how the recipe is written).
 */
export function countAware(a: string | null, b: string | null): [string | null, string | null] {
  const x = normaliseAmount(a)
  const y = normaliseAmount(b)
  if (!x && y && COUNT.test(y)) return ['1', y]
  if (!y && x && COUNT.test(x)) return [x, '1']
  return [x, y]
}

/**
 * The reverse of combineQuantity: "1000 g" - "500 g" -> "500 g", "3" - "3" -> null
 * (nothing left), "500 g + 1 pakke" - "1 pakke" -> "500 g". An amount that can't
 * be found (someone changed it by hand) is left as it is.
 */
export function subtractQuantity(total: string | null, part: string | null): string | null {
  // A compound contribution ("2 dl + 1 dåse") is taken off one part at a time.
  if (part?.includes(' + ')) return part.split(' + ').reduce<string | null>((acc, p) => subtractQuantity(acc, p), total)
  const x = normaliseAmount(total)
  const y = normaliseAmount(part)
  if (!x || !y) return x
  const my = y.match(AMOUNT)
  const parts = x.split(' + ')
  const i = parts.findIndex((p) => {
    if (p === y) return true
    const mp = p.match(AMOUNT)
    return my && mp && (mp[2] ?? '') === (my[2] ?? '')
  })
  if (i < 0) return x
  const mp = parts[i].match(AMOUNT)
  const left = my && mp ? toNumber(mp[1]) - toNumber(my[1]) : 0
  if (left > 0 && mp) parts[i] = mp[2] ? `${fromNumber(left)} ${mp[2]}` : fromNumber(left)
  else parts.splice(i, 1)
  return parts.length ? parts.join(' + ') : null
}

const splitNote = (note: string | null) =>
  (note ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

/** Add a label to a note once: "Schulstad" + "Lasagne" -> "Schulstad, Lasagne". */
export function addToNote(note: string | null, label: string): string | null {
  const parts = splitNote(note)
  if (label.trim() && !parts.some((p) => lower(p) === lower(label.trim()))) parts.push(label.trim())
  return parts.length ? parts.join(', ').slice(0, 200) : null
}

/** Remove a label from a note: "Schulstad, Lasagne" - "Lasagne" -> "Schulstad". */
export function removeFromNote(note: string | null, label: string): string | null {
  const parts = splitNote(note).filter((p) => lower(p) !== lower(label.trim()))
  return parts.length ? parts.join(', ') : null
}

/** Contributions of other plans that still count on this row. */
const live = (others: Contribution[], row: ListRow) =>
  others.filter((c) => c.id === row.id && c.tag === row.meal_tag && c.key === nameKey(row.name))

/** Same ingredient twice in one recipe: count it once, with the amounts combined. */
function mergeRecipe(ingredients: Ingredient[]): Ingredient[] {
  const merged = new Map<string, Ingredient>()
  for (const ing of ingredients) {
    const k = nameKey(ing.name)
    if (!k) continue
    const prev = merged.get(k)
    merged.set(
      k,
      prev
        ? {
            ...prev,
            quantity: combineQuantity(...countAware(prev.quantity, ing.quantity)),
            note: splitNote(ing.note).reduce<string | null>(addToNote, prev.note),
          }
        : ing,
    )
  }
  return [...merged.values()]
}

/**
 * Put a dish on the list. `others` = contributions of the other plans still on
 * the list (labels they own must keep being owned when this one goes again).
 */
export function addDish(
  list: ListRow[],
  ingredients: Ingredient[],
  dishName: string,
  others: Contribution[],
  newId: () => string,
): { list: ListRow[]; contributions: Contribution[] } {
  const rows = [...list]
  const contributions: Contribution[] = []
  for (const ing of mergeRecipe(ingredients)) {
    const wanted = [...splitNote(ing.note), dishLabel(dishName)].filter(Boolean)
    const i = rows.findIndex((r) => nameKey(r.name) === nameKey(ing.name))
    if (i >= 0) {
      const row = rows[i]
      const [have, quantity] = row.from_meal ? [row.quantity, normaliseAmount(ing.quantity)] : countAware(row.quantity, ing.quantity)
      const tag = row.meal_tag ?? newId()
      const present = new Set(splitNote(row.note).map(lower))
      const owned = new Set(live(others, row).flatMap((c) => c.labels.map(lower)))
      // Own a label we add, or one another plan added (it stays while either needs it);
      // never one the family wrote themselves.
      const labels = wanted.filter((l) => !present.has(lower(l)) || owned.has(lower(l)))
      rows[i] = {
        ...row,
        quantity: combineQuantity(have, quantity),
        note: wanted.reduce<string | null>(addToNote, row.note),
        meal_tag: tag,
      }
      contributions.push({ id: row.id, tag, key: nameKey(ing.name), quantity, labels })
    } else {
      const quantity = normaliseAmount(ing.quantity)
      const id = newId()
      const tag = newId()
      rows.push({ id, name: ing.name, quantity, note: wanted.reduce<string | null>(addToNote, null), from_meal: true, meal_tag: tag })
      contributions.push({ id, tag, key: nameKey(ing.name), quantity, labels: wanted })
    }
  }
  return { list: rows, contributions }
}

/**
 * Take a plan's share off the list: its amount and the note labels only it owns.
 * Rows already bought (not in `list`; the database also forgets them) are left
 * alone. A row a meal plan created goes when no other plan needs it and nothing
 * the family added is left on it.
 */
export function removeDish(list: ListRow[], contributions: Contribution[], others: Contribution[]): ListRow[] {
  let rows = [...list]
  for (const c of contributions) {
    const row = rows.find((r) => r.id === c.id)
    // Bought since (tag changed) or renamed into something else: not ours any more.
    if (!row || row.meal_tag !== c.tag || nameKey(row.name) !== c.key) continue
    const rest = live(others, row)
    const quantity = subtractQuantity(row.quantity, c.quantity)
    if (rest.length === 0 && row.from_meal && quantity === null) {
      rows = rows.filter((r) => r.id !== c.id)
      continue
    }
    const keep = new Set(rest.flatMap((o) => o.labels.map(lower)))
    const note = c.labels.filter((l) => !keep.has(lower(l))).reduce(removeFromNote, row.note)
    rows = rows.map((r) => (r.id === c.id ? { ...r, quantity, note, meal_tag: rest.length ? r.meal_tag : null } : r))
  }
  return rows
}

/** What to write so `before` becomes `after` (each change checked against `before`). */
export function diffList(before: ListRow[], after: ListRow[]): ListDiff {
  const old = new Map(before.map((r) => [r.id, r]))
  const now = new Map(after.map((r) => [r.id, r]))
  const diff: ListDiff = { inserts: [], updates: [], deletes: [] }
  for (const r of before)
    if (!now.has(r.id)) diff.deletes.push({ id: r.id, name: r.name, quantity: r.quantity, note: r.note, meal_tag: r.meal_tag })
  for (const r of after) {
    const o = old.get(r.id)
    if (!o) diff.inserts.push(r)
    else if (o.quantity !== r.quantity || o.note !== r.note || o.meal_tag !== r.meal_tag)
      diff.updates.push({
        id: r.id,
        expect: { name: o.name, quantity: o.quantity, note: o.note, meal_tag: o.meal_tag },
        set: { quantity: r.quantity, note: r.note, meal_tag: r.meal_tag },
      })
  }
  return diff
}

/** A contribution still counts while its row is unbought (in `rows`) and is the one it added to (same meal tag and name). */
const isLive = (c: Contribution, byId: Map<string, Pick<ListRow, 'id' | 'name' | 'meal_tag'>>) => {
  const row = byId.get(c.id)
  return row !== undefined && row.meal_tag === c.tag && nameKey(row.name) === c.key
}

/**
 * Ingredient keys a plan still has on the list: its contributions whose row is unbought and still the one it
 * added to (same meal tag and name). Bought, deleted or renamed rows don't count, so they are never "on the list".
 */
export function liveKeys(contributions: Contribution[], rows: Pick<ListRow, 'id' | 'name' | 'meal_tag'>[]): string[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return [...new Set(contributions.filter((c) => isLive(c, byId)).map((c) => c.key))]
}

/**
 * Change which of a planned dish's ingredients (name keys) it has on the list. What stays selected is left exactly
 * as it is on the list (amount, note and category the family may have changed); deselected ones are taken back,
 * newly selected ones added from `ingredients` (the recipe as it is now).
 */
export function reselect(
  list: ListRow[],
  contributions: Contribution[],
  others: Contribution[],
  ingredients: Ingredient[],
  wanted: Set<string>,
  dishName: string,
  newId: () => string,
): { list: ListRow[]; contributions: Contribution[] } {
  const byId = new Map(list.map((r) => [r.id, r]))
  const keep = contributions.filter((c) => wanted.has(c.key) && isLive(c, byId))
  const drop = contributions.filter((c) => !keep.includes(c))
  const kept = new Set(keep.map((c) => c.key))
  const cleared = removeDish(list, drop, [...others, ...keep])
  const added = addDish(
    cleared,
    ingredients.filter((i) => wanted.has(nameKey(i.name)) && !kept.has(nameKey(i.name))),
    dishName,
    [...others, ...keep],
    newId,
  )
  return { list: added.list, contributions: [...keep, ...added.contributions] }
}
