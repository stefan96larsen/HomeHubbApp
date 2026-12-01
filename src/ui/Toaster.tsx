import { Mascot } from './Mascot'

/**
 * The toaster with Homie's toast. `pop`: the toast jumps out cheering once (a finished list).
 * `loading`: the toast bobs in the slot and it steams (app start, fetching, reading a receipt).
 */
export function Toaster({ mode, label, caption }: { mode: 'pop' | 'loading'; label?: string; caption?: string }) {
  if (caption)
    return (
      <div className="ui-toaster-wrap">
        <Toaster mode={mode} label={label} />
        <p className="muted">{caption}</p>
      </div>
    )
  return (
    <div className={`ui-toaster ui-toaster--${mode}`} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {mode === 'loading' && (
        <svg className="ui-toaster__steam" width="80" height="40" viewBox="0 0 80 40">
          <path d="M20 36q-6-8 0-16t0-16" />
          <path d="M40 36q-6-8 0-16t0-16" />
          <path d="M60 36q-6-8 0-16t0-16" />
        </svg>
      )}
      <div className="ui-toaster__slot">
        <div className="ui-toaster__toast">
          <Mascot mood={mode === 'pop' ? 'jubel' : 'glad'} size={96} />
        </div>
      </div>
      <svg className="ui-toaster__body" width="170" height="100" viewBox="0 0 170 100">
        <rect className="ui-toaster__shell" x="8" y="10" width="140" height="78" rx="26" strokeWidth="3" />
        <rect className="ui-toaster__lever" x="148" y={mode === 'loading' ? 58 : 34} width="14" height="9" rx="4" strokeWidth="2.5" />
        <path
          className="ui-mascot__line"
          d={mode === 'loading' ? 'M64 48q5-5 10 0M86 48q5-5 10 0' : 'M64 46q5 5 10 0M86 46q5 5 10 0'}
          strokeWidth="3"
          strokeLinecap="round"
        />
        <ellipse className="ui-mascot__blush" cx="56" cy="57" rx="5" ry="3" />
        <ellipse className="ui-mascot__blush" cx="104" cy="57" rx="5" ry="3" />
        <rect className="ui-toaster__foot" x="28" y="88" width="18" height="8" rx="3" />
        <rect className="ui-toaster__foot" x="110" y="88" width="18" height="8" rx="3" />
      </svg>
    </div>
  )
}
