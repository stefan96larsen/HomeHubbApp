/**
 * Homie's mascot: a kawaii toast. One drawing, many figures (who you are), moods (what is happening)
 * and a hat: the season's by default (Højtidspynt, core/holiday.ts), `hat={null}` for none. Colours
 * come from the --toast-* tokens via .ui-mascot classes, so the drawing itself holds no colour literals. Decorative by default (aria-hidden); pass `label` when
 * the figure itself carries meaning.
 *
 * Where it may appear (docs/UI-GUIDE.md → The toast mascot): empty, finished, loading, failed, or when tapped.
 * Never in the middle of the list while shopping, except as the small avatar.
 */
import { useHolidayHat } from '../core/holiday'
import type { MascotHat, MascotKind, MascotMood } from './mascotNames'

const BREAD = 'M25 52C14 48 15 28 33 27C38 19 62 19 67 27C85 28 86 48 75 52V77Q75 84 68 84H32Q25 84 25 77Z'

export function Mascot({
  kind = 'toast',
  mood = 'glad',
  hat: hatProp,
  size = 96,
  label,
  className,
}: {
  kind?: MascotKind
  mood?: MascotMood
  hat?: MascotHat | null
  size?: number
  label?: string
  className?: string
}) {
  const season = useHolidayHat()
  const hat = hatProp === undefined ? season : hatProp
  const rye = kind === 'bedstefar' || kind === 'bedstemor'
  const kid = kind === 'dreng' || kind === 'pige'
  const teen = kind === 'teen-dreng' || kind === 'teen-pige'
  const baby = kind === 'baby'
  const moustache = kind === 'bedstefar'
  const lashes = mood === 'glad' && (kind === 'mama' || kind === 'pige' || kind === 'teen-pige' || kind === 'bedstemor')
  const scale = kid ? 0.84 : teen ? 0.93 : 1
  const body = rye ? 'rye' : mood === 'braendt' ? 'braendt' : kid ? 'kid' : 'bread'
  const classes = ['ui-mascot', `ui-mascot--${body}`, kind === 'teen-pige' && 'ui-mascot--lilac', className].filter(Boolean).join(' ')

  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <g transform={`translate(50 ${baby ? 60 : 62}) scale(${scale}) translate(-50 -62)`}>
        {kind === 'bedstemor' && <circle className="ui-mascot__bun" cx="50" cy="17" r="9" strokeWidth="2" />}
        {kind === 'pige' && (
          <>
            <circle className="ui-mascot__pigtail" cx="17" cy="40" r="7.5" />
            <circle className="ui-mascot__pigtail" cx="83" cy="40" r="7.5" />
            <circle className="ui-mascot__bow" cx="23.5" cy="43" r="2.6" />
            <circle className="ui-mascot__bow" cx="76.5" cy="43" r="2.6" />
          </>
        )}

        {baby ? (
          <>
            <circle className="ui-mascot__baby" cx="50" cy="60" r="27" strokeWidth="4" />
            <path className="ui-mascot__baby-curl" d="M50 33q-7-6 0-10q6 2 1 6" strokeWidth="2.8" strokeLinecap="round" />
          </>
        ) : (
          <path className="ui-mascot__bread" d={BREAD} strokeWidth="5" strokeLinejoin="round" />
        )}

        {rye && (
          <g className="ui-mascot__seed">
            <ellipse cx="34" cy="38" rx="1.6" ry="2.6" transform="rotate(30 34 38)" />
            <ellipse cx="66" cy="36" rx="1.6" ry="2.6" transform="rotate(-20 66 36)" />
            <ellipse cx="50" cy="30" rx="1.6" ry="2.6" />
            <ellipse cx="34" cy="76" rx="1.6" ry="2.6" transform="rotate(50 34 76)" />
            <ellipse cx="66" cy="77" rx="1.6" ry="2.6" transform="rotate(-40 66 77)" />
          </g>
        )}
        {kind === 'toast' && mood !== 'braendt' && (
          <rect className="ui-mascot__butter" x="55" y="33" width="15" height="10" rx="3.5" strokeWidth="2" transform="rotate(-12 62 38)" />
        )}
        {kind === 'papa' && (
          <>
            <path
              className="ui-mascot__hair"
              d="M21 40C15 28 22 20 33 22C39 13 63 13 68 21C80 19 88 29 81 41C78 35 73 32 67 33C69 29 66 26 62 26C60 31 54 34 47 33C49 30 48 27 46 26C41 31 34 33 27 33C25 35 22 37 21 40Z"
            />
            <path className="ui-mascot__hair-shine" d="M38 19C45 15 55 15 62 18" strokeWidth="1.8" strokeLinecap="round" />
          </>
        )}
        {kind === 'dreng' && <path className="ui-mascot__cowlick" d="M48 23q-3-9 6-11q-5 5-1 9" strokeWidth="3" strokeLinecap="round" />}
        {kind === 'mama' && (
          // Under a hat the bow moves down to the side, so it stays visible.
          <g transform={hat ? 'translate(-7 13)' : undefined}>
            <path className="ui-mascot__bow" d="M31 27L22 21V33Z" />
            <path className="ui-mascot__bow" d="M31 27L40 21V33Z" />
            <circle className="ui-mascot__knot" cx="31" cy="27" r="3" />
          </g>
        )}

        {/* Eyes */}
        {(mood === 'glad' || mood === 'braendt') && (
          <>
            <ellipse className="ui-mascot__ink" cx="41" cy="58" rx="3.6" ry="4.4" />
            <ellipse className="ui-mascot__ink" cx="59" cy="58" rx="3.6" ry="4.4" />
            <circle className="ui-mascot__shine" cx="42.2" cy="56.4" r="1.3" />
            <circle className="ui-mascot__shine" cx="60.2" cy="56.4" r="1.3" />
          </>
        )}
        {mood === 'sover' && <path className="ui-mascot__line" d="M37 58q4 4 8 0M55 58q4 4 8 0" strokeWidth="2.6" strokeLinecap="round" />}
        {mood === 'jubel' && <path className="ui-mascot__line" d="M37 59q4-5 8 0M55 59q4-5 8 0" strokeWidth="2.8" strokeLinecap="round" />}
        {lashes && <path className="ui-mascot__line" d="M37.6 55l-3-2.2M62.4 55l3-2.2" strokeWidth="1.8" strokeLinecap="round" />}
        {rye && (
          <g className="ui-mascot__glasses" strokeWidth="2">
            <circle cx="41" cy="58" r="7" />
            <circle cx="59" cy="58" r="7" />
            <path d="M48 58h4" />
          </g>
        )}

        {/* Mouth */}
        {mood === 'glad' && !baby && !moustache && (
          <path className="ui-mascot__line" d="M47 65q3 3 6 0" strokeWidth="2.2" strokeLinecap="round" />
        )}
        {(mood === 'sover' || (mood === 'glad' && baby)) && <ellipse className="ui-mascot__ink" cx="50" cy="66" rx="2.3" ry="1.8" />}
        {mood === 'jubel' && !moustache && (
          <>
            <path className="ui-mascot__ink" d="M45 64h10q0 6-5 6t-5-6z" />
            <path className="ui-mascot__tongue" d="M47.5 68q2.5-1.6 5 0" strokeWidth="1.8" strokeLinecap="round" />
          </>
        )}
        {mood === 'braendt' && <path className="ui-mascot__line" d="M44 66q3-3 6 0t6 0" strokeWidth="2.2" strokeLinecap="round" />}
        {moustache && (
          <path
            className="ui-mascot__moustache"
            d="M40 66.5c3-3.2 7-3.2 10-.5c3-2.7 7-2.7 10 .5c-3.5 2.5-7 2.2-10 .2c-3 2-6.5 2.3-10-.2z"
          />
        )}
        <ellipse className="ui-mascot__blush" cx="33" cy="64" rx="4" ry="2.4" />
        <ellipse className="ui-mascot__blush" cx="67" cy="64" rx="4" ry="2.4" />

        {teen && (
          <g className="ui-mascot__phones">
            <path d="M17 54C17 16 83 16 83 54" strokeWidth="5" strokeLinecap="round" fill="none" />
            <rect x="10" y="47" width="11" height="19" rx="5.5" />
            <rect x="79" y="47" width="11" height="19" rx="5.5" />
          </g>
        )}
        {hat === 'nissehue' && (
          <>
            <path className="ui-mascot__hat" d="M29 24C30 10 44 3 58 5C68 6 76 12 82 22C84 26 85 30 84 33C81 28 77 26 73 26L71 24Z" />
            <circle className="ui-mascot__trim" cx="85" cy="34" r="5" />
            <rect className="ui-mascot__trim" x="25" y="19" width="50" height="10" rx="5" transform="rotate(-6 50 24)" />
          </>
        )}
      </g>
      {mood === 'braendt' && (
        <path className="ui-mascot__smoke" d="M74 20q-4-5 0-10t0-10M84 26q-4-5 0-10" strokeWidth="2.6" strokeLinecap="round" />
      )}
      {mood === 'sover' && (
        // The Santa hat's bobble sits top right, so under a hat the z's float up on the left.
        <g className="ui-mascot__zzz">
          <text x={hat ? 16 : 76} y="24" fontSize="13">
            z
          </text>
          <text x={hat ? 8 : 86} y="13" fontSize="9">
            z
          </text>
        </g>
      )}
    </svg>
  )
}
