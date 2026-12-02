import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePageActive } from './pageActive'
import { lockScroll } from './scrollLock'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** Fixed tall height (for lists/search), instead of fitting the content. */
  tall?: boolean
  /** Extra element in the header, left of the close button. */
  headerExtra?: ReactNode
  /** Stays fixed above the scrolling body (e.g. a search field). */
  toolbar?: ReactNode
  footer?: ReactNode
  /** Label of the close button (default "Færdig"; use "Annuller" when closing discards a choice). */
  closeLabel?: string
  /** Can't be closed (button, outside tap, Escape, drag) while true, e.g. while a request it started is running. */
  locked?: boolean
}

/** Drag further than this (px), or flick faster than FLICK (px/ms), to close. */
const DISTANCE = 90
const FLICK = 0.5
const OUT_MS = 220

/**
 * Bottom sheet: the one way to show details or a secondary task over a page.
 * Closes by tapping outside, the close button, Escape, or dragging the top part
 * (handle + title) down — like iOS. Every close slides the sheet away first.
 * Opened from a page that is hidden (SwipePages), it waits until that page is on screen again.
 */
export function Sheet(props: Props) {
  return usePageActive() ? <SheetLayer {...props} /> : null
}

function SheetLayer({
  title,
  onClose,
  children,
  tall = false,
  headerExtra,
  toolbar,
  footer,
  closeLabel = 'Færdig',
  locked = false,
}: Props) {
  const [dy, setDy] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [closing, setClosing] = useState(false)
  const drag = useRef<{ y: number; active: boolean } | null>(null)
  const last = useRef({ y: 0, t: 0, v: 0 })
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const lockedRef = useRef(locked)
  useEffect(() => {
    lockedRef.current = locked
  }, [locked])

  const closingRef = useRef(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    if (closingRef.current || lockedRef.current) return
    closingRef.current = true
    // Fields that save on blur must save now: iOS fires no blur when a focused field is removed.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && sheetRef.current?.contains(focused)) focused.blur()
    setClosing(true)
    window.setTimeout(() => onCloseRef.current(), OUT_MS)
  }, [])

  // The page behind must not scroll while the sheet is open (also when the sheet's own content is too short to scroll).
  useEffect(() => lockScroll(), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const transform = closing ? 'translate3d(0, 100%, 0)' : dy ? `translate3d(0, ${dy}px, 0)` : undefined

  // Rendered on <body>: a page's slide-in transform would otherwise offset this fixed layer.
  return createPortal(
    <div className={`ui-sheet-backdrop${closing ? ' is-closing' : ''}`} onClick={close}>
      <div
        ref={sheetRef}
        className={['ui-sheet', tall && 'ui-sheet--tall', !dragging && 'is-settling'].filter(Boolean).join(' ')}
        style={transform ? { transform } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="ui-sheet__grab"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return
            drag.current = { y: e.clientY, active: false }
            last.current = { y: e.clientY, t: e.timeStamp, v: 0 }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            const moved = e.clientY - d.y
            // Only take over after a real downward move, so taps on the header buttons still work.
            if (!d.active && moved > 6) {
              d.active = true
              setDragging(true)
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            if (!d.active) return
            const dt = e.timeStamp - last.current.t
            if (dt > 0) last.current = { y: e.clientY, t: e.timeStamp, v: (e.clientY - last.current.y) / dt }
            // Rubber band when pulled upwards.
            setDy(moved > 0 ? moved : moved / 4)
          }}
          onPointerUp={() => {
            const wasActive = drag.current?.active
            drag.current = null
            setDragging(false)
            if (!wasActive) return
            if ((dy > DISTANCE || last.current.v > FLICK) && !lockedRef.current) close()
            else setDy(0)
          }}
          onPointerCancel={() => {
            drag.current = null
            setDragging(false)
            setDy(0)
          }}
        >
          <div className="ui-sheet__handle" />
          <div className="ui-sheet__head">
            <h2>{title}</h2>
            {headerExtra}
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={close} disabled={locked}>
              {closeLabel}
            </button>
          </div>
        </div>
        {toolbar}
        <div className="ui-sheet__body">{children}</div>
        {footer && <div className="ui-sheet__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
