import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { onRefresh } from '../../core/refresh'
import { useOfflineQueue, type SendError } from '../../core/offlineQueue'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import { applyTodoOps, cleanTodoName, cleanTodoNote, upsertTodo, type TodoItem, type TodoOp, type TodoPatch } from './todo'

const COLUMNS = 'id, household_id, name, note, due_on, assignee_id, done, done_at, created_by, created_at, updated_at'

/** Sends one waiting change; resolves with the server's error, if any (the queue counts a thrown one as a network error). */
async function send(op: TodoOp): Promise<SendError> {
  if (op.kind === 'insert') {
    const { id, household_id, name, note = null, due_on = null, assignee_id = null, done, done_at } = op.item
    const { error } = await supabase.from('todo_items').insert({ id, household_id, name, note, due_on, assignee_id, done, done_at })
    // Sent before, but the answer got lost: the task is already saved (its id is made on this phone).
    return error?.code === '23505' ? null : error
  }
  if (op.kind === 'update') return (await supabase.from('todo_items').update(op.patch).eq('id', op.id)).error
  return (await supabase.from('todo_items').delete().in('id', op.ids)).error
}

/**
 * The family's Opgaver list, offline first (like Liste, but simpler).
 *
 * serverItems = last known state from the database (kept on the phone)
 * queue       = changes made here and not saved yet (kept on the phone, so nothing is lost if the app is closed)
 * items       = serverItems with the queue on top: what the page shows, at once
 *
 * The queue is sent in order whenever the phone is online; inserts use ids made on the phone, so sending one
 * twice saves it once. Changes from the other phones arrive live (realtime) and on resume / pull to refresh.
 */
export function useTodo(householdId: string, userId: string | null) {
  const itemsKey = `todo:${householdId}`
  const queueKey = `todo-queue:${householdId}`
  const [serverItems, setServerItems] = useState<TodoItem[]>(() => load(itemsKey, []))
  const [loaded, setLoaded] = useState(() => load<TodoItem[] | null>(itemsKey, null) !== null)
  const [online, setOnline] = useState(() => navigator.onLine)
  /** Bumped by every change to the server copy (saved here or arriving live): a read that started before one is stale. */
  const changeSeq = useRef(0)

  // The offline copy is kept only once a read has worked: an unread list must not look like an empty one.
  useEffect(() => {
    if (loaded) save(itemsKey, serverItems)
  }, [itemsKey, serverItems, loaded])

  const fetchAll = useCallback(async (): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const seq = changeSeq.current
      const { data, error } = await supabase.from('todo_items').select(COLUMNS).eq('household_id', householdId).order('created_at')
      if (error) {
        console.warn('Could not load the tasks', error)
        return
      }
      // A change arrived while reading (saved here or live from another phone): this answer may be older than it, so
      // read again instead of showing it. Still changing after three reads: keep what is shown (it has those changes);
      // the next read (resume, refresh, reconnect) catches up.
      if (changeSeq.current !== seq) continue
      setServerItems(data)
      setLoaded(true)
      return
    }
  }, [householdId])

  // The queue (core/offlineQueue): sent in order whenever there is signal; a refused change is counted in `dropped`.
  const { queue, flushing, dropped, enqueue, flush } = useOfflineQueue<TodoOp>(queueKey, {
    send,
    onSaved: (op) => {
      changeSeq.current += 1
      setServerItems((list) => applyTodoOps(list, [op]))
    },
    onDropped: (_op, error) => console.warn('Dropped a task change the server refused:', error),
    reread: fetchAll,
    renewLogin: 'always',
  })

  useEffect(() => {
    void fetchAll().then(() => flush())

    const live = (apply: (list: TodoItem[]) => TodoItem[]) => {
      changeSeq.current += 1
      setServerItems(apply)
    }
    const channel = supabase
      .channel(`todo:${householdId}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'todo_items', filter: `household_id=eq.${householdId}` }, (p) =>
        live((list) => upsertTodo(list, p.new as TodoItem)),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'todo_items', filter: `household_id=eq.${householdId}` }, (p) =>
        live((list) => upsertTodo(list, p.new as TodoItem)),
      )
      // Realtime can't filter deletes (the old row carries only its id): ids from other families simply match nothing.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'todo_items' }, (p) => {
        const id = (p.old as { id?: string }).id
        if (id) live((list) => list.filter((i) => i.id !== id))
      })
      .subscribe((status) => {
        // After a reconnect events may have been missed: read everything again.
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) void fetchAll()
      })

    const goOnline = () => {
      setOnline(true)
      void flush().then(() => fetchAll())
    }
    const goOffline = () => setOnline(false)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void flush().then(() => fetchAll())
    }
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    document.addEventListener('visibilitychange', onVisible)
    const offRefresh = onRefresh(() => flush().then(() => fetchAll()))
    return () => {
      offRefresh()
      void supabase.removeChannel(channel)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId, fetchAll, flush])

  const items = useMemo(() => applyTodoOps(serverItems, queue), [serverItems, queue])

  /** Adds a task (first among those without a deadline). Returns false when there was nothing to add. */
  const add = useCallback(
    (raw: string): boolean => {
      const name = cleanTodoName(raw)
      if (!name) return false
      const now = new Date().toISOString()
      enqueue({
        kind: 'insert',
        item: {
          id: crypto.randomUUID(),
          household_id: householdId,
          name,
          note: null,
          due_on: null,
          assignee_id: null,
          done: false,
          done_at: null,
          created_by: userId,
          created_at: now,
          updated_at: now,
        },
      })
      return true
    },
    [enqueue, householdId, userId],
  )

  const setDone = useCallback(
    (id: string, done: boolean) => {
      const patch: TodoPatch = { done, done_at: done ? new Date().toISOString() : null }
      enqueue({ kind: 'update', id, patch })
    },
    [enqueue],
  )

  /** Saves what changed in the task's sheet (only the fields that differ from `item`). */
  const edit = useCallback(
    (item: TodoItem, changes: { name: string; note: string; due_on: string | null; assignee_id: string | null }) => {
      const patch: TodoPatch = {}
      const name = cleanTodoName(changes.name)
      if (name && name !== item.name) patch.name = name
      const note = cleanTodoNote(changes.note)
      if (note !== (item.note ?? null)) patch.note = note
      if (changes.due_on !== (item.due_on ?? null)) patch.due_on = changes.due_on
      if (Object.keys(patch).length) enqueue({ kind: 'update', id: item.id, patch })
      // The person is sent on its own: if the server refuses it (they just left the family), the text typed is still saved.
      if (changes.assignee_id !== (item.assignee_id ?? null)) {
        enqueue({ kind: 'update', id: item.id, patch: { assignee_id: changes.assignee_id } })
      }
    },
    [enqueue],
  )

  const remove = useCallback(
    (ids: string[]) => {
      if (ids.length) enqueue({ kind: 'delete', ids })
    },
    [enqueue],
  )

  return {
    items,
    loaded,
    dropped,
    offline: !online,
    /** Changes made here that haven't reached the server yet. */
    pending: queue.length > 0 || flushing,
    add,
    setDone,
    edit,
    remove,
  }
}
