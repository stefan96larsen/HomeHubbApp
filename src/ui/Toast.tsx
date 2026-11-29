/** Short message above the bottom bar, optionally with one action (e.g. "Fortryd"). */
export function Toast({ message, actionLabel, onAction }: { message: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="ui-toast" role="status" aria-live="polite">
      <span className="ui-toast__text">{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="ui-toast__action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}
