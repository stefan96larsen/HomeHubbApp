import { Icon } from './Icon'

interface Props {
  /** Page titles in order; the list wraps around (after the last comes the first). */
  titles: string[]
  index: number
  onChange: (index: number, dir: 1 | -1) => void
  /** Which way the last change went (1 = to the next page), so the title slides in from that side; null = no slide. */
  dir: 1 | -1 | null
}

/**
 * Compact page header for swipeable pages: the current page in the middle with dots for where you are, and the
 * neighbours' names on each side with an arrow, so you can see which way to swipe. Tapping a neighbour goes there too.
 */
export function PageNav({ titles, index, onChange, dir }: Props) {
  const n = titles.length
  const prev = (index - 1 + n) % n
  const next = (index + 1) % n
  // Two pages: each neighbour once, on the side it is on (not the same title on both sides).
  const showPrev = n > 2 || (n === 2 && index === 1)
  const showNext = n > 2 || (n === 2 && index === 0)
  return (
    <nav className="ui-pagenav" aria-label="Sider">
      {showPrev ? (
        <button type="button" className="ui-pagenav__side" onClick={() => onChange(prev, -1)} aria-label={`Forrige side: ${titles[prev]}`}>
          <Icon name="chevron-left" size={14} strokeWidth={2.4} />
          <span>{titles[prev]}</span>
        </button>
      ) : (
        <span />
      )}
      <div className="ui-pagenav__current">
        <h1
          key={index}
          className={`ui-pagenav__title${dir === 1 ? ' is-from-next' : dir === -1 ? ' is-from-prev' : ''}`}
          aria-current="page"
        >
          {titles[index]}
        </h1>
        {n > 1 && (
          <span className="ui-pagenav__dots" aria-hidden="true">
            {titles.map((t, i) => (
              <span key={t} className={i === index ? 'is-active' : undefined} />
            ))}
          </span>
        )}
      </div>
      {showNext ? (
        <button
          type="button"
          className="ui-pagenav__side ui-pagenav__side--next"
          onClick={() => onChange(next, 1)}
          aria-label={`Næste side: ${titles[next]}`}
        >
          <span>{titles[next]}</span>
          <Icon name="chevron-right" size={14} strokeWidth={2.4} />
        </button>
      ) : (
        <span />
      )}
    </nav>
  )
}
