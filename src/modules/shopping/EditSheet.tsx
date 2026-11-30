import { useState } from 'react'
import { normaliseAmount } from '../../core/amount'
import type { Category, Member, ShoppingItem } from '../../core/types'
import { Button, Field, SelectField, Sheet, Toggle } from '../../ui'

interface Props {
  item: ShoppingItem
  categories: Category[]
  members: Member[]
  isFavorite: boolean
  onToggleFavorite: (on: boolean) => void
  onSave: (patch: { name: string; quantity: string | null; note: string | null; category_id: string | null }) => void
  onDelete: () => void
  onClose: () => void
}

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'lige nu'
  if (mins < 60) return `for ${mins} min. siden`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `for ${hours} t. siden`
  const days = Math.round(hours / 24)
  return `for ${days} ${days === 1 ? 'dag' : 'dage'} siden`
}

export function EditSheet({ item, categories, members, isFavorite, onToggleFavorite, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(item.name)
  const [quantity, setQuantity] = useState(item.quantity ?? '')
  const [note, setNote] = useState(item.note ?? '')
  const [categoryId, setCategoryId] = useState(item.category_id ?? '')
  const [favorite, setFavorite] = useState(isFavorite)
  const adder = members.find((m) => m.user_id === item.added_by)

  return (
    <Sheet
      title="Rediger vare"
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={onDelete}>
            Slet
          </Button>
          <span className="spacer" />
          <Button type="submit" form="shopping-edit-item" variant="primary">
            Gem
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
          onSave({ name: name.trim(), quantity: normaliseAmount(quantity), note: note.trim() || null, category_id: categoryId || null })
        }}
      >
        <Field label="Vare" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <div className="shopping-edit__pair">
          <Field
            label="Antal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="fx 2 eller 500 g"
            maxLength={40}
          />
          <SelectField label="Kategori" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uden kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="fx den økologiske" maxLength={200} />
        <Toggle
          label="Favorit"
          hint="Vis varen i favoritterne, så den er ét tryk væk."
          checked={favorite}
          onChange={(on) => {
            setFavorite(on)
            onToggleFavorite(on)
          }}
        />
        <p className="muted tiny">
          Tilføjet af {adder?.display_name ?? 'ukendt'} {timeAgo(item.created_at)}
        </p>
      </form>
    </Sheet>
  )
}
