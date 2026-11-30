import { memo } from 'react'
import type { Member, ShoppingItem } from '../../core/types'
import { Avatar, Icon, IconButton, SwipeRow } from '../../ui'
import { amountLabel } from '../../core/amount'

interface Props {
  item: ShoppingItem
  adder: Member | undefined
  /** Shown as checked (the item may still be "settling" in its section). */
  checked: boolean
  onToggle: (item: ShoppingItem) => void
  onAmount: (item: ShoppingItem) => void
  onEdit: (item: ShoppingItem) => void
  onDelete: (item: ShoppingItem) => void
}

/** One row of the list. Memoised: it only re-renders when its own item changes. */
export const ItemRow = memo(function ItemRow({ item, adder, checked, onToggle, onAmount, onEdit, onDelete }: Props) {
  const amount = amountLabel(item.quantity)
  return (
    <SwipeRow className={`shopping-item${checked ? ' is-checked' : ''}`} actionLabel="Slet" onSwipe={() => onDelete(item)}>
      <div className="shopping-item__row">
        <button type="button" className="shopping-item__main" onClick={() => onToggle(item)} aria-pressed={checked}>
          <span className="shopping-item__check" aria-hidden="true">
            <span className="shopping-item__tick">
              <Icon name="check" size={14} strokeWidth={3} />
            </span>
          </span>
          <span className="shopping-item__text">
            <span className="shopping-item__name">{item.name}</span>
            {item.note && <span className="shopping-item__note">{item.note}</span>}
          </span>
        </button>
        {adder && <Avatar member={adder} faded={checked} />}
        <button type="button" className="shopping-item__amount" onClick={() => onAmount(item)} aria-label={`Antal ${item.name}: ${amount}`}>
          {amount}
        </button>
        <IconButton label={`Rediger ${item.name}`} className="shopping-item__more" onClick={() => onEdit(item)}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
})
