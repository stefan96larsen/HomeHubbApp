import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageActive } from './pageActive'

/** A swipe that starts this close (px) to the screen's side switches pages even on a row that swipes itself. */
export const PAGE_EDGE = 24
/** Swipe further than this share of the width, or flick faster than FLICK (px/ms), to switch. */
const COMMIT = 0.3
const FLICK = 0.35
/** A flick only counts if the finger was still moving this recently (ms) when it let go. */
const FLICK_RECENT = 80
/** The finger must move this far (px) before it is decided whether it is a sideways swipe or a scroll. */
const SLOP = 10
/** Slide after letting go (ms): the rest of the way at the finger's speed, within these bounds. */
const SLIDE_MIN = 160
const SLIDE_MAX = 320
/** A page chosen in the header slides in this far (share of the width) and fades in. */
const TAP_SHIFT = 0.24
const TAP_MS = 260
/** iOS-like deceleration for every slide. */
const EASE = 'cubic-bezier(0.25, 1, 0.5, 1)'

/**
 * Where a page's bottom bar goes (PageBar): a layer next to the page, never inside it. A page is moved with a
 * transform while swiping, and a transform would re-anchor a `position: fixed` bar inside it to the (tall) page, so
 * it would slide out of view. The layer itself is fixed to the bottom of the screen, so the bar stays there when the
 * layer slides along with its page.
 * undefined = not on a swipeable page (render in place); null = the layer isn't mounted yet.
 */
const BarSlot = createContext<HTMLElement | null | undefined>(undefined)

/** A page's fixed bottom bar (add bar, scan bar). Inside SwipePages it is shown in the page's bar layer. */
export function PageBar({ children }: { children: ReactNode }) {
  const slot = useContext(BarSlot)
  if (slot === undefined) return <>{children}</>
  return slot ? createPortal(children, slot) : null
}

export interface SwipePage {
  key: string
  node: ReactNode
  /** Mounted from the start, even before it is shown and while the pages are hidden (work that must not wait). */
  keep?: boolean
}

interface Props {
  pages: SwipePage[]
  index: number
  /** Goes to another page; `dir` 1 = the next one (swiped to the left), -1 = the previous one. Wraps around. */
  onChange: (index: number, dir: 1 | -1) => void
  /** Which way the last change went; a change that didn't come from a swipe (a tap in the header) slides in from that side. */
  dir: 1 | -1 | null
  /** Off screen (another area, Hjem or Settings is shown): pages stay mounted but inactive, gestures are left alone. */
  hidden?: boolean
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

/** Clears everything a swipe painted on a page or bar layer. */
function reset(el: HTMLElement | null | undefined) {
  if (!el) return
  el.removeAttribute('data-peek')
  el.style.transform = ''
  el.style.top = ''
  el.style.opacity = ''
  el.style.transition = ''
}

type Register = (kind: 'page' | 'bar', i: number, el: HTMLDivElement | null) => void

/** One page and its bar layer; nothing until the page is first shown or peeked at. */
function Frame({
  i,
  active,
  mounted,
  children,
  register,
}: {
  i: number
  active: boolean
  mounted: boolean
  children: ReactNode
  register: Register
}) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const pageRef = useCallback((el: HTMLDivElement | null) => register('page', i, el), [register, i])
  const setBar = useCallback(
    (el: HTMLDivElement | null) => {
      setSlot(el)
      register('bar', i, el)
    },
    [register, i],
  )
  if (!mounted) return null
  return (
    <>
      <div ref={pageRef} className={`ui-swipepages__page${active ? ' is-active' : ''}`} inert={!active} aria-hidden={!active || undefined}>
        <PageActive.Provider value={active}>
          <BarSlot.Provider value={slot}>{children}</BarSlot.Provider>
        </PageActive.Provider>
      </div>
      <div ref={setBar} className={`ui-swipepages__bar${active ? ' is-active' : ''}`} inert={!active} aria-hidden={!active || undefined} />
    </>
  )
}

/**
 * The app's pages side by side: swipe left or right anywhere to go to the next or previous page (wrapping around).
 * A page is mounted the first time it is shown or peeked at (so a page nobody opens loads nothing) and then stays
 * mounted, so from then on the neighbour is already there: it slides in right next to the page under the
 * finger, at the place it was scrolled to, and the switch itself is instant (no reload, no blank frame). Pages
 * move with transforms (smooth on the GPU); their bottom bars live in a layer beside them (PageBar) and slide along.
 * Left alone: sheets, full-screen layers, fields, sortable lists, rows that swipe themselves (SwipeRow) and anything
 * that scrolls sideways, except when the swipe starts at the very edge of the screen (PAGE_EDGE); and no swipe at
 * all while a field has the keyboard up.
 */
