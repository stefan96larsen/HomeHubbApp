import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModuleProps } from '../../core/module'
import { Button, Dropdown, EmptyState, Icon, IconButton, Meter, PageBar, PeriodNav, Segmented, Toast, usePageActive } from '../../ui'
import { ArchiveSheet } from './ArchiveSheet'
import { ALL_CARDS, NO_CARD, defaultCardId, filterByCard, validFilter, type CardFilter } from './cards'
import { CardSheet } from './CardSheet'
import { CaptureSheet, MAX_PHOTOS } from './CaptureSheet'
import { CategorySheet, UnassignedSheet } from './CategorySheet'
import { scanReceipt } from '../../core/image'
import { addToList } from '../../core/listCache'
import { nameKey } from '../../core/amount'
import { useHome } from '../../core/home'
import { CheapestCard, LearningCard, PaceLine, PriceWatchCard, RhythmCard, StoresCard, TrendCard, WeekdaysCard } from './Insights'
import { buyDays, cheapest, dueItems, itemHistories, priceChanges, type Due } from './items'
import {
  categoryItems,
  isNow,
  isoDay,
  periodName,
  periodRange,
  previousRange,
  previousToDate,
  shiftPeriod,
  summarise,
  totalIn,
  unassigned,
  type PeriodKind,
  type SummaryCategory,
} from './periods'
import { categoryDeltas, monthBars, monthPace, readiness, storeTotals, weekBars, weekdays } from './stats'
import { formatKr } from './receipt'
import { ReceiptRow } from './ReceiptRow'
import { ReceiptSheet } from './ReceiptSheet'
import type { PaymentCard, SpendingLine, SpendingReceipt } from './types'
import { useListKeys } from './useListKeys'
import { useSpending } from './useSpending'

