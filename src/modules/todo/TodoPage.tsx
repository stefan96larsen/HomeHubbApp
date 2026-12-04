import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isoDay } from '../../core/dates'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { useUndoDelete } from '../../core/undoDelete'
import { AddBar, Button, EmptyState, Icon, PageBar, Toast, Toaster, usePageActive } from '../../ui'
import { splitTodos, type TodoItem } from './todo'
import { TodoRow } from './TodoRow'
import { TodoSheet } from './TodoSheet'
import { useTodo } from './useTodo'

/** A ticked task stays in place this long (showing its check) before it moves to "Klaret". */
const SETTLE_MS = 650

/** Today ("YYYY-MM-DD"), read again whenever the page comes back on screen, so the days left don't go stale overnight. */
function useToday(active: boolean): string {
  const [today, setToday] = useState(() => isoDay(new Date()))
  useEffect(() => {
    if (!active) return
    const check = () => setToday(isoDay(new Date()))
    check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    const t = window.setInterval(check, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(t)
    }
  }, [active])
  return today
}

/** Opgaver: the family's shared to-do list for the home. Write a task at the bottom, tap it when it's done. */
export function TodoPage({ householdId }: ModuleProps) {
  const { session, members } = useHome()
  const todo = useTodo(householdId, session?.user.id ?? null)
  const undo = useUndoDelete(todo.remove)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<TodoItem | null>(null)
  /** The task just ticked off here, so the toast can offer "Fortryd". */
  const [ticked, setTicked] = useState<TodoItem | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Tasks just ticked off: shown done but kept in their place for a moment, so the list doesn't jump under the finger.
  const [settling, setSettling] = useState<ReadonlySet<string>>(() => new Set())
  const settleTimers = useRef(new Map<string, number>())
  useEffect(() => {
    const timers = settleTimers.current
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])
  const unsettle = useCallback((id: string) => {
    window.clearTimeout(settleTimers.current.get(id))
    settleTimers.current.delete(id)
    setSettling((set) => {
      if (!set.has(id)) return set
      const next = new Set(set)
      next.delete(id)
      return next
    })
  }, [])

  // Messages' clocks run only while this page is on screen, so they wait to be read.
  const active = usePageActive()
  useEffect(() => {
    if (!ticked || !active) return
    const t = window.setTimeout(() => setTicked(null), 4000)
    return () => window.clearTimeout(t)
  }, [ticked, active])
  const noticeShown = !!notice && !undo.pending && !ticked && active
  useEffect(() => {
    if (!noticeShown) return
    const t = window.setTimeout(() => setNotice(null), 3500)
    return () => window.clearTimeout(t)
  }, [noticeShown, notice])
  // A change the server refused for good must not vanish silently.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (todo.dropped > 0) setNotice('En ændring kunne ikke gemmes. Tjek listen.')
  }, [todo.dropped])

  const visible = useMemo(() => todo.items.filter((i) => !undo.hidden.has(i.id)), [todo.items, undo.hidden])
  const { open, done } = useMemo(() => {
    // A settling task is sorted as if still open (it stays where it was), but rendered as it is: done.
    const byId = new Map(visible.map((i) => [i.id, i]))
    const split = splitTodos(visible.map((i) => (settling.has(i.id) ? { ...i, done: false } : i)))
    return { open: split.open.map((i) => byId.get(i.id) ?? i), done: split.done }
  }, [visible, settling])

  const { setDone } = todo
  const onToggle = useCallback(
    (item: TodoItem) => {
      const nowDone = !item.done
      unsettle(item.id)
      if (nowDone) {
        setSettling((set) => new Set(set).add(item.id))
        settleTimers.current.set(
          item.id,
          window.setTimeout(() => unsettle(item.id), SETTLE_MS),
        )
        setTicked(item)
      } else setTicked((t) => (t?.id === item.id ? null : t))
      setDone(item.id, nowDone)
    },
    [setDone, unsettle],
  )
  const removeLater = undo.remove
  const onDelete = useCallback((item: TodoItem) => removeLater([item.id], `${item.name} er slettet`), [removeLater])
  const onEdit = useCallback((item: TodoItem) => setEditing(item), [])

  const submit = () => {
    if (todo.add(text)) setText('')
    inputRef.current?.focus()
  }

  const authorOf = (item: TodoItem) => members.find((m) => m.user_id === item.created_by)?.display_name ?? null
  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  const today = useToday(active)
  const row = (item: TodoItem) => (
    <TodoRow
      key={item.id}
      item={item}
      done={item.done}
      assignee={(item.assignee_id && memberById.get(item.assignee_id)) || null}
      today={today}
      onToggle={onToggle}
      onEdit={onEdit}
      onDelete={onDelete}
    />
  )

  return (
    <>
      <div className="todo-head">
        {todo.offline && (
          <span className="todo-head__offline">
            <Icon name="cloud-off" size={15} />
            {todo.pending ? 'Gemmes, når der er signal' : 'Ingen forbindelse'}
          </span>
        )}
        <span className="spacer" />
        {todo.loaded && (open.length > 0 || done.length > 0) && (
          <p className="todo-head__count">
            {open.length === 0 ? 'Alt er klaret' : `${open.length} ${open.length === 1 ? 'opgave' : 'opgaver'}`}
          </p>
        )}
      </div>

      <main className="todo-page">
        {!todo.loaded &&
          (todo.offline ? (
            <EmptyState mascot="sover" title="Ingen forbindelse">
              Opgaverne hentes, så snart der er signal.
            </EmptyState>
          ) : (
            <Toaster mode="loading" caption="Henter…" />
          ))}

        {todo.loaded && open.length === 0 && done.length === 0 && (
          <EmptyState mascot="sover" title="Ingen opgaver">
            Skriv det, der skal gøres derhjemme, så kan alle i familien se det og krydse af.
          </EmptyState>
        )}

        {open.length > 0 && (
          <section className="todo-group">
            <ul>{open.map(row)}</ul>
          </section>
        )}

        {done.length > 0 && (
          <section className="todo-group">
            <div className="todo-group__head">
              <h3>Klaret ({done.length})</h3>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  undo.remove(
                    done.map((i) => i.id),
                    `${done.length} ${done.length === 1 ? 'klaret opgave' : 'klarede opgaver'} er ryddet`,
                  )
                }
              >
                Ryd klarede
              </Button>
            </div>
            <ul>{done.map(row)}</ul>
          </section>
        )}
      </main>

      <PageBar>
        <AddBar
          value={text}
          onChange={setText}
          onSubmit={submit}
          placeholder="Tilføj opgave"
          label="Ny opgave"
          canAdd={!!text.trim()}
          inputRef={inputRef}
          inputProps={{ maxLength: 120 }}
        />
      </PageBar>

      {undo.pending ? (
        <Toast message={undo.pending.label} actionLabel="Fortryd" onAction={undo.undo} />
      ) : ticked ? (
        <Toast
          message={`Klaret: ${ticked.name}`}
          actionLabel="Fortryd"
          onAction={() => {
            unsettle(ticked.id)
            setDone(ticked.id, false)
            setTicked(null)
          }}
        />
      ) : (
        notice && <Toast message={notice} />
      )}

      {editing && (
        <TodoSheet
          item={editing}
          author={authorOf(editing)}
          members={members}
          onClose={() => setEditing(null)}
          onDelete={() => {
            onDelete(editing)
            setEditing(null)
          }}
          onSave={(changes) => {
            todo.edit(editing, changes)
            setEditing(null)
          }}
        />
      )}
    </>
  )
}
