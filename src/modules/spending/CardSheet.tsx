import { useState } from 'react'
import { Button, Field, Sheet, Toggle } from '../../ui'
import { checkCardName } from './cards'
import type { PaymentCard } from './types'

interface Props {
  /** null = a new card. */
  card: PaymentCard | null
  cards: PaymentCard[]
  /** Resolves with an error message, or null when saved. */
  onSave: (name: string, makeDefault: boolean) => Promise<string | null>
  onDelete?: () => void
  onClose: () => void
}

/** Add or change a payment card: a nickname and whether it is the default for new receipts. */
export function CardSheet({ card, cards, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(card?.name ?? '')
  const [isDefault, setIsDefault] = useState(card ? card.is_default : cards.length === 0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const save = async () => {
    const checked = checkCardName(name, cards, card?.id)
    if ('error' in checked) {
      setError(checked.error)
      return
    }
    setBusy(true)
    const err = await onSave(checked.name, isDefault)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <Sheet
      title={card ? 'Kort' : 'Nyt kort'}
      closeLabel="Annuller"
      onClose={onClose}
      footer={
        confirming && onDelete ? (
          <>
            <Button onClick={() => setConfirming(false)}>Annuller</Button>
            <span className="spacer" />
            <Button variant="danger" onClick={onDelete}>
              Slet kort
            </Button>
          </>
        ) : (
          <>
            {onDelete && (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                Slet
              </Button>
            )}
            <span className="spacer" />
            <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void save()}>
              {busy ? 'Gemmer…' : 'Gem'}
            </Button>
          </>
        )
      }
    >
      {confirming ? (
        <p className="spending-warning">Kortet slettes. Kvitteringerne bliver, men står derefter uden kort.</p>
      ) : (
        <form
          className="spending-card-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field
            label="Navn"
            value={name}
            maxLength={40}
            placeholder="Fx Fælleskort eller Stefans Visa"
            autoFocus={!card}
            onChange={(e) => {
              setName(e.target.value)
              setError(null)
            }}
          />
          <Toggle
            label="Standardkort"
            hint="Vælges af sig selv, når I scanner en kvittering."
            checked={isDefault}
            onChange={setIsDefault}
          />
          {error && (
            <p className="error small" role="alert">
              {error}
            </p>
          )}
          <p className="muted tiny">Skriv kun et navn. Kortnummeret gemmes aldrig.</p>
        </form>
      )}
    </Sheet>
  )
}
