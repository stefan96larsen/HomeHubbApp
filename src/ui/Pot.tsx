/** The toast's kitchen buddy: a small smiling pot (Madplan's "I aften"). Decorative. */
export function Pot({ size = 72 }: { size?: number }) {
  return (
    <svg className="ui-pot" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path className="ui-pot__steam" d="M40 22q-5-6 0-12M52 22q-5-6 0-12M64 22q-5-6 0-12" strokeWidth="3" strokeLinecap="round" />
      <rect className="ui-pot__handle" x="8" y="46" width="16" height="9" rx="4.5" strokeWidth="2.5" />
      <rect className="ui-pot__handle" x="76" y="46" width="16" height="9" rx="4.5" strokeWidth="2.5" />
      <path className="ui-pot__body" d="M22 42H78V68Q78 84 62 84H38Q22 84 22 68Z" strokeWidth="3" strokeLinejoin="round" />
      <rect className="ui-pot__lid" x="18" y="34" width="64" height="8" rx="4" strokeWidth="2.5" />
      <rect className="ui-pot__lid" x="44" y="27" width="12" height="8" rx="3" strokeWidth="2.5" />
      <ellipse className="ui-mascot__ink" cx="41" cy="60" rx="3.4" ry="4.2" />
      <ellipse className="ui-mascot__ink" cx="59" cy="60" rx="3.4" ry="4.2" />
      <circle className="ui-mascot__shine" cx="42.2" cy="58.5" r="1.2" />
      <circle className="ui-mascot__shine" cx="60.2" cy="58.5" r="1.2" />
      <path className="ui-mascot__line" d="M46 67q4 3.5 8 0" strokeWidth="2.4" strokeLinecap="round" />
      <ellipse className="ui-mascot__blush" cx="32" cy="67" rx="4" ry="2.4" />
      <ellipse className="ui-mascot__blush" cx="68" cy="67" rx="4" ry="2.4" />
    </svg>
  )
}
