import { useState } from 'react'
import { Bars, Button, Card, Meter, ProgressSteps } from '../../ui'
import { everyText, type Cheapest, type Due, type PriceChange } from './items'
import { formatKr } from './receipt'
import { WEEKDAYS, roughOre, type Bar, type Pace, type Step, type StoreTotal, type Weekdays } from './stats'
import { capitalize } from '../../core/text'

// The Forbrug insight cards (docs/archive/HOMIE-PLAN.md phase 8). Each is shown only when its numbers hold
// (stats.ts decides); the page puts them in order.

const kr = (ore: number) => formatKr(ore, true)

/** This month against a normal month: spent so far, where a normal month is today, and the forecast. */
export function PaceLine({ pace }: { pace: Pace }) {
  if (pace.forecast === null || pace.typicalByNow === null) return null
  const scale = Math.max(pace.forecast, pace.typicalMonth ?? 0, pace.spent, 1)
  return (
    <div className="spending-pace">
      <Meter value={pace.spent / scale} marker={pace.typicalByNow / scale} label="Brugt indtil nu" />
      <p className="muted small">
        Med jeres tempo lander I på ca. <b className="spending-pace__forecast">{kr(roughOre(pace.forecast))}</b>. Stregen er, hvor I plejer
        at være på denne dag ({kr(roughOre(pace.typicalByNow))}).
      </p>
    </div>
  )
}

