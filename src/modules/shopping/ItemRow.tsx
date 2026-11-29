import type { Member, ShoppingItem } from '../../core/types'
import { Avatar, Icon, IconButton, SwipeRow } from '../../ui'
import { amountLabel } from './amount'

interface Props {
  item: ShoppingItem
  adder: Member | undefined
  onToggle: () => void
  onAmount: () => void
  onEdit: () => void
  onDelete: () => void
}

export function ItemRow({ item, adder, onToggle, onAmount, onEdit, onDelete }: Props) {
  return (
    <SwipeRow className={`shopping-item${item.checked ? ' is-checked' : ''}`} actionLabel="Slet" onSwipe={onDelete}>
      <div className="shopping-item__row">
        <button type="button" className="shopping-item__main" onClick={onToggle} aria-pressed={item.checked}>
          <span className="shopping-item__check" aria-hidden="true">
            {item.checked && <Icon name="check" size={14} strokeWidth={3} />}
          </span>
          <span className="shopping-item__text">
            <span className="shopping-item__name">{item.name}</span>
            {item.note && <span className="shopping-item__note">{item.note}</span>}
          </span>
        </button>
        {adder && <Avatar member={adder} faded={item.checked} />}
        <button
          type="button"
          className="shopping-item__amount"
          onClick={onAmount}
          aria-label={`Antal ${item.name}: ${amountLabel(item.quantity)}`}
        >
          {amountLabel(item.quantity)}
        </button>
        <IconButton label={`Rediger ${item.name}`} className="shopping-item__more" onClick={onEdit}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
}
