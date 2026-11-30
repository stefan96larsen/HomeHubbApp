import { useState } from 'react'
import { Button, Chips, EmptyState, FullScreen, Icon, IconButton, Sheet } from '../../ui'
import { NO_CARD } from './cards'
import type { PaymentCard } from './types'

export const MAX_PHOTOS = 4

interface Props {
  photos: string[]
  reading: boolean
  error: string | null
  onAddPhoto: () => void
  onRemovePhoto: (index: number) => void
  cards: PaymentCard[]
  /** The card it was paid with (null: none). */
  cardId: string | null
  onCard: (id: string | null) => void
  onRead: () => void
  onClose: () => void
}

/**
 * "Ny kvittering": collect the photos of ONE receipt, then read them together.
 * A short receipt is one photo; a long one is photographed top to bottom in
 * a few overlapping parts.
 */
export function CaptureSheet({ photos, reading, error, onAddPhoto, onRemovePhoto, cards, cardId, onCard, onRead, onClose }: Props) {
  /** The photo shown full size, to check it before reading (and delete it if it's bad). */
  const [viewing, setViewing] = useState<number | null>(null)
  const shown = viewing !== null && viewing < photos.length ? viewing : null
  return (
    <>
      <Sheet
        title="Ny kvittering"
        closeLabel="Annuller"
        onClose={onClose}
        footer={
          !reading && (
            <Button variant="primary" wide disabled={photos.length === 0} onClick={onRead}>
              <Icon name="receipt" size={20} />
              Læs kvittering
            </Button>
          )
        }
      >
        {reading ? (
          <div className="spending-reading">
            <EmptyState icon="receipt" title="Læser kvitteringen…">
              Det tager typisk 5–15 sekunder.
            </EmptyState>
          </div>
        ) : (
          <>
            {error && (
              <p className="spending-warning" role="alert">
                <span className="spending-warning__icon">
                  <Icon name="alert" size={16} />
                </span>
                {error}
              </p>
            )}
            <div className="spending-photos">
              {photos.map((src, i) => (
                <figure key={src.slice(-32) + i} className="spending-photo">
                  <button type="button" className="spending-photo__open" aria-label={`Se billede ${i + 1}`} onClick={() => setViewing(i)}>
                    <img src={src} alt="" />
                  </button>
                  <figcaption>{i + 1}</figcaption>
                  <IconButton label={`Fjern billede ${i + 1}`} className="spending-photo__remove" onClick={() => onRemovePhoto(i)}>
                    <Icon name="close" size={16} strokeWidth={2.4} />
                  </IconButton>
                </figure>
              ))}
              {photos.length < MAX_PHOTOS && (
                <button type="button" className="spending-photo spending-photo--add" onClick={onAddPhoto}>
                  <Icon name="camera" size={26} />
                  <span>{photos.length === 0 ? 'Tag billede' : 'Tilføj billede'}</span>
                </button>
              )}
            </div>
            {cards.length > 0 && (
              <div className="spending-paid-with">
                <span className="muted small">Betalt med</span>
                <Chips
                  label="Betalt med"
                  layout="wrap"
                  value={cardId ?? NO_CARD}
                  onChange={(v) => onCard(v === NO_CARD ? null : v)}
                  options={[...cards.map((c) => ({ value: c.id, label: c.name })), { value: NO_CARD, label: 'Intet kort' }]}
                />
              </div>
            )}
            <p className="muted tiny">
              Lang kvittering? Tag op til {MAX_PHOTOS} billeder oppefra og ned, så de overlapper lidt. Tryk på et billede for at se det
              stort.
            </p>
            <p className="muted tiny">
              Billedet gemmes i 30 dage, så I kan se kvitteringen igen, og kun jeres husstand kan se det. Kortnumre, medlemsnumre og navne
              fjernes fra varer og beløb, men står stadig på selve billedet.
            </p>
          </>
        )}
      </Sheet>
      {shown !== null && (
        <FullScreen
          title={`Billede ${shown + 1} af ${photos.length}`}
          onClose={() => setViewing(null)}
          footer={
            <Button
              variant="danger"
              wide
              onClick={() => {
                onRemovePhoto(shown)
                setViewing(null)
              }}
            >
              <Icon name="trash" size={20} />
              Slet billede
            </Button>
          }
        >
          <img className="spending-photo-full" src={photos[shown]} alt={`Billede ${shown + 1}`} />
        </FullScreen>
      )}
    </>
  )
}
