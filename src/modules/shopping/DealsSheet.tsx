import { useMemo, useState } from 'react'
import type { HistoryEntry, Offer, ShoppingItem } from '../../core/types'
import { IconButton, Sheet, TextInput } from '../../ui'
import { bestOffer, kr, matchOffers, searchOffers, storeLabel, validUntil } from './match'

interface Props {
  offers: Offer[]
  history: HistoryEntry[]
  items: ShoppingItem[]
  preferDealer: string | null
  /** When set, show only offers for this list item. */
  forItem?: string
  onAdd: (name: string, note: string) => void
  onClose: () => void
}

function AddButton({ label, added, onClick }: { label: string; added: boolean; onClick: () => void }) {
  return (
    <IconButton tone={added ? 'default' : 'accent'} label={added ? `${label} (added)` : label} disabled={added} onClick={onClick}>
      {added ? '✓' : '+'}
    </IconButton>
  )
}

function OfferRow({ offer, onAdd, added = false }: { offer: Offer; onAdd?: () => void; added?: boolean }) {
  return (
    <li className="shopping-offer">
      {offer.image_url ? (
        <img src={offer.image_url} alt="" loading="lazy" className="shopping-offer__img" />
      ) : (
        <span className="shopping-offer__img" />
      )}
      <div className="shopping-offer__text">
        <span className="shopping-offer__title">{offer.heading}</span>
        <span className="shopping-offer__meta">
          <b className="shopping-offer__store">{storeLabel(offer.dealer_name)}</b>
          {[offer.quantity_text, validUntil(offer)].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="shopping-offer__price">
        <b>{kr(offer.price)}</b>
        {offer.pre_price && offer.price !== null && offer.pre_price > offer.price && <s>{kr(offer.pre_price)}</s>}
      </div>
      {onAdd && <AddButton label={`Add ${offer.heading}`} added={added} onClick={onAdd} />}
    </li>
  )
}

export function DealsSheet({ offers, history, items, preferDealer, forItem, onAdd, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [added, setAdded] = useState<Set<string>>(new Set())
  const onList = useMemo(() => new Set(items.filter((i) => !i.checked).map((i) => i.name.trim().toLowerCase())), [items])

  // Deals on the family's usual items (most-bought first), not already on the list.
  const usualDeals = useMemo(() => {
    if (forItem) return []
    return history
      .slice()
      .sort((a, b) => b.use_count - a.use_count)
      .slice(0, 80)
      .map((h) => ({ h, matches: matchOffers(h.name, offers) }))
      .filter((x) => x.matches.length > 0)
      .slice(0, 30)
  }, [forItem, history, offers])

  const itemMatches = useMemo(
    () => (forItem ? matchOffers(forItem, offers).sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9)) : []),
    [forItem, offers],
  )
  const results = useMemo(() => (query.trim() ? searchOffers(query, offers).slice(0, 80) : []), [query, offers])

  const add = (key: string, name: string, offer: Offer) => {
    onAdd(name, `Offer: ${storeLabel(offer.dealer_name)} ${kr(offer.price)}`)
    setAdded((s) => new Set(s).add(key))
  }

  return (
    <Sheet
      title={forItem ? `Offers: ${forItem}` : 'Deals this week'}
      onClose={onClose}
      tall
      toolbar={
        !forItem && (
          <TextInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${offers.length} offers… (e.g. kaffe)`}
            enterKeyHint="search"
            aria-label="Search offers"
          />
        )
      }
      footer={
        <p className="muted tiny">Offers from eTilbudsavis, updated Monday and Thursday mornings. Prices can differ from store to store.</p>
      }
    >
      {offers.length === 0 && <p className="muted small">No offers loaded yet. They are fetched every Monday and Thursday morning.</p>}

      {forItem && (
        <ul className="shopping-offers">
          {itemMatches.map((o) => (
            <OfferRow key={o.id} offer={o} />
          ))}
        </ul>
      )}

      {!forItem && query.trim() && (
        <>
          {results.length === 0 && <p className="muted small">No offers match “{query}”.</p>}
          <ul className="shopping-offers">
            {results.map((o) => (
              <OfferRow key={o.id} offer={o} added={added.has(o.id)} onAdd={() => add(o.id, o.heading.slice(0, 80), o)} />
            ))}
          </ul>
        </>
      )}

      {!forItem && !query.trim() && (
        <>
          <h3 className="shopping-deals__sub">On offer from your usual items</h3>
          {usualDeals.length === 0 && <p className="muted small">None of your usual items are on offer right now. Try searching above.</p>}
          {usualDeals.map(({ h, matches }) => {
            const best = bestOffer(matches, preferDealer)!
            return (
              <div key={h.name_key} className="shopping-usual-deal">
                <div className="row">
                  <b className="spacer">{h.name}</b>
                  {onList.has(h.name_key) ? (
                    <span className="muted small">on the list</span>
                  ) : (
                    <AddButton label={`Add ${h.name}`} added={added.has(h.name_key)} onClick={() => add(h.name_key, h.name, best)} />
                  )}
                </div>
                <ul className="shopping-offers">
                  {matches
                    .slice()
                    .sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9))
                    .slice(0, 3)
                    .map((o) => (
                      <OfferRow key={o.id} offer={o} />
                    ))}
                </ul>
              </div>
            )
          })}
        </>
      )}
    </Sheet>
  )
}
