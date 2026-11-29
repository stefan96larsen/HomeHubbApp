import { useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

interface Props {
  children: ReactNode
  /** Called once the row has been swiped all the way to the left. */
  onSwipe: () => void
  /** Text revealed under the row while swiping, e.g. "Slet". */
  actionLabel: string
  className?: string
}

/** How far (share of the row width) a swipe must go before it counts. */
const THRESHOLD = 0.4

/**
 * List row that is deleted by swiping it to the left with a finger.
 * Vertical scrolling keeps working (touch-action: pan-y); a tap is ignored right
 * after a swipe so it doesn't also check the item off. VoiceOver users get the
 * same action through the row's own buttons (e.g. the edit sheet's delete).
 */
export function SwipeRow({ children, onSwipe, actionLabel, className }: Props) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const rowRef = useRef<HTMLLIElement>(null)
  const start = useRef<{ x: number; y: number; axis: 'x' | 'y' | null } | null>(null)
  const swiped = useRef(false)

  const [width, setWidth] = useState(320)
  const past = -dx > width * THRESHOLD

  return (
    <li ref={rowRef} className={['ui-swipe', className].filter(Boolean).join(' ')}>
      <div className={['ui-swipe__action', dx < 0 && 'is-visible', past && 'is-armed'].filter(Boolean).join(' ')} aria-hidden="true">
        <Icon name="trash" size={20} />
        {actionLabel}
      </div>
      <div
        className={`ui-swipe__content${dragging ? '' : ' is-settling'}`}
        style={{ transform: `translateX(${dx}px)` }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          start.current = { x: e.clientX, y: e.clientY, axis: null }
          swiped.current = false
          setWidth(rowRef.current?.offsetWidth ?? 320)
        }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s) return
          const mx = e.clientX - s.x
          const my = e.clientY - s.y
          if (!s.axis) {
            if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.2) {
              s.axis = 'x'
              setDragging(true)
              e.currentTarget.setPointerCapture(e.pointerId)
            } else if (Math.abs(my) > 10) {
              s.axis = 'y'
            }
          }
          if (s.axis === 'x') {
            swiped.current = true
            setDx(Math.min(0, mx))
          }
        }}
        onPointerUp={() => {
          const wasX = start.current?.axis === 'x'
          start.current = null
          setDragging(false)
          if (!wasX) return
          if (past) {
            setDx(-width)
            window.setTimeout(onSwipe, 160)
          } else {
            setDx(0)
          }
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
