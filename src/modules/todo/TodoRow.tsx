import { memo, useEffect, useRef, useState } from 'react'
import type { Member } from '../../core/types'
import { Avatar, Burst, Pop, Icon, IconButton, SwipeRow } from '../../ui'
import { dueText, type TodoItem } from './todo'

interface Props {
  item: TodoItem
  /** Shown as done (a task just ticked stays in its place for a moment before it moves to "Klaret"). */
  done: boolean
  /** The person it is for, if they are still in the family. */
  assignee: Member | null
  /** In the "Klaret" group: the deadline is no longer shown (a task just ticked keeps it while it settles, so it doesn't shrink). */
  settled: boolean
  /** Today, "YYYY-MM-DD" (the days left are counted from it). */
  today: string
  /** `from` = the middle of the check mark on screen (where the confetti starts). */
  onToggle: (item: TodoItem, from: { x: number; y: number }) => void
  onEdit: (item: TodoItem) => void
  onDelete: (item: TodoItem) => void
}

/**
 * One task: its name, the days left to its deadline, a mark when it has a description, and the person it is for.
 * Tap to tick it off (or back on), hold a finger on it to delete it, ⋯ to change or delete it.
 */
export const TodoRow = memo(function TodoRow({ item, done, settled, assignee, today, onToggle, onEdit, onDelete }: Props) {
  const due = item.due_on && !settled ? dueText(item.due_on, today) : null
  const hasMeta = !!due || !!item.note
  const checkRef = useRef<HTMLSpanElement>(null)
  // Crumbs from the check and a hop from the person, only when ticked here and now (not for rows that mount done).
  const [popping, setPopping] = useState(false)
  const wasDone = useRef(done)
  useEffect(() => {
    if (done && !wasDone.current) {
      setPopping(true)
      const t = window.setTimeout(() => setPopping(false), 700)
      wasDone.current = done
      return () => window.clearTimeout(t)
    }
    if (!done) setPopping(false) // unticked within 700 ms: ready to pop again next time
    wasDone.current = done
  }, [done])
  const toggle = () => {
    const r = checkRef.current?.getBoundingClientRect()
    onToggle(item, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 })
  }
  return (
    <SwipeRow className={`todo-item${done ? ' is-done' : ''}`} actionLabel="Slet" onSwipe={() => onDelete(item)} swipe={false} hold>
      <div className="todo-item__row">
        <button type="button" className="todo-item__main" onClick={toggle} aria-pressed={done}>
          <Pop active={popping}>
            <span className="todo-item__check" aria-hidden="true" ref={checkRef}>
              <span className="todo-item__tick">
                <Icon name="check" size={14} strokeWidth={3} />
              </span>
              {popping && <Burst />}
            </span>
          </Pop>
          <span className="todo-item__text">
            <span className="todo-item__name">{item.name}</span>
            {hasMeta && (
              <span className="todo-item__meta">
                {due && (
                  <span className={`todo-item__due is-${done ? 'later' : due.tone}`}>
                    <Icon name="calendar" size={13} strokeWidth={2} />
                    {due.text}
                  </span>
                )}
                {item.note && (
                  <span className="todo-item__note" role="img" aria-label="Har en beskrivelse">
                    <Icon name="lines" size={13} strokeWidth={2} />
                  </span>
                )}
              </span>
            )}
          </span>
          {assignee && <Avatar member={assignee} faded={done} hop={popping} />}
        </button>
        <IconButton label={`Rediger ${item.name}`} className="todo-item__more" data-no-hold onClick={() => onEdit(item)}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
})
