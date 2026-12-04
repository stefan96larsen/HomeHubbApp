import { memo } from 'react'
import { Icon, IconButton, SwipeRow } from '../../ui'
import type { TodoItem } from './todo'

interface Props {
  item: TodoItem
  /** Shown as done (a task just ticked stays in its place for a moment before it moves to "Klaret"). */
  done: boolean
  onToggle: (item: TodoItem) => void
  onEdit: (item: TodoItem) => void
  onDelete: (item: TodoItem) => void
}

/** One task. Tap to tick it off (or back on), hold a finger on it to delete it, ⋯ to rename or delete it. */
export const TodoRow = memo(function TodoRow({ item, done, onToggle, onEdit, onDelete }: Props) {
  return (
    <SwipeRow className={`todo-item${done ? ' is-done' : ''}`} actionLabel="Slet" onSwipe={() => onDelete(item)} swipe={false} hold>
      <div className="todo-item__row">
        <button type="button" className="todo-item__main" onClick={() => onToggle(item)} aria-pressed={done}>
          <span className="todo-item__check" aria-hidden="true">
            <span className="todo-item__tick">
              <Icon name="check" size={14} strokeWidth={3} />
            </span>
          </span>
          <span className="todo-item__name">{item.name}</span>
        </button>
        <IconButton label={`Rediger ${item.name}`} className="todo-item__more" data-no-hold onClick={() => onEdit(item)}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
})
