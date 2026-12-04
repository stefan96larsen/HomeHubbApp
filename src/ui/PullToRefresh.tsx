import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Mascot } from './Mascot'

/** Visible pull (px) at which letting go refreshes. */
const TRIGGER = 64
/** Height (px) the indicator rests at while fetching. */
const HOLD = 60
/** The pull approaches this (px) but never reaches it: a soft rubber band instead of a hard stop. */
const MAX = 120
/** How stretchy the band is: the finger moves ~110 px to reach TRIGGER. */
const STRETCH = 144
/** The finger must move this far (px) down before it counts as a pull (a tap or a scroll stays one). */
const SLOP = 8
/** How long the toast cheers when the fetch is done, and how long the indicator takes to slide away (ms). */
const CHEER_MS = 380
const SETTLE_MS = 340
/** Shortest visible fetch, so a fast one still reads as "it happened". */
const MIN_BUSY_MS = 500

type Phase = 'idle' | 'pulling' | 'ready' | 'busy' | 'done'

interface Props {
  onRefresh: () => Promise<void>
  children: ReactNode
  /** Another screen is on top (Hjem, Settings): pulls are left alone. */
  disabled?: boolean
}

/** Finger distance → visible pull: follows the finger closely at first, then ever more slowly up to MAX. */
const band = (finger: number) => MAX * (1 - Math.exp(-Math.max(0, finger) / STRETCH))

/**
 * Pull down at the top of the page to reload. A small sleeping toast slides down with the finger, wakes up when
 * letting go will refresh, bobs while fetching and cheers when done. Only starts when the page is scrolled to the
 * top, the pull is mostly vertical (a sideways swipe on a row stays a swipe), and the touch isn't inside a sheet,
 * a full-screen layer, a sortable list or a field. The pull is painted straight to the DOM once per frame, so it
 * keeps up with the finger without re-rendering the page.
 */
export function PullToRefresh({ onRefresh, children, disabled = false }: Props) {
  const disabledRef = useRef(disabled)
  useEffect(() => {
    disabledRef.current = disabled
  }, [disabled])
  const [phase, setPhase] = useState<Phase>('idle')
  const indicatorRef = useRef<HTMLDivElement>(null)
  const figureRef = useRef<HTMLSpanElement>(null)
  const phaseRef = useRef<Phase>('idle')
  const start = useRef<{ x: number; y: number } | null>(null)
  const pulling = useRef(false)
  const distance = useRef(0)
  /** From letting go of a refresh until the indicator is gone again: no new pull meanwhile. */
  const locked = useRef(false)
  const onRefreshRef = useRef(onRefresh)
  useEffect(() => {
    onRefreshRef.current = onRefresh
  }, [onRefresh])

  useEffect(() => {
    let frame = 0
    const timers = new Set<number>()
    const later = (ms: number, fn: () => void) => {
      const t = window.setTimeout(() => {
        timers.delete(t)
        fn()
      }, ms)
      timers.add(t)
    }
    const go = (next: Phase) => {
      if (phaseRef.current === next) return
      phaseRef.current = next
      setPhase(next)
    }

    /** Draws a pull of `h` px; `settle` animates there (letting go), otherwise it follows the finger. */
    const paint = (h: number, settle: boolean) => {
      const el = indicatorRef.current
      const fig = figureRef.current
      if (!el || !fig) return
      // A data attribute, not a class: React rewrites className on every phase change and would drop it.
      el.toggleAttribute('data-settling', settle)
      const p = Math.min(1, h / TRIGGER)
      el.style.height = `${h}px`
      fig.style.opacity = String(Math.min(1, p * 1.4))
      fig.style.transform = `scale(${0.55 + 0.45 * p})`
    }

    const onStart = (e: TouchEvent) => {
      if (disabledRef.current || locked.current || window.scrollY > 0 || e.touches.length !== 1) return
      if (e.target instanceof Element) {
        // Sheets (panel and backdrop), full-screen layers, sortable lists and fields have their own gestures;
        // anything inert sits behind a layer.
        if (e.target.closest('.ui-sheet, .ui-sheet-backdrop, .ui-full, .ui-sortable, input, textarea, select, [inert]')) return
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
        if (Math.abs(dx) > Math.abs(dy) || dy < SLOP) {
          if (Math.abs(dx) > SLOP || dy < -SLOP) start.current = null // a sideways swipe or a scroll down
          return
        }
        pulling.current = true
        go('pulling')
      }
      // Turned into a sideways swipe (SwipePages switches page): drop the pull, so one finger never does both.
      if (Math.abs(dx) > Math.abs(dy)) {
        start.current = null
        pulling.current = false
        distance.current = 0
        paint(0, true)
        go('idle')
        return
      }
      // Counted from where the pull began, so the toast doesn't jump by the slop.
      distance.current = band(dy - SLOP)
      go(distance.current >= TRIGGER ? 'ready' : 'pulling')
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (pulling.current) paint(distance.current, false)
        })
    }

    const onEnd = (e: TouchEvent) => {
      // A cancelled touch (call, system gesture) abandons the pull instead of committing it.
      const pulled = pulling.current && e.type === 'touchend' ? distance.current : 0
      const wasPulling = pulling.current
      start.current = null
      pulling.current = false
      distance.current = 0
      if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      if (!wasPulling) {
        // A pull whose touchend never arrived (its element left the page mid-gesture) is closed by the next touch.
        if (!locked.current && phaseRef.current !== 'idle') {
          paint(0, true)
          go('idle')
        }
        return
      }
      if (pulled < TRIGGER) {
        paint(0, true)
        go('idle')
        return
      }
      locked.current = true
      paint(HOLD, true)
      go('busy')
      const minimum = new Promise((r) => later(MIN_BUSY_MS, () => r(undefined)))
      void Promise.all([onRefreshRef.current().catch(() => undefined), minimum]).finally(() => {
        go('done')
        later(CHEER_MS, () => {
          paint(0, true)
          later(SETTLE_MS, () => {
            go('idle')
            locked.current = false
          })
        })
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
      if (frame) cancelAnimationFrame(frame)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const mood = phase === 'done' ? 'jubel' : phase === 'idle' || phase === 'pulling' ? 'sover' : 'glad'
  return (
    <div className="ui-ptr">
      <div ref={indicatorRef} className={`ui-ptr__indicator is-${phase}`} role="status" aria-live="polite">
        <span ref={figureRef} className="ui-ptr__figure" aria-hidden="true">
          <Mascot mood={mood} size={44} />
        </span>
        <span className="sr-only">{phase === 'busy' ? 'Henter det nyeste…' : ''}</span>
      </div>
      {children}
    </div>
  )
}
