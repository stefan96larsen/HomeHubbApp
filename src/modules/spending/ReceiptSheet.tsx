import { useState } from 'react'
import type { Category, Store } from '../../core/types'
import { Button, Dropdown, Field, Icon, SelectField, Sheet, SwipeRow } from '../../ui'
import { photoDaysLeft, photosExpired } from './photos'
import { formatKr, krInput, lineGap, parseKr } from './receipt'
import { NO_CARD } from './cards'
import type { PaymentCard, SpendingLine, SpendingReceipt } from './types'

interface Props {
  receipt: SpendingReceipt
  stores: Store[]
  cards: PaymentCard[]
  categories: Category[]
  /** Shown at the top, e.g. when the photo copy couldn't be saved. */
  warning?: string | null
  /** Short-lived links for the stored photos. */
  onPhotos: (paths: string[]) => Promise<string[] | { error: string }>
  onUpdate: (patch: Partial<Pick<SpendingReceipt, 'store_id' | 'store_name' | 'bought_on' | 'total_ore' | 'card_id'>>) => void
  onUpdateLine: (line: SpendingLine, patch: Partial<Pick<SpendingLine, 'name' | 'amount_ore' | 'category_id'>>) => void
  onDeleteLine: (line: SpendingLine) => void
  onDelete: () => void
  onClose: () => void
}

const OTHER = 'other'
const days = (n: number) => `${n} ${n === 1 ? 'dag' : 'dage'}`

