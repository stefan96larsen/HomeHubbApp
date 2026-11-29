import { useEffect, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** Fixed tall height (for lists/search), instead of fitting the content. */
  tall?: boolean
  /** Extra element in the header, left of "Færdig". */
  headerExtra?: ReactNode
  /** Stays fixed above the scrolling body (e.g. a search field). */
  toolbar?: ReactNode
  footer?: ReactNode
  /** Label of the close button (default "Færdig"; use "Annuller" when closing discards a choice). */
  closeLabel?: string
}

/** Bottom sheet: the one way to show details or a secondary task over a page. */
export function Sheet({ title, onClose, children, tall = false, headerExtra, toolbar, footer, closeLabel = 'Færdig' }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="ui-sheet-backdrop" onClick={onClose}>
      <div
        className={`ui-sheet${tall ? ' ui-sheet--tall' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-sheet__handle" />
        <div className="ui-sheet__head">
          <h2>{title}</h2>
          {headerExtra}
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={onClose}>
            {closeLabel}
          </button>
        </div>
        {toolbar}
        <div className="ui-sheet__body">{children}</div>
        {footer && <div className="ui-sheet__foot">{footer}</div>}
      </div>
    </div>
  )
}
