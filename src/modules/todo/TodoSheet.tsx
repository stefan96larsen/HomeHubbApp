import { useState } from 'react'
import type { Member } from '../../core/types'
import { Button, Chips, Field, Sheet, TextAreaField } from '../../ui'
import type { TodoItem } from './todo'

/** The "Ingen" chip (no person); not a user id. */
const NOBODY = 'nobody'

export interface TodoChanges {
  name: string
  note: string
  due_on: string | null
  assignee_id: string | null
}

interface Props {
  item: TodoItem
  /** Who wrote it, if known. */
  author: string | null
  /** The family, to pick who does it. */
  members: Member[]
  onSave: (changes: TodoChanges) => void
  onDelete: () => void
  onClose: () => void
}

/** A task's details: name, description, deadline and who does it; or delete it. */
export function TodoSheet({ item, author, members, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(item.name)
  const [note, setNote] = useState(item.note ?? '')
  const [due, setDue] = useState(item.due_on ?? '')
  const [who, setWho] = useState(item.assignee_id ?? NOBODY)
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
          if (!name.trim()) return
          onSave({ name, note, due_on: due || null, assignee_id: who === NOBODY ? null : who })
        }}
      >
        <Field label="Opgave" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <TextAreaField
          label="Beskrivelse"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          rows={Math.min(8, Math.max(2, note.split('\n').length + 1))}
          placeholder="Fx hvor tingene ligger"
        />
        <div className="todo-form__due">
          <Field label="Deadline" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          {due && (
            <Button variant="ghost" onClick={() => setDue('')}>
              Fjern
            </Button>
          )}
        </div>
        <div className="todo-form__group">
          <span className="todo-form__label" aria-hidden="true">
            Hvem gør det
          </span>
          <Chips
            label="Hvem gør det"
            layout="wrap"
            options={[{ value: NOBODY, label: 'Ingen' }, ...members.map((m) => ({ value: m.user_id, label: m.display_name }))]}
            value={who}
            onChange={setWho}
          />
        </div>
        <p className="muted tiny">
          Tilføjet {author ? `af ${author} ` : ''}den {added}
        </p>
      </form>
    </Sheet>
  )
}
