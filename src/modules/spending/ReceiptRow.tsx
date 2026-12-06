import { Icon } from '../../ui'
import { formatKr } from './receipt'
import { NO_STORE } from './stats'
import type { SpendingReceipt } from './types'

/** One receipt in a list: shop, date, total (or `amount`, a part of it). Tap to open it. */
export function ReceiptRow({
  receipt,
  amount = receipt.total_ore,
  onOpen,
}: {
  receipt: SpendingReceipt
  amount?: number
  onOpen: (r: SpendingReceipt) => void
}) {
  const when = new Date(`${receipt.bought_on}T12:00:00`)
  // Show the year when it isn't this year, so a misread date is easy to spot.
  const date = when.toLocaleDateString('da-DK', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(when.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  })
  return (
    <li>
      <button type="button" className="spending-row" onClick={() => onOpen(receipt)}>
        <span className="spending-row__text">
          <span>{receipt.store_name || NO_STORE}</span>
          <span className="spending-row__meta">{date}</span>
        </span>
        <span className="spending-amount">{formatKr(amount)}</span>
        <span className="spending-chevron">
          <Icon name="chevron-right" size={16} strokeWidth={2} />
        </span>
      </button>
    </li>
  )
}
