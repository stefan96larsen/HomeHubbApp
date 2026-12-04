import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import { IconButton } from './Button'
import { Icon } from './Icon'

interface Props {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  placeholder: string
  /** What the field is for, for VoiceOver (e.g. "Tilføj vare"). */
  label: string
  /** The add button's label (default "Tilføj"). */
  addLabel?: string
  /** false greys the add button out (nothing to add yet). */
  canAdd: boolean
  inputRef?: Ref<HTMLInputElement>
  /** Extra input attributes (focus handlers, maxLength …). */
  inputProps?: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'placeholder' | 'aria-label'>
  /** In the pill, left of the field (e.g. a favourites button). */
  start?: ReactNode
  /** In the pill, between the field and the add button (e.g. a guessed category). */
  end?: ReactNode
  /** Above the pill (e.g. suggestions while typing). */
  above?: ReactNode
}

/**
 * A page's "add" bar in the thumb zone: a pill with a field and the amber + button, fixed to the bottom of the screen.
 * Put it in the page's <PageBar>. Enter (or "Færdig" on the iPhone keyboard) adds too.
 */
export function AddBar({
  value,
  onChange,
  onSubmit,
  placeholder,
  label,
  addLabel = 'Tilføj',
  canAdd,
  inputRef,
  inputProps,
  start,
  end,
  above,
}: Props) {
  return (
    <div className="ui-addbar">
      {above}
      <form
        className={`ui-addbar__form${start ? '' : ' ui-addbar__form--plain'}`}
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit()
        }}
      >
        {start}
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="on"
          {...inputProps}
        />
        {end}
        <IconButton type="submit" tone="accent" className="ui-addbar__add" label={addLabel} disabled={!canAdd}>
          <Icon name="plus" size={20} strokeWidth={2.4} />
        </IconButton>
      </form>
    </div>
  )
}
