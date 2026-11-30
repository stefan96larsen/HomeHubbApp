import { useEffect, useState } from 'react'
import { Icon } from './Icon'

export interface ProgressStep {
  label: string
  /** Short extra line, e.g. "12 ingredienser fundet". */
  detail?: string
  state: 'done' | 'active' | 'todo'
}

/**
 * A short checklist for work that takes a while (reading a recipe, a receipt…): ticked steps,
 * the current one with a spinner, the rest greyed. Screen readers hear the current step.
 */
export function ProgressSteps({ steps, label }: { steps: ProgressStep[]; label: string }) {
  const current = steps.find((s) => s.state === 'active')
  const text = current ? `${current.label}${current.detail ? `. ${current.detail}` : ''}` : ''
  // Screen readers often skip the text a live region is born with, so it is filled in a frame later.
  const [said, setSaid] = useState('')
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSaid(text))
    return () => cancelAnimationFrame(frame)
  }, [text])
  return (
    <div className="ui-steps">
      <ol aria-label={label}>
        {steps.map((s) => (
          <li key={s.label} className={`ui-steps__item is-${s.state}`} aria-current={s.state === 'active' ? 'step' : undefined}>
            <span className="ui-steps__mark" aria-hidden="true">
              {s.state === 'done' ? (
                <Icon name="check" size={14} strokeWidth={2.4} />
              ) : (
                s.state === 'active' && <span className="ui-steps__spinner" />
              )}
            </span>
            <span className="ui-steps__text">
              <span className="ui-steps__label">{s.label}</span>
              {s.detail && <span className="ui-steps__detail">{s.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  )
}
