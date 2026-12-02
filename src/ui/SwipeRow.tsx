import { useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { PAGE_EDGE } from './SwipePages'

interface Props {
  children: ReactNode
  /** Called once the row has been swiped all the way to the left (after it has animated away). */
  onSwipe: () => void
  /** Text revealed under the row while swiping, e.g. "Slet". */
  actionLabel: string
  className?: string
}

/** How far (share of the row width) a swipe must go before it counts. */
const THRESHOLD = 0.4
/** A quick flick counts too, even if it is short (px per ms). */
const FLICK = 0.6

/**
 * List row that is deleted by swiping it to the left with a finger.
 * Vertical scrolling keeps working (touch-action: pan-y); a tap is ignored right
 * after a swipe so it doesn't also check the item off. When the swipe counts,
 * the row slides out and then folds its height away so the list closes up
 * smoothly instead of jumping. VoiceOver users get the same action through the
 * row's own buttons (e.g. the edit sheet's delete).
 */
export function SwipeRow({ children, onSwipe, actionLabel, className }: Props) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [width, setWidth] = useState(320)
  /** null = normal; a number = fixed pixel height while folding away (then 0). */
  const [height, setHeight] = useState<number | null>(null)
  const rowRef = useRef<HTMLLIElement>(null)
  const start = useRef<{ x: number; y: number; axis: 'x' | 'y' | null } | null>(null)
  const last = useRef({ x: 0, t: 0, v: 0 })
  const swiped = useRef(false)
  const past = -dx > width * THRESHOLD

  const remove = () => {
    const h = rowRef.current?.offsetHeight ?? 0
    setDx(-width)
    setHeight(h)
    // Next frame: fold to 0 so the height transition runs from h.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setHeight(0)))
    window.setTimeout(onSwipe, 340)
  }

  return (
    <li
      ref={rowRef}
      className={['ui-swipe', height !== null && 'is-removing', className].filter(Boolean).join(' ')}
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
          if (edge && e.pointerType === 'touch' && !rowRef.current?.closest('.ui-sheet')) return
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
          const wasX = start.current?.axis === 'x'
          start.current = null
          setDragging(false)
          if (!wasX) return
          const flicked = last.current.v < -FLICK && dx < -40
          if (past || flicked) remove()
          else setDx(0)
        }}
        onPointerCancel={() => {
          start.current = null
          setDragging(false)
          setDx(0)
        }}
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
