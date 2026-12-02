import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePageActive } from './pageActive'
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

/** The layer fades in over 0.2 s (`.ui-full`); what is behind is hidden once it is fully covered. */
const HIDE_AFTER_MS = 220

/**
 * A layer that fills the whole screen over the app (no tab bar, nothing behind it showing),
 * for things you look at for a while, like a recipe while cooking. Closes with the button or Escape.
 * Where the browser allows it (iPad, Android, desktop) it also asks for real full screen; on iPhone
 * the Home Screen app already has the whole screen. Opened from a hidden page (SwipePages), it waits for it.
 */
export function FullScreen(props: Props) {
  return usePageActive() ? <FullScreenLayer {...props} /> : null
}

function FullScreenLayer({ title, onClose, children, headerExtra, footer, closeLabel = 'Luk' }: Props) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    // Only the top layer handles Escape: the sheet it was opened from stays open underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      // In native full screen the browser uses Escape to leave it; the layer stays until the next press.
      if (!document.fullscreenElement) onCloseRef.current()
    }
    window.addEventListener('keydown', onKey, true)

    // Everything behind is inert (no focus, no taps, hidden from VoiceOver); focus moves in and back out on close.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const madeInert: HTMLElement[] = []
    for (const el of Array.from(document.body.children)) {
      if (el instanceof HTMLElement && el !== root && !el.inert) {
        el.inert = true
        madeInert.push(el)
      }
    }
    root?.focus()

    // …and, once the fade-in has covered it, hidden too. On iPhone, inert alone isn't enough: the scroll area of a
    // sheet underneath (and its drag-to-close strip) kept taking the finger, so swiping moved the sheet behind
    // instead of the recipe. Hidden layers keep their scroll position and come back as they were.
    const hidden: { el: HTMLElement; visibility: string }[] = []
    const hideTimer = window.setTimeout(() => {
      // Only what this layer made inert: a layer underneath restores its own, whatever order they close in.
      for (const el of madeInert) {
        hidden.push({ el, visibility: el.style.visibility })
        el.style.visibility = 'hidden'
      }
    }, HIDE_AFTER_MS)

    // The page behind must not scroll along.
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    let closed = false
    let entered = false
    const doc = document.documentElement
    if (typeof doc.requestFullscreen === 'function' && !document.fullscreenElement) {
      doc
        .requestFullscreen()
        .then(() => {
          entered = true
          if (closed) void document.exitFullscreen().catch(() => undefined) // closed while it was being granted
        })
        .catch(() => undefined) // not allowed here: the layer alone is fine
    }
    return () => {
      closed = true
      window.clearTimeout(hideTimer)
      window.removeEventListener('keydown', onKey, true)
      hidden.forEach(({ el, visibility }) => (el.style.visibility = visibility))
      madeInert.forEach((el) => (el.inert = false))
      document.body.style.overflow = overflow
      if (entered && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      opener?.focus()
    }
  }, [])

  return createPortal(
    <div ref={rootRef} className="ui-full" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <header className="ui-full__head">
        <h2>{title}</h2>
        {headerExtra}
        <Button variant="ghost" onClick={onClose}>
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