/** Week by week (or month by month in År): tap a bar to see it against the average. */
export function TrendCard({ title, bars }: { title: string; bars: Bar[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  const full = bars.filter((b) => b.covered && !b.partial)
  const average = full.length >= 2 ? Math.round(full.reduce((s, b) => s + b.ore, 0) / full.length) : null
  // Until something is tapped: the last finished bar (this week/month has only just begun).
  const fallback = [...bars].reverse().find((b) => !b.partial) ?? bars[bars.length - 1]
  const selected = bars.find((b) => b.key === picked) ?? fallback
  const info = !selected
    ? ''
    : selected.partial
      ? `${selected.label} indtil nu: ${kr(selected.ore)}`
      : !selected.covered
        ? `${capitalize(selected.label)}: ${kr(selected.ore)} (før I scannede alt)`
        : average !== null
          ? `${capitalize(selected.label)}: ${kr(selected.ore)} · ${kr(Math.abs(selected.ore - average))} ${selected.ore >= average ? 'over' : 'under'} snit`
          : `${capitalize(selected.label)}: ${kr(selected.ore)}`
  return (
    <Card title={title}>
      <p className="spending-info" aria-live="polite">
        {info}
      </p>
      <Bars
        label={title}
        bars={bars.map((b) => ({
          key: b.key,
          label: b.partial ? `${b.label} indtil nu` : b.covered ? capitalize(b.label) : `${capitalize(b.label)}, ikke alt scannet`,
          short: b.short,
          value: b.ore,
          // Not over yet, or begun before the first receipt: drawn lighter, as the bar is too small.
          faded: b.partial || !b.covered,
        }))}
        selected={selected?.key ?? null}
        onSelect={setPicked}
        format={kr}
        average={average}
        averageLabel={average !== null ? `Snit ${kr(average)}` : undefined}
      />
    </Card>
  )
}

/** Every store in the period: what was spent there, and the average trip. */
export function StoresCard({ stores, period }: { stores: StoreTotal[]; period: string }) {
  const biggest = Math.max(1, ...stores.map((s) => s.ore))
  return (
    <Card title="Butikker" hint={`Hvad I har handlet for ${period}.`}>
      <ul className="spending-stores">
        {stores.map((s) => (
          <li key={s.name} className="spending-store">
            <span className="spending-store__name">{s.name}</span>
            <span className="spending-store__amount">
              <span className="muted small">{s.trips === 1 ? '1 tur' : `${s.trips} ture · snit ${kr(s.avg_ore)}`}</span>
              <span className="spending-amount">{kr(s.ore)}</span>
            </span>
            <span className="spending-store__meter">
              <Meter value={s.ore / biggest} label={`${s.name}: ${kr(s.ore)}`} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

const SHORT_DAYS = ['M', 'T', 'O', 'T', 'F', 'L', 'S']

/** Which weekdays the family shops on. */
export function WeekdaysCard({ days }: { days: Weekdays }) {
  const [picked, setPicked] = useState<number | null>(null)
  const index = picked ?? days.peak
  const ture = (n: number) => `${n} ${n === 1 ? 'tur' : 'ture'}`
  const info =
    index === null
      ? 'I handler ret jævnt over hele ugen.'
      : index === days.peak && picked === null
        ? `${capitalize(WEEKDAYS[index])} er jeres store indkøbsdag: ${days.counts[index]} af ${days.total} ture.`
        : `${capitalize(WEEKDAYS[index])}: ${days.counts[index]} af ${days.total} ture.`
  return (
    <Card title="Hvornår handler I">
      <p className="spending-info" aria-live="polite">
        {info}
      </p>
      <Bars
        label="Ture pr. ugedag"
        bars={days.counts.map((c, i) => ({ key: String(i), label: capitalize(WEEKDAYS[i]), short: SHORT_DAYS[i], value: c }))}
        selected={index === null ? null : String(index)}
        onSelect={(k) => setPicked(Number(k))}
        format={ture}
        axis="all"
      />
    </Card>
  )
}

/** "Toasten lærer jer at kende": what is ready, and when the rest comes. */
export function LearningCard({ weeks, receipts, steps }: { weeks: number; receipts: number; steps: Step[] }) {
  const so = `${weeks} ${weeks === 1 ? 'uge' : 'uger'} og ${receipts} ${receipts === 1 ? 'kvittering' : 'kvitteringer'} indtil videre`
  return (
    <Card title="Toasten lærer jer at kende" hint="Hellere ingen indsigt end en forkert. De kommer, når tallene holder.">
      <p className="muted small">{capitalize(so)}.</p>
      <ProgressSteps
        label="Indsigter"
        steps={steps.map((s) => ({ label: s.label, detail: s.ready ? 'Klar' : s.when, state: s.ready ? 'done' : 'todo' }))}
      />
    </Card>
  )
}

const price = (ore: number, unit: 'kg' | 'l' | null) => `${formatKr(ore)}${unit ? `/${unit}` : ''}`

/** Prisvagt: what moved clearly against its usual price lately. */
export function PriceWatchCard({ changes }: { changes: PriceChange[] }) {
  return (
    <Card title="Prisvagt" hint="Købt den sidste måned, sammenlignet med hvad varen plejer at koste.">
      <ul className="spending-stores">
        {changes.slice(0, 4).map((c) => (
          <li key={`${c.name}|${c.unit ?? ''}`} className="spending-store">
            <span className="spending-store__name">{c.name}</span>
            <span className="spending-store__amount">
              <span className="spending-amount">{price(c.now, c.unit)}</span>
              <span className="muted small">
                {c.pct > 0 ? '+' : '−'}
                {Math.abs(c.pct)} %
              </span>
            </span>
            <span className="spending-store__meter muted small">
              {c.pct > 0 ? 'Dyrere' : 'Billigere'} end før: {price(c.before, c.unit)}
              {c.store ? ` i ${c.store}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Hvor er det billigst: the regular items bought in more than one store. */
export function CheapestCard({ cheap }: { cheap: Cheapest }) {
  return (
    <Card
      title="Hvor er det billigst"
      hint={
        cheap.best
          ? `${cheap.best.store} er billigst på ${cheap.best.wins} af ${cheap.best.of} af jeres faste varer, I har købt flere steder.`
          : 'Jeres faste varer, som I har købt mere end ét sted.'
      }
    >
      <ul className="spending-stores">
        {cheap.items.map((c) => (
          <li key={`${c.name}|${c.unit ?? ''}`} className="spending-store">
            <span className="spending-store__name">{c.name}</span>
            <span className="spending-store__meter muted small">
              {c.prices.map((p) => `${p.store} ${price(p.ore, c.unit)}`).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Jeres rytme: what you usually have bought again by now, one tap onto the list. */
export function RhythmCard({
  due,
  onList,
  busy,
  onAdd,
}: {
  due: Due[]
  /** nameKey|unit keys already on the list. */
  onList: (d: Due) => boolean
  busy: string | null
  onAdd: (d: Due) => void
}) {
  return (
    <Card title="Jeres rytme" hint="Varer, I plejer at have købt igen nu.">
      <ul className="spending-stores">
        {due.map((d) => (
          <li key={d.key} className="spending-rhythm">
            <span className="spending-rhythm__text">
              <span className="spending-store__name">{d.name}</span>
              <span className="muted small">
                Køber I {everyText(d.every)} · sidst for {d.since} dage siden
              </span>
            </span>
            {onList(d) ? (
              <span className="muted small">På listen</span>
            ) : (
              <Button disabled={busy !== null} onClick={() => onAdd(d)} aria-label={`Tilføj ${d.name} til indkøbslisten`}>
                {busy === d.key ? 'Tilføjer…' : 'Tilføj'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