const PERIODS: { value: PeriodKind; label: string }[] = [
  { value: 'week', label: 'Uge' },
  { value: 'month', label: 'Måned' },
  { value: 'year', label: 'År' },
]
const SAME_TIME: Record<PeriodKind, string> = { week: 'sidste uge', month: 'sidste måned', year: 'sidste år' }
const THIS: Record<PeriodKind, string> = { week: 'denne uge', month: 'denne måned', year: 'i år' }
const STEP: Record<PeriodKind, [string, string]> = {
  week: ['Forrige uge', 'Næste uge'],
  month: ['Forrige måned', 'Næste måned'],
  year: ['Forrige år', 'Næste år'],
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export function SpendingPage({ householdId }: ModuleProps) {
  const s = useSpending(householdId)
  const { session } = useHome()
  const online = useOnline()
  const [kind, setKind] = useState<PeriodKind>('month')
  /** A day in the period shown (kept when switching Uge/Måned/År); null = today, so it follows the date. */
  const [anchor, setAnchor] = useState<string | null>(null)
  /** The category row (or "Ikke fordelt") whose purchases are open in a sheet. */
  const [openCat, setOpenCat] = useState<SummaryCategory | 'unassigned' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** Shown inside the receipt that was just scanned (a toast would be hidden behind it). */
  const [sheetWarning, setSheetWarning] = useState<string | null>(null)
  // The capture session: photos of one receipt, until "Læs kvittering".
  const [capture, setCapture] = useState<{ photos: string[]; reading: boolean; error: string | null; cardId: string | null } | null>(null)
  /** Overview filter: every receipt, one card's, or those without a card. */
  const [cardFilterRaw, setCardFilter] = useState<CardFilter>(ALL_CARDS)
  const cardFilter = validFilter(cardFilterRaw, s.cards)
  /** The card sheet: a card to change, 'new', or closed. */
  const [cardSheet, setCardSheet] = useState<PaymentCard | 'new' | null>(null)
  /** The last deleted receipt line, offered back with "Fortryd" for a few seconds. */
  const [deletedLine, setDeletedLine] = useState<SpendingLine | null>(null)
  // Messages' clocks run only while this page is on screen (SwipePages), so they wait to be read.
  const active = usePageActive()
  useEffect(() => {
    if (!deletedLine || !active) return
    const t = window.setTimeout(() => setDeletedLine(null), 5000)
    return () => window.clearTimeout(t)
  }, [deletedLine, active])
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!notice || !active) return
    const t = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(t)
  }, [notice, active])
  const report = (p: Promise<string | null>) => void p.then((err) => err && setNotice(err))
  /** While a receipt is open its errors show inside it (a toast would be hidden behind the sheet). */
  const reportInSheet = (p: Promise<string | null>) =>
    void p.then((err) => err && setSheetWarning((w) => (w && !w.includes(err) ? `${w} ${err}` : err)))

  const today = new Date()
  const at = anchor ? new Date(`${anchor}T12:00:00`) : today
  const range = periodRange(kind, at)
  const current = isNow(range, today)
  const name = periodName(kind, range, today)
  const inPeriod = current ? THIS[kind] : `i ${name.name}`
  const shown = useMemo(() => filterByCard(s.receipts, cardFilter), [s.receipts, cardFilter])
  const summary = useMemo(() => summarise(shown, s.categories, range), [shown, s.categories, range.start, range.end]) // eslint-disable-line react-hooks/exhaustive-deps
  // The first receipt (any card): there is nothing to step back to before it.
  const earliest = useMemo(
    () => s.receipts.reduce<string | null>((min, r) => (!min || r.bought_on < min ? r.bought_on : min), null),
    [s.receipts],
  )
  const step = (n: number) => {
    const next = shiftPeriod(kind, at, n)
    setAnchor(isNow(periodRange(kind, next), today) ? null : isoDay(next))
  }
  // Offline (or past 2,000 receipts) older receipts aren't on the phone: don't step into a period that is cut off.
  const canPrev = !!earliest && range.start > earliest && (!s.historyFrom || previousRange(kind, range).start >= s.historyFrom)
  const partial = !!s.historyFrom && range.start < s.historyFrom
  // This period so far against as far into the last one; a period that is over against the whole one before.
  const previous = current ? previousToDate(kind, today) : previousRange(kind, range)
  // Only when that stretch is fully loaded (offline, the phone keeps 400 days: last year may be cut).
  const before = !s.historyFrom || previous.start >= s.historyFrom ? totalIn(shown, previous) : 0
  const diff = summary.total_ore - before
  const compared = current ? `samme tid ${SAME_TIME[kind]}` : periodName(kind, previous, today).name
  const biggest = Math.max(1, ...summary.categories.map((c) => c.ore), summary.unassigned_ore)
  const todayKey = isoDay(today) // a new day recomputes the insights
  // Insights (docs/archive/HOMIE-PLAN.md phase 8): each appears only once there is enough data for it.
  const insights = useMemo(() => {
    const now = new Date(`${todayKey}T12:00:00`)
    const r = { start: range.start, end: range.end }
    return {
      pace: monthPace(shown, now),
      trend: kind === 'year' ? monthBars(shown, now) : weekBars(shown, now),
      deltas: kind === 'year' || !isNow(r, now) ? null : categoryDeltas(shown, s.categories, r, now),
      stores: storeTotals(shown, r),
      days: weekdays(shown, now),
      learning: readiness(shown, now),
    }
  }, [shown, s.categories, kind, range.start, range.end, todayKey])
  // Forbrug v2: per item, over the last half year whatever the period (prices and habits need history),
  // and from every receipt, whichever card paid: milk bought on the other card was still bought.
  const itemInsights = useMemo(() => {
    const now = new Date(`${todayKey}T12:00:00`)
    const items = itemHistories(s.receipts, now)
    return { changes: priceChanges(items, now), cheap: cheapest(items), due: dueItems(buyDays(s.receipts, now), now) }
  }, [s.receipts, todayKey])
  const list = useListKeys(householdId)
  const [adding, setAdding] = useState<string | null>(null)
  const onList = (d: Due) => list.keys.has(nameKey(d.name))
  const addDue = async (d: Due) => {
    if (!session || adding) return
    setAdding(d.key)
    const result = await addToList(householdId, session.user.id, d.name, d.category_id)
    setAdding(null)
    list.reload()
    if (result === 'added') setNotice(`${d.name} er sat på indkøbslisten`)
    else if (result === 'on-list') setNotice(`${d.name} står allerede på listen`)
    else setNotice(result.error)
  }

  const open = s.receipts.find((r) => r.id === openId) ?? null

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_PHOTOS - (capture?.photos.length ?? 0)
    try {
      // One at a time: several full-size iPhone photos decoded at once can exhaust Safari's memory.
      const shrunk: string[] = []
      for (const f of [...files].slice(0, room)) shrunk.push(await scanReceipt(f))
      setCapture((c) => ({
        photos: [...(c?.photos ?? []), ...shrunk],
        reading: false,
        error: null,
        cardId: c ? c.cardId : defaultCardId(s.cards),
      }))
    } catch {
      setNotice('Kunne ikke åbne billedet.')
    }
  }

  /** The read in progress; "Annuller" aborts it so nothing is saved and a new scan isn't disturbed. */
  const readingRef = useRef<AbortController | null>(null)
  const closeCapture = () => {
    readingRef.current?.abort()
    readingRef.current = null
    setCapture(null)
  }
  const read = async () => {
    if (!capture) return
    const ctrl = new AbortController()
    readingRef.current = ctrl
    setCapture({ ...capture, reading: true, error: null })
    const result = await s.readReceipt(capture.photos, capture.cardId, ctrl.signal)
    if (ctrl.signal.aborted) {
      // Cancelled after the reader had answered: it was already saving, so say so rather than hide it.
      if ('receipt' in result) setNotice('Kvitteringen nåede at blive gemt. Du finder den under Alle kvitteringer.')
      return
    }
    readingRef.current = null
    if ('receipt' in result) {
      setCapture(null)
      setOpenId(result.receipt.id)
      setSheetWarning(
        [
          result.cardGone && 'Kortet var slettet på en anden telefon, så kvitteringen er gemt uden kort.',
          !result.photoSaved && 'Kvitteringen er gemt, men billedet kunne ikke gemmes.',
        ]
          .filter(Boolean)
          .join(' ') || null,
      )
    } else if (result.existingId) {
      setCapture(null)
      setOpenId(result.existingId)
      setSheetWarning(result.error) // shown inside the receipt that opens, so it isn't mistaken for the new scan
    } else {
      setCapture((c) => (c ? { ...c, reading: false, error: result.error } : c))
    }
  }

  const openReceipt = (r: SpendingReceipt) => setOpenId(r.id)

  return (
    <>
      <main className="spending-page">
        <Segmented label="Periode" options={PERIODS} value={kind} onChange={setKind} />
        {s.receipts.length > 0 && (
          <PeriodNav
            title={name.title}
            sub={name.sub}
            prevLabel={STEP[kind][0]}
            nextLabel={STEP[kind][1]}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            onReset={current ? undefined : () => setAnchor(null)}
            canPrev={canPrev}
            canNext={!current}
          />
        )}
        {s.cards.length > 0 && (
          <div className="spending-filter">
            <Dropdown
              label="Kort"
              value={cardFilter}
              onChange={setCardFilter}
              options={[
                { value: ALL_CARDS, label: 'Alle kort' },
                ...s.cards.map((c) => ({ value: c.id, label: c.name })),
                { value: NO_CARD, label: 'Uden kort' },
              ]}
            />
          </div>
        )}

        {s.loaded && s.receipts.length === 0 ? (
          <EmptyState icon="receipt" title="Ingen kvitteringer endnu">
            Scan den første efter indkøb – så ser du her, hvad I bruger på mad.
          </EmptyState>
        ) : (
          <>
            <section className="spending-total">
              <p className="spending-total__amount">{formatKr(summary.total_ore, true)}</p>
              <p className="muted small">
                {before > 0
                  ? `${formatKr(Math.abs(diff), true)} ${diff >= 0 ? 'mere' : 'mindre'} end ${compared}`
                  : `${summary.receipts.length} ${summary.receipts.length === 1 ? 'kvittering' : 'kvitteringer'}`}
              </p>
              {partial && <p className="muted small">Ikke alle kvitteringer fra perioden er hentet, så tallet kan være for lavt.</p>}
              {kind === 'month' && current && <PaceLine pace={insights.pace} />}
            </section>

            {current && insights.learning.steps.some((x) => !x.ready) && (
              <LearningCard weeks={insights.learning.weeks} receipts={shown.length} steps={insights.learning.steps} />
            )}

            {current && insights.trend.length >= 2 && (
              <TrendCard
                key={kind === 'year' ? 'months' : 'weeks'}
                title={kind === 'year' ? 'Måned for måned' : 'Uge for uge'}
                bars={insights.trend}
              />
            )}

            {(summary.categories.length > 0 || summary.unassigned_ore > 0) && (
              <section className="spending-section">
                <h3>Kategorier</h3>
                <ul className="spending-list">
                  {summary.categories.map((c) => {
                    const delta = insights.deltas?.deltas.get(c.key)
                    return (
                      <li key={c.key}>
                        <button type="button" className="spending-bar" onClick={() => setOpenCat(c)}>
                          <span className="spending-bar__name">{c.name}</span>
                          <span className="spending-bar__value">
                            {delta !== undefined && (
                              <span
                                className="muted small"
                                aria-label={`${Math.abs(delta)} % ${delta > 0 ? 'mere' : 'mindre'} end normalt`}
                              >
                                {delta > 0 ? '+' : '−'}
                                {Math.abs(delta)} %
                              </span>
                            )}
                            <span className="spending-amount">{formatKr(c.ore, true)}</span>
                            <span className="spending-chevron">
                              <Icon name="chevron-right" size={16} strokeWidth={2} />
                            </span>
                          </span>
                          <span className="spending-bar__meter">
                            <Meter value={c.ore / biggest} label={c.name} />
                          </span>
                        </button>
                      </li>
                    )
                  })}
                  {summary.unassigned_ore > 0 && (
                    <li>
                      <button type="button" className="spending-bar is-muted" onClick={() => setOpenCat('unassigned')}>
                        <span className="spending-bar__name">Ikke fordelt</span>
                        <span className="spending-bar__value">
                          <span className="spending-amount">{formatKr(summary.unassigned_ore, true)}</span>
                          <span className="spending-chevron">
                            <Icon name="chevron-right" size={16} strokeWidth={2} />
                          </span>
                        </span>
                        <span className="spending-bar__meter">
                          <Meter value={summary.unassigned_ore / biggest} label="Ikke fordelt" />
                        </span>
                      </button>
                    </li>
                  )}
                </ul>
                {insights.deltas?.insight && (
                  <p className="spending-hint">
                    {insights.deltas.insight.name} fylder {insights.deltas.insight.pct} % mere end normalt
                    {insights.deltas.insight.top.length > 0 && `, mest ${insights.deltas.insight.top.join(' og ')}`}.
                  </p>
                )}
              </section>
            )}

            {insights.stores.length > 0 && <StoresCard stores={insights.stores} period={inPeriod} />}

            {current && insights.days && <WeekdaysCard days={insights.days} />}

            {current && itemInsights.due.length > 0 && (
              <RhythmCard due={itemInsights.due} onList={onList} busy={adding} onAdd={(d) => void addDue(d)} />
            )}

            {current && itemInsights.changes.length > 0 && <PriceWatchCard changes={itemInsights.changes} />}

            {current && itemInsights.cheap.items.length > 0 && <CheapestCard cheap={itemInsights.cheap} />}

            {summary.topItems.length > 0 && (
              <section className="spending-section">
                <h3>Mest købt</h3>
                <ul className="spending-list">
                  {summary.topItems.map((i) => (
                    <li key={i.name} className="spending-item">
                      <span className="spending-item__name">{i.name}</span>
                      {i.count > 1 && <span className="muted small">{i.count}×</span>}
                      <span className="spending-amount">{formatKr(i.ore, true)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="spending-section">
              <h3>Kvitteringer</h3>
              <ul className="spending-list">
                {summary.receipts.slice(0, 5).map((r) => (
                  <ReceiptRow key={r.id} receipt={r} onOpen={openReceipt} />
                ))}
                <li>
                  <button type="button" className="spending-row spending-row--link" onClick={() => setArchiveOpen(true)}>
                    <span className="spending-row__text">Alle kvitteringer</span>
                    <span className="muted small">{shown.length}</span>
                    <span className="spending-chevron">
                      <Icon name="chevron-right" size={16} strokeWidth={2} />
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          </>
        )}

        <section className="spending-section">
          <h3>Betalingskort</h3>
          <ul className="spending-list">
            {s.cards.map((c) => (
              <li key={c.id}>
                <button type="button" className="spending-row" onClick={() => setCardSheet(c)}>
                  <span className="spending-row__text">{c.name}</span>
                  {c.is_default && <span className="muted small">Standard</span>}
                  <span className="spending-chevron">
                    <Icon name="chevron-right" size={16} strokeWidth={2} />
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="spending-row spending-row--link" onClick={() => setCardSheet('new')}>
                <Icon name="plus" size={18} />
                <span className="spending-row__text">Tilføj kort</span>
              </button>
            </li>
          </ul>
        </section>
      </main>

      <PageBar>
        <div className="spending-scanbar">
          <IconButton label="Vælg billeder" disabled={!online} onClick={() => libraryRef.current?.click()}>
            <Icon name="image" size={22} />
          </IconButton>
          <Button variant="primary" wide disabled={!online} onClick={() => cameraRef.current?.click()}>
            <Icon name="camera" size={20} />
            {online ? 'Scan kvittering' : 'Kræver internet'}
          </Button>
        </div>
      </PageBar>
      <input
        ref={cameraRef}
        className="spending-file"
        type="file"
        accept="image/*"
        capture="environment"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void addFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={libraryRef}
        className="spending-file"
        type="file"
        accept="image/*"
        multiple
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void addFiles(e.target.files)
          e.target.value = ''
        }}
      />

      {deletedLine ? (
        <Toast
          message="Linjen er slettet"
          actionLabel="Fortryd"
          onAction={() => {
            reportInSheet(s.restoreLine(deletedLine))
            setDeletedLine(null)
          }}
        />
      ) : (
        notice && <Toast message={notice} />
      )}

      {capture && (
        <CaptureSheet
          photos={capture.photos}
          reading={capture.reading}
          error={capture.error}
          onAddPhoto={() => cameraRef.current?.click()}
          cards={s.cards}
          cardId={capture.cardId}
          onCard={(cardId) => setCapture((c) => (c ? { ...c, cardId } : c))}
          onRemovePhoto={(i) => setCapture((c) => (c ? { ...c, photos: c.photos.filter((_, j) => j !== i), error: null } : c))}
          onRead={() => void read()}
          onClose={closeCapture}
        />
      )}

      {openCat === 'unassigned' ? (
        <UnassignedSheet receipts={unassigned(shown, range)} period={inPeriod} onOpen={openReceipt} onClose={() => setOpenCat(null)} />
      ) : (
        openCat && (
          <CategorySheet
            title={openCat.name}
            period={inPeriod}
            // The row as it is now (moving an item can change what "Andet" holds), or as it was when opened.
            groups={categoryItems(shown, s.categories, range, (summary.categories.find((c) => c.key === openCat.key) ?? openCat).ids)}
            categories={s.categories}
            onOpen={openReceipt}
            onMove={s.moveLines}
            onClose={() => setOpenCat(null)}
          />
        )
      )}

      {archiveOpen && <ArchiveSheet receipts={shown} onOpen={openReceipt} onClose={() => setArchiveOpen(false)} />}

      {cardSheet && (
        <CardSheet
          key={cardSheet === 'new' ? 'new' : cardSheet.id}
          card={cardSheet === 'new' ? null : cardSheet}
          cards={s.cards}
          onSave={async (name, makeDefault) => {
            if (cardSheet === 'new') {
              const r = await s.addCard(name, makeDefault)
              if (!r.saved) return r.error
              // The card is stored; only "standard" failed: close and say so instead of keeping a sheet that can't save twice.
              if (r.error) setNotice(`Kortet er gemt, men blev ikke standard: ${r.error}`)
              return null
            }
            if (name !== cardSheet.name) {
              const err = await s.renameCard(cardSheet.id, name)
              if (err) return err
            }
            if (makeDefault !== cardSheet.is_default) return s.setDefaultCard(makeDefault ? cardSheet.id : null)
            return null
          }}
          onDelete={
            cardSheet === 'new'
              ? undefined
              : () => {
                  setCardSheet(null)
                  report(s.deleteCard(cardSheet.id))
                }
          }
          onClose={() => setCardSheet(null)}
        />
      )}

      {open && (
        <ReceiptSheet
          key={open.id}
          receipt={open}
          stores={s.stores}
          cards={s.cards}
          categories={s.categories}
          warning={sheetWarning}
          onPhotos={s.photoUrls}
          onUpdate={(patch) => reportInSheet(s.updateReceipt(open.id, patch))}
          onUpdateLine={(line, patch) => reportInSheet(s.updateLine(line, patch))}
          onDeleteLine={(line) => {
            // "Fortryd" only once the delete is saved: an earlier restore would clash with it.
            void s.deleteLine(line).then((err) => {
              if (err) reportInSheet(Promise.resolve(err))
              else setDeletedLine(line)
            })
          }}
          onDelete={() => {
            setOpenId(null)
            report(s.deleteReceipt(open.id))
          }}
          onClose={() => {
            setOpenId(null)
            setSheetWarning(null)
          }}
        />
      )}
    </>
  )
}
