import { nameKey } from './amount'

/**
 * The list's rows for the same item as `name` (matched by `nameKey`): the one still on the list (not bought) and the
 * one under "Købt", the first of each. Adding an item that is `open` must not add a duplicate; one that is only
 * `bought` is put back on the list.
 */
export function findOnList<T extends { name: string; checked: boolean }>(rows: readonly T[], name: string): { open?: T; bought?: T } {
  const k = nameKey(name)
  const same = rows.filter((r) => nameKey(r.name) === k)
  return { open: same.find((r) => !r.checked), bought: same.find((r) => r.checked) }
}
