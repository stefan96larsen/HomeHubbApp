import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { onRefresh } from '../../core/refresh'
import { load, save } from '../../core/storage'
import { isRetryable, supabase } from '../../core/supabase'
import { applyTodoOps, cleanTodoName, cleanTodoNote, upsertTodo, type TodoItem, type TodoOp, type TodoPatch } from './todo'

const COLUMNS = 'id, household_id, name, note, due_on, assignee_id, done, done_at, created_by, created_at, updated_at'
/** After a passing error (weak signal, an expired login) the waiting changes are tried again this much later (first time). */
const RETRY_MS = 2000

type SendError = { code?: string; message?: string } | null

/** Sends one waiting change; resolves with the server's error, if any (a thrown network error counts as one). */
async function send(op: TodoOp): Promise<SendError> {
  try {
    if (op.kind === 'insert') {
      const { id, household_id, name, note = null, due_on = null, assignee_id = null, done, done_at } = op.item
      const { error } = await supabase.from('todo_items').insert({ id, household_id, name, note, due_on, assignee_id, done, done_at })
      // Sent before, but the answer got lost: the task is already saved (its id is made on this phone).
      return error?.code === '23505' ? null : error
    }
    if (op.kind === 'update') return (await supabase.from('todo_items').update(op.patch).eq('id', op.id)).error
    return (await supabase.from('todo_items').delete().in('id', op.ids)).error
  } catch (e) {
    return { message: e instanceof Error ? e.message : 'network' }
  }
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
  const [queue, setQueue] = useState<TodoOp[]>(() => load(queueKey, []))
  const [loaded, setLoaded] = useState(() => load<TodoItem[] | null>(itemsKey, null) !== null)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [flushing, setFlushing] = useState(false)
  /** Changes the server refused for good (not a network problem): the page tells the user. */
  const [dropped, setDropped] = useState(0)

  const queueRef = useRef(queue)
  const aliveRef = useRef(true)
  const flushingRef = useRef<Promise<void> | null>(null)
  /** Retry after a passing error: backs off 2 s → 30 s, like Liste. */
  const retryRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; delay: number }>({ timer: null, delay: RETRY_MS })
  /** The latest flush(), for the retry timer (set once flush is made below). */
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve())
  /** Bumped by every change to the server copy (saved here or arriving live): a read that started before one is stale. */
  const changeSeq = useRef(0)

  // The offline copy is kept only once a read has worked: an unread list must not look like an empty one.
  useEffect(() => {
    if (loaded) save(itemsKey, serverItems)
  }, [itemsKey, serverItems, loaded])
  useEffect(() => save(queueKey, queue), [queueKey, queue])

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

  /** Sends the waiting changes in order (call flush(), which runs one at a time). */
  const drain = useCallback(async () => {
    setFlushing(true)
    let waiting = false
    try {
      // After iOS has frozen the app the login may have expired: getSession() renews it first.
      await supabase.auth.getSession()
      // Changes made while the list is read again below join this same run (callers get this run's promise).
      for (;;) {
        while (queueRef.current.length > 0 && aliveRef.current) {
          const op = queueRef.current[0]
          const error = await send(op)
          if (error && isRetryable(error)) {
            waiting = true
            break
          }
          if (error) {
            console.warn('Dropped a task change the server refused:', error)
            setDropped((n) => n + 1)
          } else {
            // Into the server copy in the same render as it leaves the queue, so the row never flickers back.
            changeSeq.current += 1
            setServerItems((list) => applyTodoOps(list, [op]))
          }
          const next = queueRef.current.slice(1)
          queueRef.current = next
          setQueue(next)
        }
        if (waiting || !aliveRef.current) break
        await fetchAll()
        if (queueRef.current.length === 0) break
      }
    } finally {
      setFlushing(false)
    }
    const retry = retryRef.current
    if (retry.timer) clearTimeout(retry.timer)
    retry.timer = null
    if (waiting && aliveRef.current) {
      retry.timer = setTimeout(() => {
        retry.timer = null
        void flushRef.current()
      }, retry.delay)
      retry.delay = Math.min(retry.delay * 2, 30_000)
    } else retry.delay = RETRY_MS
  }, [fetchAll])

  const flush = useCallback((): Promise<void> => {
    if (flushingRef.current) return flushingRef.current
    if (queueRef.current.length === 0 || !navigator.onLine) return Promise.resolve()
    const run = drain().finally(() => {
      flushingRef.current = null
    })
    flushingRef.current = run
    return run
  }, [drain])
  useEffect(() => {
    flushRef.current = flush
  }, [flush])

  const enqueue = useCallback(
    (op: TodoOp) => {
      const next = [...queueRef.current, op]
      queueRef.current = next
      setQueue(next)
      void flush()
    },
    [flush],
  )

  useEffect(() => {
    const retry = retryRef.current
    aliveRef.current = true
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
      aliveRef.current = false
      offRefresh()
      void supabase.removeChannel(channel)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      document.removeEventListener('visibilitychange', onVisible)
      if (retry.timer) clearTimeout(retry.timer)
      retry.timer = null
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
