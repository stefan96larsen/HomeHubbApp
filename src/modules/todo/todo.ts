import { parseDay } from '../../core/dates'
import { capitalize } from '../../core/text'

/** One task on the family's Opgaver list (table public.todo_items). */
export interface TodoItem {
  id: string
  household_id: string
  name: string
  /** Description (migration 0028); missing in old caches. */
  note?: string | null
  /** The day it must be done by, "2026-12-24" (0028); missing in old caches. */
  due_on?: string | null
  /** Who does it (a member's user id, 0028); missing in old caches. */
  assignee_id?: string | null
  done: boolean
  done_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/** What a change may touch (the columns the app is granted to update). */
export type TodoPatch = Partial<Pick<TodoItem, 'name' | 'note' | 'due_on' | 'assignee_id' | 'done' | 'done_at'>>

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
  return trimmed ? capitalize(trimmed) : ''
}

/** A description as it is saved: trimmed, at most 1000 characters (the table's limit); blank = none. */
export function cleanTodoNote(raw: string): string | null {
  const trimmed = raw.trim().slice(0, 1000).trim()
  return trimmed || null
}

/**
 * Open tasks: those with a deadline first, the nearest first; then the rest with the newest first.
 * Done ones with the last one done first.
 */
export function splitTodos(items: TodoItem[]): { open: TodoItem[]; done: TodoItem[] } {
  const open = items
    .filter((i) => !i.done)
    .sort((a, b) => {
      if (a.due_on && b.due_on && a.due_on !== b.due_on) return a.due_on.localeCompare(b.due_on)
      if (!!a.due_on !== !!b.due_on) return a.due_on ? -1 : 1
      return b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)
    })
  const done = items.filter((i) => i.done).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '') || a.id.localeCompare(b.id))
  return { open, done }
}

/** Whole days from `today` to `day` (both "YYYY-MM-DD"); negative = in the past. */
export function daysUntil(day: string, today: string): number {
  return Math.round((parseDay(day).getTime() - parseDay(today).getTime()) / 86_400_000)
}

export type DueTone = 'late' | 'soon' | 'later'

/** How long is left to a deadline, as the list shows it: "I dag", "I morgen", "3 dage igen", "2 uger igen", "1 dag over tid". */
export function dueText(dueOn: string, today: string): { text: string; tone: DueTone } {
  const days = daysUntil(dueOn, today)
  if (days < 0) return { text: `${-days} ${days === -1 ? 'dag' : 'dage'} over tid`, tone: 'late' }
  if (days === 0) return { text: 'I dag', tone: 'soon' }
  if (days === 1) return { text: 'I morgen', tone: 'soon' }
  if (days < 14) return { text: `${days} dage igen`, tone: 'later' }
  if (days < 60) return { text: `${Math.floor(days / 7)} uger igen`, tone: 'later' }
  const months = Math.floor(days / 30)
  return { text: `${months} måneder igen`, tone: 'later' }
}

/** What the toast says when a task is ticked off (one at random, never the same twice in a row). */
export const CHEERS = ['Godt gået', 'Flot', 'Sejt', 'Super', 'Hurra', 'Godt arbejde', 'Sådan'] as const

export function pickCheer(previous: string | null, random: number = Math.random()): string {
  const choices = CHEERS.filter((c) => c !== previous)
  return choices[Math.floor(random * choices.length) % choices.length]
}
