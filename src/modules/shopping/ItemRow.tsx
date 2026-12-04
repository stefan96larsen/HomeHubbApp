import { memo, useEffect, useRef, useState } from 'react'
import type { Member, ShoppingItem } from '../../core/types'
import { Avatar, Burst, Pop, Icon, IconButton, SwipeRow } from '../../ui'
import { amountLabel } from '../../core/amount'

interface Props {
  item: ShoppingItem
  adder: Member | undefined
  /** The item's store, shown when the list mixes every store's items. */
  storeName?: string
  /** Shown as checked (the item may still be "settling" in its section). */
  checked: boolean
  onToggle: (item: ShoppingItem) => void
  onAmount: (item: ShoppingItem) => void
  onEdit: (item: ShoppingItem) => void
  onDelete: (item: ShoppingItem) => void
  /** Offline with an unsaved change: shows "Venter". */
  waiting?: boolean
}

/** One row of the list. Memoised: it only re-renders when its own item changes. */
export const ItemRow = memo(function ItemRow({
  item,
  adder,
  storeName,
  checked,
  onToggle,
  onAmount,
  onEdit,
  onDelete,
  waiting = false,
}: Props) {
  const amount = amountLabel(item.quantity)
  // A short celebration only when this row is ticked while on screen (not for rows that mount already ticked).
  const [popping, setPopping] = useState(false)
  const wasChecked = useRef(checked)
  useEffect(() => {
    if (checked && !wasChecked.current) {
      setPopping(true)
      const t = window.setTimeout(() => setPopping(false), 700)
      wasChecked.current = checked
      return () => window.clearTimeout(t)
    }
    if (!checked) setPopping(false) // unticked within 700 ms: ready to pop again next time
    wasChecked.current = checked
  }, [checked])
  return (
    <SwipeRow
      className={`shopping-item${checked ? ' is-checked' : ''}`}
      actionLabel="Slet"
      onSwipe={() => onDelete(item)}
      // Sideways swipes switch pages; hold a finger on the row to delete it (or "…" → Slet).
      swipe={false}
      hold
    >
      <div className="shopping-item__row">
        <button type="button" className="shopping-item__main" onClick={() => onToggle(item)} aria-pressed={checked}>
          <Pop active={popping}>
            <span className="shopping-item__check" aria-hidden="true">
              <span className="shopping-item__tick">
                <Icon name="check" size={14} strokeWidth={3} />
              </span>
              {popping && <Burst />}
            </span>
          </Pop>
          <span className="shopping-item__text">
            <span className="shopping-item__name">
              {item.name}
              {waiting && (
                <span className="shopping-item__waiting" role="img" aria-label="venter på signal">
                  <Icon name="cloud-off" size={14} />
                </span>
              )}
            </span>
            {(item.note || storeName) && (
              <span className="shopping-item__note">
                {storeName && (
                  <span className="shopping-item__store">
                    <Icon name="basket" size={12} />
                    {storeName}
                  </span>
                )}
                {storeName && item.note && ' · '}
                {item.note}
              </span>
            )}
          </span>
        </button>
        {adder && <Avatar member={adder} faded={checked} hop={popping} />}
        <button
          type="button"
          className="shopping-item__amount"
          data-no-hold
          onClick={() => onAmount(item)}
          aria-label={`Antal ${item.name}: ${amount}`}
        >
          {amount}
        </button>
        <IconButton label={`Rediger ${item.name}`} className="shopping-item__more" data-no-hold onClick={() => onEdit(item)}>
          <Icon name="more" size={18} />
        </IconButton>
      </div>
    </SwipeRow>
  )
})