/** "Kvittering": already saved; fix a misread line with a tap, swipe junk away. */
export function ReceiptSheet({
  receipt,
  stores,
  cards,
  categories,
  warning,
  onPhotos,
  onUpdate,
  onUpdateLine,
  onDeleteLine,
  onDelete,
  onClose,
}: Props) {
  const [editing, setEditing] = useState<SpendingLine | null>(null)
  const [photos, setPhotos] = useState<string[] | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [loadingPhotos, setLoadingPhotos] = useState(false)
  const paths = receipt.photo_paths ?? []
  const hasPhotos = paths.length > 0 && !photosExpired(receipt.created_at, new Date())
  const showPhotos = async () => {
    setLoadingPhotos(true)
    setPhotoError(null)
    const res = await onPhotos(paths)
    setLoadingPhotos(false)
    if (Array.isArray(res)) setPhotos(res)
    else setPhotoError(res.error)
  }
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const gap = lineGap(receipt.total_ore, receipt.lines)

  if (editing) {
    return (
      <LineEditor
        line={editing}
        categories={categories}
        onSave={(patch) => {
          onUpdateLine(editing, patch)
          setEditing(null)
        }}
        onDelete={() => {
          onDeleteLine(editing)
          setEditing(null)
        }}
        onBack={() => setEditing(null)}
      />
    )
  }

  if (photos) {
    return (
      // Own key: the receipt's sheet must not inherit this one's closing animation.
      <Sheet key="photos" title="Kvittering" tall closeLabel="Tilbage" onClose={() => setPhotos(null)}>
        <div className="spending-viewer">
          {photos.map((url, i) => (
            <img key={url} src={url} alt={`Kvittering, billede ${i + 1} af ${photos.length}`} loading="lazy" />
          ))}
        </div>
        <p className="muted tiny">Billedet slettes automatisk om {days(photoDaysLeft(receipt.created_at, new Date()))}.</p>
      </Sheet>
    )
  }

  return (
    <Sheet
      key="receipt"
      title="Kvittering"
      tall
      onClose={onClose}
      footer={
        <Button
          variant="danger"
          wide
          onClick={() => {
            if (window.confirm('Slet kvitteringen? Det kan ikke fortrydes.')) onDelete()
          }}
        >
          Slet kvittering
        </Button>
      }
    >
      {hasPhotos && (
        <div className="spending-photo-row">
          <Button disabled={loadingPhotos} onClick={() => void showPhotos()}>
            <Icon name="image" size={18} />
            {loadingPhotos ? 'Henter…' : 'Se kvitteringen'}
          </Button>
          <span className="muted tiny">Slettes om {days(photoDaysLeft(receipt.created_at, new Date()))}</span>
        </div>
      )}
      {warning && (
        <p className="error small" role="status">
          {warning}
        </p>
      )}
      {photoError && <p className="error small">{photoError}</p>}
      <div className="spending-receipt-head">
        <Dropdown
          label="Butik"
          value={receipt.store_id ?? OTHER}
          onChange={(v) =>
            onUpdate(
              v === OTHER
                ? { store_id: null, store_name: null }
                : { store_id: v, store_name: stores.find((s) => s.id === v)?.name ?? null },
            )
          }
          options={[
            ...stores.map((s) => ({ value: s.id, label: s.name })),
            { value: OTHER, label: receipt.store_id ? 'Anden butik' : receipt.store_name || 'Anden butik' },
          ]}
        />
        {cards.length > 0 && (
          <Dropdown
            label="Betalt med"
            value={receipt.card_id ?? NO_CARD}
            onChange={(v) => onUpdate({ card_id: v === NO_CARD ? null : v })}
            options={[...cards.map((c) => ({ value: c.id, label: c.name })), { value: NO_CARD, label: 'Intet kort' }]}
          />
        )}
      </div>
      <div className="spending-pair">
        <Field
          label="Dato"
          type="date"
          value={receipt.bought_on}
          onChange={(e) => e.target.value && onUpdate({ bought_on: e.target.value })}
        />
        <Field
          key={receipt.total_ore}
          label="I alt (kr)"
          inputMode="decimal"
          defaultValue={krInput(receipt.total_ore)}
          onBlur={(e) => {
            const ore = parseKr(e.target.value)
            if (ore !== null && ore !== receipt.total_ore) onUpdate({ total_ore: ore })
          }}
        />
      </div>
      {Math.abs(gap) >= 100 && (
        <p className="spending-warning">
          <span className="spending-warning__icon">
            <Icon name="alert" size={16} />
          </span>
          {gap > 0
            ? `Linjerne giver ${formatKr(receipt.total_ore - gap)} – ${formatKr(gap)} er ikke fordelt.`
            : `Linjerne giver ${formatKr(receipt.total_ore - gap)}, mere end totalen.`}
        </p>
      )}
      <ul className="spending-lines">
        {receipt.lines.map((l) => (
          <SwipeRow key={l.id} className="spending-line" actionLabel="Slet" onSwipe={() => onDeleteLine(l)}>
            <button type="button" className="spending-line__main" onClick={() => setEditing(l)}>
              <span className="spending-line__text">
                <span>{l.name}</span>
                <span className="spending-line__meta">
                  {[
                    l.quantity ? `${String(l.quantity).replace('.', ',')}${l.unit ? ` ${l.unit}` : ' stk'}` : null,
                    l.category_id ? catName.get(l.category_id) : 'Uden kategori',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
              <span className="spending-amount">{formatKr(l.amount_ore)}</span>
            </button>
          </SwipeRow>
        ))}
      </ul>
      <p className="muted tiny">Tryk på en linje for at rette den. Stryg til venstre for at slette den.</p>
    </Sheet>
  )
}

function LineEditor({
  line,
  categories,
  onSave,
  onDelete,
  onBack,
}: {
  line: SpendingLine
  categories: Category[]
  onSave: (patch: Partial<Pick<SpendingLine, 'name' | 'amount_ore' | 'category_id'>>) => void
  onDelete: () => void
  onBack: () => void
}) {
  const [name, setName] = useState(line.name)
  const [amount, setAmount] = useState(krInput(line.amount_ore))
  const [categoryId, setCategoryId] = useState(line.category_id ?? '')
  const ore = parseKr(amount)
  return (
    <Sheet
      title="Ret linje"
      // Closing goes back to the receipt; "Færdig" here used to close everything and drop the edit.
      closeLabel="Tilbage"
      onClose={onBack}
      footer={
        <>
          <Button variant="danger" onClick={onDelete}>
            Slet linje
          </Button>
          <span className="spacer" />
          <Button type="submit" form="spending-line" variant="primary" disabled={!name.trim() || ore === null}>
            Gem
          </Button>
        </>
      }
    >
      <form
        id="spending-line"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim() || ore === null) return
          onSave({ name: name.trim(), amount_ore: ore, category_id: categoryId || null })
        }}
      >
        <Field label="Navn" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <div className="spending-pair">
          <Field label="Beløb (kr)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <SelectField label="Kategori" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uden kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>
        {line.raw_text && <p className="muted tiny">På kvitteringen: {line.raw_text}</p>}
      </form>
    </Sheet>
  )
}