export function SwipePages({ pages, index, onChange, dir, hidden = false }: Props) {
  const count = pages.length
  const rootRef = useRef<HTMLDivElement>(null)
  const pageEls = useRef<(HTMLDivElement | null)[]>([])
  const barEls = useRef<(HTMLDivElement | null)[]>([])
  /** Set by the gesture: a page that mounts mid-swipe (its first peek) is painted in at once. */
  const onMounted = useRef<() => void>(() => {})
  const register = useCallback<Register>((kind, i, el) => {
    ;(kind === 'page' ? pageEls : barEls).current[i] = el
    if (el) onMounted.current()
  }, [])
  /** Where each page was scrolled to when last shown, so it comes back there. */
  const scrolls = useRef<number[]>([])
  /** The index change came from a finished swipe: it is already in place, no slide-in. */
  const swiped = useRef(false)
  /** Pages mounted so far (shown or peeked at). */
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => {
    const first = new Set(pages.flatMap((p, i) => (p.keep ? [i] : [])))
    return hidden ? first : first.add(index)
  })
  const mount = useCallback((i: number) => setMounted((m) => (m.has(i) ? m : new Set(m).add(i))), [])
  if (!hidden && !mounted.has(index)) setMounted(new Set(mounted).add(index)) // shown (e.g. chosen in the header): keep it
  const state = useRef({ index, count, onChange, mount, hidden })
  useEffect(() => {
    state.current = { ...state.current, count, onChange }
  }, [count, onChange])
  // Coming back on screen: back to where the page was scrolled to. Hidden: ignore scrolls and swipes (they are
  // another screen's).
  useLayoutEffect(() => {
    state.current.hidden = hidden
    if (!hidden) window.scrollTo(0, scrolls.current[state.current.index] ?? 0)
  }, [hidden])

  // Remember the scroll position of the page on screen.
  useEffect(() => {
    const onScroll = () => {
      if (state.current.hidden) return
      scrolls.current[state.current.index] = window.scrollY
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // After a switch: clear what the swipe painted, put the page back where it was scrolled to, and (for a tap in the
  // header) slide it in. Before paint, so no frame shows the old position.
  const shown = useRef(index)
  useLayoutEffect(() => {
    state.current.index = index // before scrolling: that scroll event belongs to the new page
    if (shown.current === index) return
    shown.current = index
    for (const el of [...pageEls.current, ...barEls.current]) reset(el)
    // A field on the page that just went away keeps the keyboard up (and would block swipes): let it go.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.closest('.ui-swipepages__page:not(.is-active), .ui-swipepages__bar:not(.is-active)'))
      focused.blur()
    window.scrollTo(0, scrolls.current[index] ?? 0)
    const fromSwipe = swiped.current
    swiped.current = false
    if (fromSwipe || !dir || reducedMotion()) return
    for (const el of [pageEls.current[index], barEls.current[index]])
      el?.animate(
        [
          { transform: `translate3d(${dir * TAP_SHIFT * 100}%, 0, 0)`, opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: TAP_MS, easing: EASE },
      )
  }, [index, dir])

  useEffect(() => {
    let start: { x: number; y: number; axis: 'x' | 'y' | null } | null = null
    let dx = 0
    let last = { x: 0, t: 0, v: 0 }
    let frame = 0
    let busy = false
    let timer = 0
    /** The neighbour currently peeking in (-1 = previous, 1 = next). */
    let peekSide: 1 | -1 | 0 = 0

    const width = () => rootRef.current?.clientWidth || window.innerWidth
    const at = (side: 1 | -1) => {
      const { index: i, count: n } = state.current
      return (i + side + n) % n
    }
    const unpeek = () => {
      if (!peekSide) return
      const j = at(peekSide)
      reset(pageEls.current[j])
      reset(barEls.current[j])
      peekSide = 0
    }
    /** Shows the neighbour on `side`, lined up so it appears exactly as it will once it is the page. */
    const peek = (side: 1 | -1) => {
      if (peekSide === side) return
      unpeek()
      peekSide = side
      const j = at(side)
      const page = pageEls.current[j]
      if (!page) {
        // Never shown yet: mount it now; the next frame of the swipe shows it.
        peekSide = 0
        state.current.mount(j)
        return
      }
      page.style.top = `${window.scrollY - (scrolls.current[j] ?? 0)}px`
      page.setAttribute('data-peek', '')
      barEls.current[j]?.setAttribute('data-peek', '')
    }

    /** Paints the swipe at `x` px; with `ms` it animates there. */
    const paint = (x: number, ms = 0) => {
      const w = width()
      if (x) peek(x < 0 ? 1 : -1)
      const transition = ms ? `transform ${ms}ms ${EASE}` : ''
      const i = state.current.index
      const page = pageEls.current[i]
      const bar = barEls.current[i]
      if (page) {
        page.style.transition = transition
        page.style.transform = x ? `translate3d(${x}px, 0, 0)` : ''
      }
      if (bar) {
        bar.style.transition = transition
        bar.style.transform = page?.style.transform ?? ''
      }
      if (!peekSide) return
      const j = at(peekSide)
      const other = pageEls.current[j]
      const otherBar = barEls.current[j]
      if (other) {
        other.style.transition = transition
        other.style.transform = `translate3d(${x + peekSide * w}px, 0, 0)`
      }
      if (otherBar) {
        otherBar.style.transition = transition
        otherBar.style.transform = other?.style.transform ?? ''
      }
    }

    // A neighbour mounted for its first peek: show it under the finger now, not at the finger's next move.
    onMounted.current = () => {
      if (start?.axis === 'x' && !frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (start?.axis === 'x') paint(dx)
        })
    }

    const onStart = (e: TouchEvent) => {
      start = null
      if (busy || state.current.hidden) return
      // A swipe whose touchend never arrived (its element left the page mid-gesture) is put back by the next touch.
      if (peekSide || pageEls.current[state.current.index]?.style.transform) {
        paint(0)
        unpeek()
      }
      if (state.current.count < 2 || e.touches.length !== 1 || typing()) return
      const t = e.touches[0]
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('.ui-sheet, .ui-sheet-backdrop, .ui-full, .ui-sortable, input, textarea, select, [inert]')) return
      const edge = t.clientX < PAGE_EDGE || t.clientX > window.innerWidth - PAGE_EDGE
      if (!edge && (target?.closest('.ui-swipe:not(.ui-swipe--still)') || inSideScroller(target))) return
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
        const i = state.current.index
        for (const el of [pageEls.current[i], barEls.current[i]]) el?.getAnimations().forEach((a) => a.finish()) // still sliding in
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
          if (start?.axis === 'x') paint(dx)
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
      const w = width()
      // A quick start followed by a hold is not a flick: the last speed sample must be fresh.
      const fresh = e.timeStamp - last.t < FLICK_RECENT
      const fast = fresh && Math.abs(last.v) > FLICK
      const flick = fast && Math.sign(last.v) === Math.sign(dx)
      const speed = fresh ? Math.abs(last.v) : 0
      const time = (distance: number) =>
        reducedMotion() ? 0 : Math.round(Math.min(SLIDE_MAX, Math.max(SLIDE_MIN, speed ? distance / speed : SLIDE_MAX)))
      busy = true
      // A cancelled touch (call, system gesture), a flick back or a short swipe slides back.
      if (e.type !== 'touchend' || dx === 0 || (fast && !flick) || (Math.abs(dx) < w * COMMIT && !flick)) {
        const ms = time(Math.abs(dx))
        paint(0, ms)
        timer = window.setTimeout(() => {
          busy = false
          paint(0)
          unpeek()
        }, ms)
        return
      }
      const d: 1 | -1 = dx < 0 ? 1 : -1
      const from = state.current.index
      const ms = time(w - Math.abs(dx))
      paint(-d * w, ms)
      timer = window.setTimeout(() => {
        busy = false
        const { index: i, count: n, onChange: go } = state.current
        // A neighbour in the header was tapped meanwhile: that choice wins.
        if (i !== from) {
          paint(0)
          unpeek()
          return
        }
        peekSide = 0 // the layout effect clears every page once the new one is in place
        swiped.current = true
        go((i + d + n) % n, d)
      }, ms)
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
      onMounted.current = () => {}
    }
  }, [])

  return (
    <div ref={rootRef} className="ui-swipepages" hidden={hidden}>
      {pages.map((p, i) => (
        <Frame key={p.key} i={i} active={!hidden && i === index} mounted={mounted.has(i)} register={register}>
          {p.node}
        </Frame>
      ))}
    </div>
  )
}
