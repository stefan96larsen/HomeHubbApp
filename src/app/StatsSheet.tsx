import { useEffect, useState } from 'react'
import { SUPABASE_URL } from '../core/config'
import { Bars, Button, Card, Icon, Meter, NavRow, Notice, Sheet } from '../ui'
import {
  LIMITS,
  WARN_AT,
  count,
  dayBars,
  dayText,
  formatBytes,
  formatShare,
  growth,
  growthText,
  monthBars,
  pingText,
  type AppStats,
  type StatBar,
} from './stats'
import { useAppStats } from './useAppStats'

const PROJECT_REF = new URL(SUPABASE_URL).hostname.split('.')[0]
/** What the database can't see (egress, Worker requests, Workers AI) needs a secret key: the dashboards show it. */
const DASHBOARDS = [
  { label: 'Supabase: forbrug og egress', url: `https://supabase.com/dashboard/project/${PROJECT_REF}/usage` },
  { label: 'Cloudflare: Worker-kald', url: 'https://dash.cloudflare.com/?to=/:account/workers/services/view/homehubb/production/metrics' },
  { label: 'Cloudflare: Workers AI', url: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai' },
]

const open = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')

/**
 * Settings → Drift og brug (app owners only): how much of the free tier is used, that the keep-alive runs, and how
 * much Homie is used, across every family. Counts and sizes only (public.app_stats, 0032): never names, items,
 * amounts, or a split by family or person.
 */
export function StatsSheet({ onClose }: { onClose: () => void }) {
  const { stats, error, busy, load } = useAppStats()
  useEffect(() => {
    void load()
  }, [load])

  return (
    <Sheet
      title="Drift og brug"
      tall
      onClose={onClose}
      footer={
        <Button variant="secondary" wide disabled={busy} onClick={() => void load()}>
          <Icon name="refresh" size={18} />
          {busy ? 'Henter…' : 'Opdater'}
        </Button>
      }
    >
      {error && (
        <Notice mood="sover" title="Tallene kom ikke" alert>
          {error}
        </Notice>
      )}
      {!stats && !error && <p className="muted small">Henter…</p>}
      {stats && <Stats stats={stats} />}
    </Sheet>
  )
}

function Stats({ stats }: { stats: AppStats }) {
  const ping = pingText(stats.keepalive_at, new Date())
  const receiptsToday = stats.today_counts.receipts ?? 0
  const recipes = stats.totals.recipes ?? 0
  const grown = growth(stats.days, stats.today, stats.db_bytes, LIMITS.dbBytes)
  return (
    <div className="app-stats">
      <Card title="Gratis grænser" hint="Over 70 % skifter bjælken farve: så er det tid til at rydde op eller skifte plan.">
        <Limit label="Database" used={stats.db_bytes} limit={LIMITS.dbBytes} extra={grown ? growthText(grown) : undefined} />
        <Limit
          label="Billeder"
          used={stats.storage_bytes}
          limit={LIMITS.storageBytes}
          extra={stats.photos === 1 ? '1 kvitteringsbillede' : `${count(stats.photos)} kvitteringsbilleder`}
        />
        <p className="small">
          <b>{count(receiptsToday)}</b> {receiptsToday === 1 ? 'kvittering scannet' : 'kvitteringer scannet'} i dag
        </p>
        <p className="muted tiny">
          Hver scanning bruger Workers AI (10.000 neuroner om dagen, nulstilles kl. 1 om natten, kl. 2 om sommeren).
        </p>
      </Card>

      <Card title="Se i dashboardet" hint="Egress og Worker-forbrug kræver en hemmelig nøgle, så de vises kun dér." flush>
        {DASHBOARDS.map((d) => (
          <NavRow key={d.url} icon="external" label={d.label} onClick={() => open(d.url)} />
        ))}
      </Card>

      <Card title="Drift" flush>
        <NavRow
          icon="refresh"
          label="Sidste keep-alive"
          value={<span className={ping.late ? 'app-stats__late' : undefined}>{ping.text}</span>}
        />
        <NavRow icon="people" label="Familier" value={count(stats.families)} />
        <NavRow icon="people" label="Personer" value={count(stats.people)} />
      </Card>
      {ping.late && (
        <Notice mood="braendt" title="Keep-alive er ikke kørt i over to døgn" alert>
          Supabase pauser projektet efter en uge uden aktivitet. Tjek Workerens Cron Trigger i Cloudflare.
        </Notice>
      )}

      <Card title="Aktive personer">
        <div className="app-stats__trio">
          <Figure value={stats.active_day} label="24 timer" />
          <Figure value={stats.active_week} label="7 dage" />
          <Figure value={stats.active_month} label="30 dage" />
        </div>
        <Chart
          label="Aktive personer pr. dag"
          bars={dayBars(stats.days, 'active', stats.today, stats.active_day)}
          format={(v) => (v === 1 ? '1 person' : `${count(v)} personer`)}
          empty="Tallene samles én gang i døgnet, så grafen vokser fra i dag."
          axis="all"
        />
      </Card>

      <Card
        title="Gennem tiden"
        hint="Alle familier lagt sammen. Kun antal, aldrig hvad det er. Fortrudte og gentagne handlinger tæller med."
        flush
      >
        <NavRow icon="receipt" label="Kvitteringer scannet" value={count(stats.totals.receipts)} />
        <NavRow
          icon="basket"
          label={stats.items_since ? `Varer på listen (fra ${dayText(stats.items_since)})` : 'Varer på listen'}
          value={count(stats.totals.items)}
        />
        <NavRow icon="pot" label={recipes ? `Retter (${count(recipes)} fra et link)` : 'Retter'} value={count(stats.totals.dishes)} />
        <NavRow icon="checklist" label="Opgaver oprettet" value={count(stats.totals.todos)} />
        <NavRow icon="check" label="Opgaver løst" value={count(stats.totals.todos_done)} />
        <NavRow icon="wallet" label="Økonomiposter" value={count(stats.totals.economy)} />
      </Card>

      <Card title="Kvitteringer pr. måned">
        <Chart
          label="Kvitteringer pr. måned"
          bars={monthBars(stats.months, stats.today)}
          format={(v) => (v === 1 ? '1 kvittering' : `${count(v)} kvitteringer`)}
          empty={stats.totals.receipts ? 'Grafen kommer, når der er kvitteringer fra to måneder.' : 'Ingen kvitteringer endnu.'}
          axis="all"
        />
      </Card>

      <Card title="Største tabeller" flush>
        {stats.tables.map((t) => (
          <NavRow key={t.name} icon="lines" label={t.name} value={formatBytes(t.bytes)} />
        ))}
      </Card>

      <p className="muted tiny">
        Homie viser kun antal og størrelser for alle familier lagt sammen: aldrig navne, varer, butikker, beløb eller hvem der gjorde hvad.
        Med få familier kan du dog regne jeres egen andel fra.
      </p>
    </div>
  )
}

function Limit({ label, used, limit, extra }: { label: string; used: number; limit: number; extra?: string }) {
  const share = used / limit
  const warn = share >= WARN_AT
  return (
    <div className="app-stats__limit">
      <p className="app-stats__limit-head">
        <span>{label}</span>
        <span className={`small${warn ? ' app-stats__late' : ' muted'}`}>
          {formatBytes(used)} af {formatBytes(limit)} · {formatShare(share)}
        </span>
      </p>
      <Meter value={share} warn={warn} label={`${label}: ${formatShare(share)} brugt`} />
      {extra && <p className="muted tiny">{extra}</p>}
    </div>
  )
}

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <p className="app-stats__figure">
      <b>{count(value)}</b>
      <span className="muted tiny">{label}</span>
    </p>
  )
}

/** A Bars chart with the picked (or last) bar spelled out above it. */
function Chart({
  label,
  bars,
  format,
  empty,
  axis,
}: {
  label: string
  bars: StatBar[]
  format: (v: number) => string
  empty: string
  axis?: 'ends' | 'all'
}) {
  const [picked, setPicked] = useState<string | null>(null)
  if (bars.length < 2) return <p className="muted small">{empty}</p>
  const selected = bars.find((b) => b.key === picked) ?? bars[bars.length - 1]
  return (
    <>
      <p className="app-stats__info small" aria-live="polite">
        {selected.label}: {format(selected.value)}
      </p>
      <Bars label={label} bars={bars} selected={selected.key} onSelect={setPicked} format={format} axis={axis} />
    </>
  )
}
