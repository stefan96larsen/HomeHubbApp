import { useEffect, useRef, type ReactNode } from 'react'

/** A swipe that starts this close (px) to the screen's side switches pages even on a row that swipes itself. */
export const PAGE_EDGE = 24
/** Swipe further than this share of the width, or flick faster than FLICK (px/ms), to switch. */
const COMMIT = 0.25
const FLICK = 0.4
/** A flick only counts if the finger was still moving this recently (ms) when it let go. */
const FLICK_RECENT = 80
/** The finger must move this far (px) before it is decided whether it is a sideways swipe or a scroll. */
const SLOP = 10
/** How long the old page takes to slide away (ms); the new one slides in by CSS (`.ui-swipepages__page`). */
const OUT_MS = 180

interface Props {
  index: number
  count: number
  /** Goes to another page; `dir` 1 = the next one (swiped to the left), -1 = the previous one. Wraps around. */
  onChange: (index: number, dir: 1 | -1) => void
  /** Which way the last change went, so the new page slides in from that side; null on first show (no slide). */
  dir: 1 | -1 | null
  /** The current page. */
  children: ReactNode
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** A field is being typed in (keyboard up): a swipe must not throw the draft away by leaving the page. */
function typing(): boolean {
  const el = document.activeElement
  return el instanceof HTMLElement && (el.matches('input, textarea, select') || el.isContentEditable)
}

/** The element itself or an ancestor scrolls sideways (a chip row, a chart): that swipe is its own. */
function inSideScroller(el: Element | null): boolean {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

/**
 * Swipe left or right anywhere on the page to go to the next or previous page; the list wraps around. The page
 * follows the finger, slides away when the swipe counts and the new page slides in from the side it came from.
 * The page moves with `left` (position: relative), not a transform: a transform would re-anchor the page's
 * `position: fixed` bottom bars to the page, so they would slide out of view. Left alone: sheets, full-screen layers, fields, sortable lists, rows that swipe themselves (swipe-to-delete) and
 * anything that scrolls sideways, except when the swipe starts at the very edge of the screen (PAGE_EDGE); and no
 * swipe at all while a field has the keyboard up.
 */
export function SwipePages({ index, count, onChange, dir, children }: Props) {
  const pageRef = useRef<HTMLDivElement>(null)
  const state = useRef({ index, count, onChange })
  useEffect(() => {
    state.current = { index, count, onChange }
  }, [index, count, onChange])

  useEffect(() => {
    let start: { x: number; y: number; axis: 'x' | 'y' | null } | null = null
    let dx = 0
    let last = { x: 0, t: 0, v: 0 }
    let frame = 0
    let leaving = false
    let timer = 0

    const paint = (x: number, settle: boolean) => {
      const el = pageRef.current
      if (!el) return
      el.toggleAttribute('data-settling', settle)
      el.style.left = x ? `${x}px` : ''
      el.style.opacity = x ? String(1 - Math.min(0.5, Math.abs(x) / window.innerWidth)) : ''
    }

    const onStart = (e: TouchEvent) => {
      start = null
      if (leaving) return
      // A swipe whose touchend never arrived (its element left the page mid-gesture) is put back by the next touch.
      if (pageRef.current?.style.left) paint(0, true)
      if (state.current.count < 2 || e.touches.length !== 1 || typing()) return
      const t = e.touches[0]
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('.ui-sheet, .ui-sheet-backdrop, .ui-full, .ui-sortable, input, textarea, select, [inert]')) return
      const edge = t.clientX < PAGE_EDGE || t.clientX > window.innerWidth - PAGE_EDGE
      if (!edge && (target?.closest('.ui-swipe') || inSideScroller(target))) return
      start = { x: t.clientX, y: t.clientY, axis: null }
      dx = 0
      last = { x: t.clientX, t: e.timeStamp, v: 0 }
    }

    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) return
      const t = e.touches[0]
      const mx = t.clientX - start.x
      const my = t.clientY - start.y
      if (!start.axis) {
        if (Math.abs(mx) > SLOP && Math.abs(mx) > Math.abs(my) * 1.3) start.axis = 'x'
        else if (Math.abs(my) > SLOP) start.axis = 'y'
        if (start.axis !== 'x') return
        // Swiped again while the page was still sliding in: stop that, so the page follows the finger at once.
        pageRef.current?.classList.remove('is-from-next', 'is-from-prev')
      }
      if (start.axis !== 'x') return
      // Sideways now: the page must not scroll up and down along with it.
      if (e.cancelable) e.preventDefault()
      const dt = e.timeStamp - last.t
      if (dt > 0) last = { x: t.clientX, t: e.timeStamp, v: (t.clientX - last.x) / dt }
      // Counted from where the swipe was recognised, so the page doesn't jump by the slop.
      dx = mx - Math.sign(mx) * SLOP
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (start?.axis === 'x') paint(dx, false)
        })
    }

    const onEnd = (e: TouchEvent) => {
      const s = start
      start = null
      if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      if (!s || s.axis !== 'x') return
      const width = window.innerWidth
      // A quick start followed by a hold is not a flick: the last speed sample must be fresh.
      const flick = e.timeStamp - last.t < FLICK_RECENT && Math.abs(last.v) > FLICK && Math.sign(last.v) === Math.sign(dx)
      // A cancelled touch (call, system gesture) never switches.
      if (e.type !== 'touchend' || dx === 0 || (Math.abs(dx) < width * COMMIT && !flick)) {
        paint(0, true)
        return
      }
      const d: 1 | -1 = dx < 0 ? 1 : -1
      const from = state.current.index
      leaving = true
      paint(-d * width, true)
      timer = window.setTimeout(
        () => {
          leaving = false
          const { index: i, count: n, onChange: go } = state.current
          // A neighbour in the header was tapped meanwhile: that choice wins.
          if (i !== from) return
          go((i + d + n) % n, d)
        },
        reducedMotion() ? 0 : OUT_MS,
      )
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    // Not passive: once the swipe is sideways, it stops the page from scrolling vertically too.
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
      if (frame) cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [])

  return (
    <div className="ui-swipepages">
      <div key={index} ref={pageRef} className={`ui-swipepages__page${dir === 1 ? ' is-from-next' : dir === -1 ? ' is-from-prev' : ''}`}>
        {children}
      </div>
    </div>
  )
}
