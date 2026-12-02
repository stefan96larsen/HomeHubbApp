import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { PAGE_EDGE } from './SwipePages'

interface Props {
  children: ReactNode
  /** Called once the row has been swiped all the way to the left, or held (after it has animated away). */
  onSwipe: () => void
  /** Text revealed under the row while swiping, e.g. "Slet". */
  actionLabel: string
  className?: string
  /**
   * false = no swipe: on a page, a sideways swipe switches pages (SwipePages) instead. Use with `hold`.
   * Default true.
   */
  swipe?: boolean
  /** Holding a finger on the row (HOLD_MS, without moving) removes it too. */
  hold?: boolean
}

/** How far (share of the row width) a swipe must go before it counts. */
const THRESHOLD = 0.4
/** A quick flick counts too, even if it is short (px per ms). */
const FLICK = 0.6
/** How long (ms) to hold a finger still on a `hold` row to remove it. */
const HOLD_MS = 650
/** A touch this soon (ms) after the page scrolled is stopping the scroll, not holding a row. */
const AFTER_SCROLL_MS = 400

let lastScroll = 0
if (typeof window !== 'undefined')
  window.addEventListener('scroll', () => (lastScroll = performance.now()), { passive: true, capture: true })

/**
 * After a hold has removed a row, the finger's release must not tap whatever slides in under it (the next row).
 * Swallows clicks until shortly after that finger lifts.
 */
function swallowNextClick(pointerId: number) {
  const block = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    stop() // only that one click: the next real tap (Fortryd, the next row) goes through
  }
  let done = 0
  const stop = () => {
    window.removeEventListener('click', block, true)
    window.removeEventListener('pointerup', later, true)
    window.removeEventListener('pointercancel', later, true)
    window.clearTimeout(done)
  }
  /** That finger lifted: its click, if any, comes right after. */
  const later = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    window.clearTimeout(done)
    done = window.setTimeout(stop, 400)
  }
  window.addEventListener('click', block, true)
  window.addEventListener('pointerup', later, true)
  window.addEventListener('pointercancel', later, true)
  done = window.setTimeout(stop, 4000) // the release never came: don't swallow taps for ever
}

/**
 * List row that is deleted by swiping it to the left with a finger.
 * Vertical scrolling keeps working (touch-action: pan-y); a tap is ignored right
 * after a swipe so it doesn't also check the item off. When the swipe counts,
 * the row slides out and then folds its height away so the list closes up
 * smoothly instead of jumping. VoiceOver users get the same action through the
 * row's own buttons (e.g. the edit sheet's delete). With `hold`, holding a finger still
 * on the row removes it as well (the row presses in while held); with `swipe={false}` that
 * is the only gesture, so sideways swipes are free for the page.
 */
export function SwipeRow({ children, onSwipe, actionLabel, className, swipe = true, hold = false }: Props) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [width, setWidth] = useState(320)
  /** null = normal; a number = fixed pixel height while folding away (then 0). */
  const [height, setHeight] = useState<number | null>(null)
  const rowRef = useRef<HTMLLIElement>(null)
  const start = useRef<{ x: number; y: number; axis: 'x' | 'y' | null } | null>(null)
  const last = useRef({ x: 0, t: 0, v: 0 })
  const swiped = useRef(false)
  const [holding, setHolding] = useState(false)
  const holdTimer = useRef(0)
  const past = -dx > width * THRESHOLD

  const stopHold = () => {
    window.clearTimeout(holdTimer.current)
    holdTimer.current = 0
    setHolding(false)
  }
  useEffect(() => () => window.clearTimeout(holdTimer.current), [])

  const remove = (slide = true) => {
    const h = rowRef.current?.offsetHeight ?? 0
    if (slide) setDx(-width)
    setHeight(h)
    // Next frame: fold to 0 so the height transition runs from h.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setHeight(0)))
    window.setTimeout(onSwipe, 340)
  }

  return (
    <li
      ref={rowRef}
      className={['ui-swipe', !swipe && 'ui-swipe--still', holding && 'is-holding', height !== null && 'is-removing', className]
        .filter(Boolean)
        .join(' ')}
      style={height !== null ? { height } : undefined}
    >
      <div className={['ui-swipe__action', dx < 0 && 'is-visible', past && 'is-armed'].filter(Boolean).join(' ')} aria-hidden="true">
        <Icon name="trash" size={20} />
        {actionLabel}
      </div>
      <div
        className={`ui-swipe__content${dragging ? '' : ' is-settling'}`}
        style={dx ? { transform: `translate3d(${dx}px, 0, 0)` } : undefined}
        onPointerDown={(e) => {
          if (height !== null || (e.pointerType === 'mouse' && e.button !== 0)) return
          // On a page, a swipe from the screen's edge switches pages (SwipePages) instead of deleting the row.
          const edge = e.clientX < PAGE_EDGE || e.clientX > window.innerWidth - PAGE_EDGE
          if (swipe && edge && e.pointerType === 'touch' && !rowRef.current?.closest('.ui-sheet')) return
          // Not on the row's own small buttons (amount, ⋯: `data-no-hold`), and not to stop a scroll.
          const onButton = e.target instanceof Element && e.target.closest('[data-no-hold]')
          if (hold && e.pointerType !== 'mouse' && !onButton && performance.now() - lastScroll > AFTER_SCROLL_MS) {
            const pointerId = e.pointerId
            setHolding(true)
            holdTimer.current = window.setTimeout(() => {
              holdTimer.current = 0
              setHolding(false)
              swallowNextClick(pointerId) // no tap (tick) on letting go, on this row or the one sliding up under it
              remove(false)
            }, HOLD_MS)
          }
          start.current = { x: e.clientX, y: e.clientY, axis: null }
          last.current = { x: e.clientX, t: e.timeStamp, v: 0 }
          swiped.current = false
          setWidth(rowRef.current?.offsetWidth ?? 320)
        }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s) return
          const mx = e.clientX - s.x
          const my = e.clientY - s.y
          if (holdTimer.current && Math.hypot(mx, my) > 8) stopHold() // moving (scroll, page swipe) is not holding
          if (!swipe) return
          if (!s.axis) {
            if (Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) * 1.2) {
              s.axis = 'x'
              setDragging(true)
              e.currentTarget.setPointerCapture(e.pointerId)
            } else if (Math.abs(my) > 8) {
              s.axis = 'y'
            }
          }
          if (s.axis === 'x') {
            swiped.current = true
            const dt = e.timeStamp - last.current.t
            if (dt > 0) last.current = { x: e.clientX, t: e.timeStamp, v: (e.clientX - last.current.x) / dt }
            setDx(Math.min(0, mx))
          }
        }}
        onPointerUp={() => {
          stopHold()
          const wasX = start.current?.axis === 'x'
          start.current = null
          setDragging(false)
          if (!wasX) return
          const flicked = last.current.v < -FLICK && dx < -40
          if (past || flicked) remove()
          else setDx(0)
        }}
        onPointerCancel={() => {
          stopHold()
          start.current = null
          setDragging(false)
          setDx(0)
        }}
        onContextMenu={hold ? (e) => e.preventDefault() : undefined}
        onClickCapture={(e) => {
          if (swiped.current) {
            e.preventDefault()
            e.stopPropagation()
            swiped.current = false
          }
        }}
      >
        {children}
      </div>
    </li>
  )
}
