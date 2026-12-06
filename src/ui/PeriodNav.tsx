import { Icon } from './Icon'
import { IconButton } from './Button'

interface Props {
  /** The period shown ("Denne uge", "November"). */
  title: string
  /** A muted line under it (dates, year). */
  sub: string
  prevLabel: string
  nextLabel: string
  onPrev: () => void
  onNext: () => void
  /** Tapping the title goes back to the current period; leave out while it is shown. */
  onReset?: () => void
  canPrev?: boolean
  canNext?: boolean
}

/** ‹ period › : step through weeks, months or years; tap the title to come back to now. */
export function PeriodNav({ title, sub, prevLabel, nextLabel, onPrev, onNext, onReset, canPrev = true, canNext = true }: Props) {
  return (
    <div className="ui-period">
      <IconButton label={prevLabel} onClick={onPrev} disabled={!canPrev}>
        <Icon name="chevron-left" size={20} />
      </IconButton>
      <button type="button" className="ui-period__label" onClick={onReset} disabled={!onReset}>
        <span>{title}</span>
        <span className="ui-period__sub">{sub}</span>
      </button>
      <IconButton label={nextLabel} onClick={onNext} disabled={!canNext}>
        <Icon name="chevron-right" size={20} />
      </IconButton>
    </div>
  )
}
