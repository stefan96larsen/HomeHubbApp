import type { Member, Offer, ShoppingItem } from '../../core/types'
import { Avatar, IconButton } from '../../ui'
import { kr, storeLabel } from './match'

interface Props {
  item: ShoppingItem
  adder: Member | undefined
  deal?: { best: Offer; count: number }
  onToggle: () => void
  onEdit: () => void
  onDeal?: () => void
}

export function ItemRow({ item, adder, deal, onToggle, onEdit, onDeal }: Props) {
  const meta = [item.quantity, item.note].filter(Boolean).join(' · ')
  return (
    <li className={`shopping-item${item.checked ? ' is-checked' : ''}`}>
      <button type="button" className="shopping-item__main" onClick={onToggle} aria-pressed={item.checked}>
        <span className="shopping-item__check" aria-hidden="true">
          {item.checked && (
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
        <span className="shopping-item__text">
          <span className="shopping-item__name">{item.name}</span>
          {meta && <span className="shopping-item__meta">{meta}</span>}
        </span>
      </button>
      {adder && <Avatar member={adder} faded={item.checked} />}
      <IconButton label={`Edit ${item.name}`} onClick={onEdit}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <circle cx="5" cy="12" r="2" fill="currentColor" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
          <circle cx="19" cy="12" r="2" fill="currentColor" />
        </svg>
      </IconButton>
      {deal && !item.checked && (
        <div className="shopping-item__deal">
          <button type="button" className="shopping-deal-tag" onClick={onDeal} aria-label={`Offers for ${item.name}`}>
            🏷 {storeLabel(deal.best.dealer_name)} {kr(deal.best.price)}
            {deal.count > 1 && <span className="shopping-deal-tag__more">+{deal.count - 1} more</span>}
          </button>
        </div>
      )}
    </li>
  )
}
