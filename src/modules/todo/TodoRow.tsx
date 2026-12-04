import { memo } from 'react'
import type { Member } from '../../core/types'
import { Avatar, Icon, IconButton, SwipeRow } from '../../ui'
import { dueText, type TodoItem } from './todo'

interface Props {
  item: TodoItem
  /** Shown as done (a task just ticked stays in its place for a moment before it moves to "Klaret"). */
  done: boolean
  /** The person it is for, if they are still in the family. */
  assignee: Member | null
  /** Today, "YYYY-MM-DD" (the days left are counted from it). */
  today: string
  onToggle: (item: TodoItem) => void
  onEdit: (item: TodoItem) => void
  onDelete: (item: TodoItem) => void
}

/**
 * One task: its name, the days left to its deadline, a mark when it has a description, and the person it is for.
 * Tap to tick it off (or back on), hold a finger on it to delete it, ⋯ to change or delete it.
 */
export const TodoRow = memo(function TodoRow({ item, done, assignee, today, onToggle, onEdit, onDelete }: Props) {
  const due = item.due_on && !done ? dueText(item.due_on, today) : null
  const hasMeta = !!due || !!item.note
  return (
    <SwipeRow className={`todo-item${done ? ' is-done' : ''}`} actionLabel="Slet" onSwipe={() => onDelete(item)} swipe={false} hold>
      <div className="todo-item__row">
        <button type="button" className="todo-item__main" onClick={() => onToggle(item)} aria-pressed={done}>
          <span className="todo-item__check" aria-hidden="true">
            <span className="todo-item__tick">
              <Icon name="check" size={14} strokeWidth={3} />
            </span>
          </span>
          <span className="todo-item__text">
            <span className="todo-item__name">{item.name}</span>
            {hasMeta && (
              <span className="todo-item__meta">
                {due && (
                  <span className={`todo-item__due is-${due.tone}`}>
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
          {assignee && <Avatar member={assignee} faded={done} />}
        </button>
        <IconButton label={`Rediger ${item.name}`} className="todo-item__more" data-no-hold onClick={() => onEdit(item)}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
})
