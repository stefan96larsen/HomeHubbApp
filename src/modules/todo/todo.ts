/** One task on the family's Opgaver list (table public.todo_items). */
export interface TodoItem {
  id: string
  household_id: string
  name: string
  done: boolean
  done_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/** What a change may touch (the columns the app is granted to update). */
export type TodoPatch = Partial<Pick<TodoItem, 'name' | 'done' | 'done_at'>>

/** Local changes waiting to be saved (offline queue). Pure functions, unit-tested. */
export type TodoOp =
  { kind: 'insert'; item: TodoItem } | { kind: 'update'; id: string; patch: TodoPatch } | { kind: 'delete'; ids: string[] }

/** The server copy with the waiting changes on top: what the page shows. */
export function applyTodoOps(items: TodoItem[], ops: TodoOp[]): TodoItem[] {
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

/** Puts a row from the server (realtime) in place of the one with the same id, or adds it. */
export function upsertTodo(list: TodoItem[], row: TodoItem): TodoItem[] {
  const idx = list.findIndex((i) => i.id === row.id)
  if (idx === -1) return [...list, row]
  const next = list.slice()
  next[idx] = row
  return next
}

/** A task's name as it is saved: trimmed, first letter upper case, at most 120 characters (the table's limit). */
export function cleanTodoName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 120).trim()
  return trimmed ? trimmed.charAt(0).toLocaleUpperCase('da') + trimmed.slice(1) : ''
}

/** Open tasks with the newest first; done ones with the last one done first. */
export function splitTodos(items: TodoItem[]): { open: TodoItem[]; done: TodoItem[] } {
  const open = items.filter((i) => !i.done).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
  const done = items.filter((i) => i.done).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '') || a.id.localeCompare(b.id))
  return { open, done }
}
