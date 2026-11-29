import { useState } from 'react'
import type { Category, Member, ShoppingItem } from '../../core/types'
import { Button, Field, SelectField, Sheet } from '../../ui'

interface Props {
  item: ShoppingItem
  categories: Category[]
  members: Member[]
  onSave: (patch: { name: string; quantity: string | null; note: string | null; category_id: string | null }) => void
  onDelete: () => void
  onClose: () => void
}

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export function EditSheet({ item, categories, members, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(item.name)
  const [quantity, setQuantity] = useState(item.quantity ?? '')
  const [note, setNote] = useState(item.note ?? '')
  const [categoryId, setCategoryId] = useState(item.category_id ?? '')
  const adder = members.find((m) => m.user_id === item.added_by)

  return (
    <Sheet
      title="Edit item"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={onDelete}>
            Delete
          </Button>
          <span className="spacer" />
          <Button type="submit" form="shopping-edit-item" variant="primary">
            Save
          </Button>
        </>
      }
    >
      <form
        id="shopping-edit-item"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          onSave({ name: name.trim(), quantity: quantity.trim() || null, note: note.trim() || null, category_id: categoryId || null })
        }}
      >
        <Field label="Item" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <div className="shopping-edit__pair">
          <Field label="Amount" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 2, 500 g" maxLength={40} />
          <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.emoji} {c.name}
              </option>
            ))}
          </SelectField>
        </div>
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. the organic one" maxLength={200} />
        <p className="muted small">
          Added by {adder?.display_name ?? 'someone'} · {timeAgo(item.created_at)}
        </p>
      </form>
    </Sheet>
  )
}
