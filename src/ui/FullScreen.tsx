import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** Extra element in the top bar, left of the close button. */
  headerExtra?: ReactNode
  /** Stays fixed at the bottom (thumb zone), e.g. previous/next. */
  footer?: ReactNode
  closeLabel?: string
}

/**
 * A layer that fills the whole screen over the app (no tab bar, nothing behind it showing),
 * for things you look at for a while, like a recipe while cooking. Closes with the button or Escape.
 * Where the browser allows it (iPad, Android, desktop) it also asks for real full screen; on iPhone
 * the Home Screen app already has the whole screen.
 */
export function FullScreen({ title, onClose, children, headerExtra, footer, closeLabel = 'Luk' }: Props) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    // The page behind must not scroll along.
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    let entered = false
    const root = document.documentElement
    if (typeof root.requestFullscreen === 'function' && !document.fullscreenElement) {
      root
        .requestFullscreen()
        .then(() => {
          entered = true
        })
        .catch(() => undefined) // not allowed here: the layer alone is fine
    }
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      if (entered && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    }
  }, [])

  return createPortal(
    <div className="ui-full" role="dialog" aria-modal="true" aria-label={title}>
      <header className="ui-full__head">
        <h2>{title}</h2>
        {headerExtra}
        <Button variant="ghost" size="sm" onClick={onClose}>
          {closeLabel}
        </Button>
      </header>
      <div className="ui-full__body">
        <div className="ui-full__content">{children}</div>
      </div>
      {footer && <div className="ui-full__foot">{footer}</div>}
    </div>,
    document.body,
  )
}
