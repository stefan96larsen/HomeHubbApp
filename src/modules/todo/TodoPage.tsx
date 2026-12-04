import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isoDay } from '../../core/dates'
import { useHome } from '../../core/home'
import { load, save } from '../../core/storage'
import type { ModuleProps } from '../../core/module'
import { useUndoDelete } from '../../core/undoDelete'
import { AddBar, Button, CelebrationSheet, EmptyState, Icon, PageBar, Toast, Toaster, celebrate, usePageActive } from '../../ui'
import { pickCheer, splitTodos, type TodoItem } from './todo'
import { TodoRow } from './TodoRow'
import { TodoSheet } from './TodoSheet'
import { useTodo } from './useTodo'

/** Finishing the same tasks again within this time (an undo and re-tick) doesn't celebrate twice. */
const CELEBRATE_AGAIN_MS = 60 * 60 * 1000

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
  /** The task just ticked off here (and the praise said), so the toast can offer "Fortryd". */
  const [ticked, setTicked] = useState<{ item: TodoItem; cheer: string } | null>(null)
  const lastCheer = useRef<string | null>(null)
  /** Every task done, by a tick on this phone: the number done, for "Alt er klaret". */
  const [finished, setFinished] = useState<number | null>(null)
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

  const colors = useMemo(() => members.map((m) => m.color), [members])
  // Latest list for the stable tick handler: did this tick finish the list?
  const visibleRef = useRef(visible)
  useEffect(() => {
    visibleRef.current = visible
  }, [visible])
  const finishTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(finishTimer.current), [])
  // The last big celebration (done ids and when, kept on the phone): unticking and re-ticking the same tasks soon after
  // doesn't party again, but finishing the same tasks again later (a chore done every week) does.
  const celebratedKey = `todo-celebrated:${householdId}`
  // Something to do again (added here, on another phone, or an undone tick): the sheet no longer fits (render-time reset).
  const hasOpen = visible.some((i) => !i.done)
  if (finished !== null && hasOpen) setFinished(null)

  const { setDone } = todo
  const onToggle = useCallback(
    (item: TodoItem, from: { x: number; y: number }) => {
      const nowDone = !item.done
      unsettle(item.id)
      window.clearTimeout(finishTimer.current)
      if (nowDone) {
        setSettling((set) => new Set(set).add(item.id))
        settleTimers.current.set(
          item.id,
          window.setTimeout(() => unsettle(item.id), SETTLE_MS),
        )
        // A little "godt gået" for every task: confetti from the check mark and a word of praise in the toast.
        celebrate(colors, from, 'small')
        const cheer = pickCheer(lastCheer.current)
        lastCheer.current = cheer
        setTicked({ item, cheer })
        if (!visibleRef.current.some((i) => !i.done && i.id !== item.id)) {
          // The last open task: a bigger party, then "Alt er klaret".
          finishTimer.current = window.setTimeout(() => {
            // Check again: another phone may have added a task, or this one was unticked or deleted meanwhile.
            const now = visibleRef.current
            if (now.some((i) => !i.done) || !now.some((i) => i.id === item.id && i.done)) return
            const doneIds = now.filter((i) => i.done).map((i) => i.id)
            const last = load<{ ids: string[]; at: number } | null>(celebratedKey, null)
            const before = new Set(last?.ids ?? [])
            if (last && Date.now() - last.at < CELEBRATE_AGAIN_MS && doneIds.every((id) => before.has(id))) return
            save(celebratedKey, { ids: doneIds, at: Date.now() })
            celebrate(colors, undefined, 'big')
            // The tick's toast stays (above the sheet): "Fortryd" reopens the task, which closes the sheet again.
            setFinished(doneIds.length)
          }, 350)
        }
      } else setTicked((t) => (t?.item.id === item.id ? null : t))
      setDone(item.id, nowDone)
    },
    [setDone, unsettle, colors, celebratedKey],
  )
  const removeLater = undo.remove
  const onDelete = useCallback((item: TodoItem) => removeLater([item.id], `${item.name} er slettet`), [removeLater])
  const onEdit = useCallback((item: TodoItem) => setEditing(item), [])

  const submit = () => {
    if (todo.add(text)) setText('')
    inputRef.current?.focus()
  }

  const me = members.find((m) => m.user_id === session?.user.id) ?? null
  const authorOf = (item: TodoItem) => members.find((m) => m.user_id === item.created_by)?.display_name ?? null
  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  const today = useToday(active)
  const row = (settled: boolean) => (item: TodoItem) => (
    <TodoRow
      key={item.id}
      item={item}
      done={item.done}
      settled={settled}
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
            <ul>{open.map(row(false))}</ul>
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
            <ul>{done.map(row(true))}</ul>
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
          message={`${ticked.cheer}! ${ticked.item.name} er klaret`}
          actionLabel="Fortryd"
          onAction={() => {
            unsettle(ticked.item.id)
            setDone(ticked.item.id, false)
            setTicked(null)
          }}
        />
      ) : (
        notice && <Toast message={notice} />
      )}

      {finished !== null && (
        <CelebrationSheet
          title="Alt er klaret"
          heading={`Godt gået${me ? `, ${me.display_name}` : ''}`}
          actionLabel="Ryd klarede"
          onClose={() => setFinished(null)}
          onAction={() => {
            const doneNow = visibleRef.current.filter((i) => i.done)
            setFinished(null)
            if (doneNow.length)
              undo.remove(
                doneNow.map((i) => i.id),
                `${doneNow.length} ${doneNow.length === 1 ? 'klaret opgave' : 'klarede opgaver'} er ryddet`,
              )
          }}
        >
          {finished} {finished === 1 ? 'opgave' : 'opgaver'} klaret. Ryd de klarede, så listen er klar til nye.
        </CelebrationSheet>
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
