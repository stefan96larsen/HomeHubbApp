import type { ShoppingItem } from '../../core/types'

/** Local changes waiting to be saved (offline queue). Pure functions, unit-tested. */
export type Op =
  { kind: 'insert'; item: ShoppingItem } | { kind: 'update'; id: string; patch: Partial<ShoppingItem> } | { kind: 'delete'; ids: string[] }

export function applyOps(items: ShoppingItem[], ops: Op[]): ShoppingItem[] {
  let out = items
  for (const op of ops) {
    if (op.kind === 'insert') {
      out = out.some((i) => i.id === op.item.id) ? out : [...out, op.item]
    } else if (op.kind === 'update') {
      out = out.map((i) => (i.id === op.id ? { ...i, ...op.patch } : i))
    } else {
      const gone = new Set(op.ids)
      out = out.filter((i) => !gone.has(i.id))
    }
  }
  return out
}

export function upsertById(list: ShoppingItem[], row: ShoppingItem): ShoppingItem[] {
  const idx = list.findIndex((i) => i.id === row.id)
  if (idx === -1) return [...list, row]
  const next = list.slice()
  next[idx] = row
  return next
}
