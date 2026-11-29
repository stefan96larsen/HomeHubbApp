import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Icon } from './Icon'
import { moveItem, shiftFor, targetIndex } from './sortable'

interface Props<T> {
  items: T[]
  getKey: (item: T) => string
  /** Name of the item, for VoiceOver ("Flyt Mejeri & æg"). */
  getLabel: (item: T) => string
  renderItem: (item: T, index: number) => ReactNode
  /** Called once, on drop, with the items in their new order. */
  onReorder: (items: T[]) => void
  /** What the list is, for VoiceOver. */
  label: string
}

interface Drag {
  from: number
  startY: number
  lastY: number
  startScroll: number
  centers: number[]
  height: number
  scroller: HTMLElement
  raf: number
}

/** Nearest scrolling ancestor (a sheet body, or the page itself). */
function scrollerOf(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

const EDGE = 72 // px from the top/bottom edge where the list starts scrolling by itself

/**
 * Reorder a list by dragging the ≡ handle (like Reminders on iPhone). The other
 * rows slide aside while you drag; the list scrolls by itself near the edges;
 * the new order is reported once, on drop. Keyboard: focus a handle and use ↑/↓.
 */
export function SortableList<T>({ items, getKey, getLabel, renderItem, onReorder, label }: Props<T>) {
  const listRef = useRef<HTMLUListElement>(null)
  const drag = useRef<Drag | null>(null)
  const [view, setView] = useState<{ from: number; to: number; dy: number; height: number } | null>(null)

  useEffect(() => () => cancelAnimationFrame(drag.current?.raf ?? 0), [])

  const measure = () => {
    const d = drag.current
    if (!d) return
    const dy = d.lastY - d.startY + (d.scroller.scrollTop - d.startScroll)
    setView({ from: d.from, to: targetIndex(d.centers, d.from, d.centers[d.from] + dy), dy, height: d.height })
  }

  const autoScroll = () => {
    const d = drag.current
    if (!d) return
    const page = d.scroller === document.scrollingElement || d.scroller === document.documentElement
    const rect = page ? { top: 0, bottom: window.innerHeight } : d.scroller.getBoundingClientRect()
    let speed = 0
    if (d.lastY < rect.top + EDGE) speed = -Math.ceil((rect.top + EDGE - d.lastY) / 5)
    else if (d.lastY > rect.bottom - EDGE) speed = Math.ceil((d.lastY - rect.bottom + EDGE) / 5)
    if (speed) {
      d.scroller.scrollTop += speed
      measure()
    }
    d.raf = requestAnimationFrame(autoScroll)
  }

  const start = (e: PointerEvent<HTMLButtonElement>, index: number) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || !listRef.current) return
    e.preventDefault()
    const rows = [...listRef.current.children] as HTMLElement[]
    const scroller = scrollerOf(listRef.current)
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      from: index,
      startY: e.clientY,
      lastY: e.clientY,
      startScroll: scroller.scrollTop,
      centers: rows.map((r) => r.offsetTop + r.offsetHeight / 2),
      height: rows[index]?.offsetHeight ?? 0,
      scroller,
      raf: requestAnimationFrame(autoScroll),
    }
    measure()
  }

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return
    drag.current.lastY = e.clientY
    measure()
  }

  const end = () => {
    const d = drag.current
    if (!d) return
    cancelAnimationFrame(d.raf)
    const dy = d.lastY - d.startY + (d.scroller.scrollTop - d.startScroll)
    const to = targetIndex(d.centers, d.from, d.centers[d.from] + dy)
    drag.current = null
    setView(null)
    if (to !== d.from) onReorder(moveItem(items, d.from, to))
  }

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null
    if (to === null || to < 0 || to >= items.length) return
    e.preventDefault()
    onReorder(moveItem(items, index, to))
  }

  return (
    <ul ref={listRef} className={`ui-sortable${view ? ' is-sorting' : ''}`} aria-label={label}>
      {items.map((item, i) => {
        const dragging = view?.from === i
        const offset = view ? (dragging ? view.dy : shiftFor(i, view.from, view.to) * view.height) : 0
        return (
          <li
            key={getKey(item)}
            className={`ui-sortable__row${dragging ? ' is-dragging' : ''}`}
            style={offset ? { transform: `translate3d(0, ${offset}px, 0)` } : undefined}
          >
            <div className="ui-sortable__content">{renderItem(item, i)}</div>
            <button
              type="button"
              className="ui-sortable__handle"
              aria-label={`Flyt ${getLabel(item)} (pil op/ned)`}
              onPointerDown={(e) => start(e, i)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onKeyDown={(e) => onKey(e, i)}
            >
              <Icon name="grip" size={20} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
