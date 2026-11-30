import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

/** How far (px) the finger must pull before letting go refreshes. */
const TRIGGER = 70
const MAX = 110

interface Props {
  onRefresh: () => Promise<void>
  children: ReactNode
}

/**
 * Pull down at the top of the page to reload. Only starts when the page is
 * scrolled to the top, the pull is mostly vertical (a sideways swipe on a row
 * stays a swipe), and the touch isn't inside a sheet, a sortable list or a field.
 */
export function PullToRefresh({ onRefresh, children }: Props) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const pulling = useRef(false)
  const distance = useRef(0)
  const busyRef = useRef(false)

  useEffect(() => {
    const onStart = (e: TouchEvent) => {
      if (busyRef.current || window.scrollY > 0 || e.touches.length !== 1) return
      if (e.target instanceof Element) {
        // Sheets (panel and backdrop), sortable lists and fields have their own gestures.
        if (e.target.closest('.ui-sheet, .ui-sheet-backdrop, .ui-sortable, input, textarea, select')) return
        // A nested list that is scrolled down scrolls back up first.
        for (let el: Element | null = e.target; el && el !== document.body; el = el.parentElement)
          if (el.scrollTop > 0 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return
      }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      pulling.current = false
    }
    const onMove = (e: TouchEvent) => {
      if (!start.current) return
      const dx = e.touches[0].clientX - start.current.x
      const dy = e.touches[0].clientY - start.current.y
      if (!pulling.current) {
        if (Math.abs(dx) > Math.abs(dy) || dy < 8) {
          if (Math.abs(dx) > 8 || dy < -8) start.current = null // a sideways swipe or a scroll down
          return
        }
        pulling.current = true
      }
      distance.current = Math.min(MAX, Math.max(0, dy * 0.5))
      setPull(distance.current)
    }
    const onEnd = (e: TouchEvent) => {
      if (busyRef.current) return // only the finished refresh collapses the spinner
      // A cancelled touch (call, system gesture) abandons the pull instead of committing it.
      const pulled = pulling.current && e.type === 'touchend' ? distance.current : 0
      start.current = null
      pulling.current = false
      distance.current = 0
      if (pulled < TRIGGER) {
        setPull(0)
        return
      }
      busyRef.current = true
      setBusy(true)
      setPull(TRIGGER * 0.7)
      const minimum = new Promise((r) => setTimeout(r, 450)) // long enough to see that it happened
      void Promise.all([onRefresh(), minimum]).finally(() => {
        busyRef.current = false
        setBusy(false)
        setPull(0)
      })
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [onRefresh])

  const ready = pull >= TRIGGER
  return (
    <div className="ui-ptr">
      <div
        className={`ui-ptr__indicator${busy ? ' is-busy' : ''}${ready ? ' is-ready' : ''}${pull > 0 && !busy ? ' is-pulling' : ''}`}
        style={{ height: pull, opacity: pull > 0 ? Math.min(1, pull / TRIGGER) : 0 }}
        role="status"
        aria-live="polite"
      >
        <span className="ui-ptr__icon" style={{ transform: busy ? undefined : `rotate(${Math.min(180, (pull / TRIGGER) * 180)}deg)` }}>
          <Icon name={busy ? 'refresh' : 'chevron-down'} size={20} />
        </span>
        <span className="sr-only">{busy ? 'Henter det nyeste…' : ''}</span>
      </div>
      {children}
    </div>
  )
}
