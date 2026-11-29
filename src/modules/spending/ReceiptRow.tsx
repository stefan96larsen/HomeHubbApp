import { Icon } from '../../ui'
import { formatKr } from './receipt'
import type { SpendingReceipt } from './types'

/** One receipt in a list: shop, date, total. Tap to open it. */
export function ReceiptRow({ receipt, onOpen }: { receipt: SpendingReceipt; onOpen: (r: SpendingReceipt) => void }) {
  const date = new Date(`${receipt.bought_on}T12:00:00`).toLocaleDateString('da-DK', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <li>
      <button type="button" className="spending-row" onClick={() => onOpen(receipt)}>
        <span className="spending-row__text">
          <span>{receipt.store_name || 'Anden butik'}</span>
          <span className="spending-row__meta">{date}</span>
        </span>
        <span className="spending-amount">{formatKr(receipt.total_ore)}</span>
        <span className="spending-chevron">
          <Icon name="chevron-right" size={16} strokeWidth={2} />
        </span>
      </button>
    </li>
  )
}
