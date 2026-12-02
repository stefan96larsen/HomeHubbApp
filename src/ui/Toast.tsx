import { createPortal } from 'react-dom'
import { usePageActive } from './pageActive'

/**
 * Short message above the bottom bar, optionally with one action (e.g. "Fortryd").
 * Rendered on <body> above sheets, so a message is never hidden behind one; while a sheet is open
 * it moves to the top of the screen, clear of the sheet's buttons. Waits while its page is hidden (SwipePages).
 */
export function Toast({ message, actionLabel, onAction }: { message: string; actionLabel?: string; onAction?: () => void }) {
  if (!usePageActive()) return null
  return createPortal(
    <div className="ui-toast" role="status" aria-live="polite">
      <span className="ui-toast__text">{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="ui-toast__action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>,
    document.body,
  )
}
