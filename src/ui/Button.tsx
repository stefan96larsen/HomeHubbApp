import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'md' | 'sm'
  wide?: boolean
}

/** The only button style in the app. Use `IconButton` for icon-only buttons. */
export function Button({ variant = 'secondary', size = 'md', wide = false, className, type = 'button', ...rest }: Props) {
  const classes = ['ui-btn', `ui-btn--${variant}`, size === 'sm' && 'ui-btn--sm', wide && 'ui-btn--wide', className].filter(Boolean)
  return <button type={type} className={classes.join(' ')} {...rest} />
}

interface IconProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: what the button does, for VoiceOver. */
  label: string
  tone?: 'default' | 'accent'
}

/** Square 44×44 tap target for an icon from the kit's <Icon> set. */
export function IconButton({ label, tone = 'default', className, type = 'button', ...rest }: IconProps) {
  const classes = ['ui-icon-btn', tone === 'accent' && 'ui-icon-btn--accent', className].filter(Boolean)
  return <button type={type} aria-label={label} title={label} className={classes.join(' ')} {...rest} />
}
