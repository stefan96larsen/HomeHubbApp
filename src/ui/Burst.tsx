/** A few toast crumbs flying out of a ticked check mark (plays once on mount, under 1 s). */
const ANGLES = [15, 75, 135, 195, 255, 315]

export function Burst() {
  return (
    <span className="ui-burst" aria-hidden="true">
      {ANGLES.map((deg) => (
        <span key={deg} className="ui-burst__arm" style={{ transform: `rotate(${deg}deg)` }}>
          <span className="ui-burst__crumb" />
        </span>
      ))}
    </span>
  )
}
