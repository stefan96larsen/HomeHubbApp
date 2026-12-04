import { useState } from 'react'
import { Button, Field, Sheet } from '../../ui'
import type { TodoItem } from './todo'

interface Props {
  item: TodoItem
  /** Who wrote it, if known. */
  author: string | null
  onSave: (name: string) => void
  onDelete: () => void
  onClose: () => void
}

/** A task's details: rename it or delete it. */
export function TodoSheet({ item, author, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(item.name)
  const added = new Date(item.created_at).toLocaleDateString('da-DK', { day: 'numeric', month: 'long' })

  return (
    <Sheet
      title="Rediger opgave"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={onDelete}>
            Slet
          </Button>
          <span className="spacer" />
          <Button type="submit" form="todo-edit" variant="primary">
            Gem
          </Button>
        </>
      }
    >
      <form
        id="todo-edit"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onSave(name)
        }}
      >
        <Field label="Opgave" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <p className="muted tiny">
          Tilføjet {author ? `af ${author} ` : ''}den {added}
        </p>
      </form>
    </Sheet>
  )
}
