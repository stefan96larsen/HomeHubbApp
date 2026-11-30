import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModuleProps } from '../../core/module'
import { Button, EmptyState, Icon, IconButton, Meter, Segmented, Toast } from '../../ui'
import { ArchiveSheet } from './ArchiveSheet'
import { CaptureSheet, MAX_PHOTOS } from './CaptureSheet'
import { shrinkImage } from '../../core/image'
import { periodRange, previousToDate, summarise, totalIn, type PeriodKind } from './periods'
import { formatKr } from './receipt'
import { ReceiptRow } from './ReceiptRow'
import { ReceiptSheet } from './ReceiptSheet'
import type { SpendingReceipt } from './types'
import { useSpending } from './useSpending'

const PERIODS: { value: PeriodKind; label: string }[] = [
  { value: 'week', label: 'Uge' },
  { value: 'month', label: 'Måned' },
]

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
  const online = useOnline()
  const [kind, setKind] = useState<PeriodKind>('month')
  const [openId, setOpenId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** Shown inside the receipt that was just scanned (a toast would be hidden behind it). */
  const [photoWarning, setPhotoWarning] = useState<string | null>(null)
  // The capture session: photos of one receipt, until "Læs kvittering".
  const [capture, setCapture] = useState<{ photos: string[]; reading: boolean; error: string | null } | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(t)
  }, [notice])
  const report = (p: Promise<string | null>) => void p.then((err) => err && setNotice(err))

  const today = new Date()
  const range = periodRange(kind, today)
  const summary = useMemo(() => summarise(s.receipts, s.categories, range), [s.receipts, s.categories, range.start, range.end]) // eslint-disable-line react-hooks/exhaustive-deps
  const before = totalIn(s.receipts, previousToDate(kind, today))
  const diff = summary.total_ore - before
  const biggest = Math.max(1, ...summary.categories.map((c) => c.ore), summary.unassigned_ore)
  const open = s.receipts.find((r) => r.id === openId) ?? null

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_PHOTOS - (capture?.photos.length ?? 0)
    try {
      const shrunk = await Promise.all([...files].slice(0, room).map((f) => shrinkImage(f)))
      setCapture((c) => ({ photos: [...(c?.photos ?? []), ...shrunk], reading: false, error: null }))
    } catch {
      setNotice('Kunne ikke åbne billedet.')
    }
  }

  const read = async () => {
    if (!capture) return
    setCapture({ ...capture, reading: true, error: null })
    const result = await s.readReceipt(capture.photos)
    if ('receipt' in result) {
      setCapture(null)
      setOpenId(result.receipt.id)
      setPhotoWarning(result.photoSaved ? null : 'Kvitteringen er gemt, men billedet kunne ikke gemmes.')
    } else if (result.existingId) {
      setCapture(null)
      setOpenId(result.existingId)
      setNotice(result.error)
    } else {
      setCapture((c) => (c ? { ...c, reading: false, error: result.error } : c))
    }
  }

  const openReceipt = (r: SpendingReceipt) => setOpenId(r.id)

  return (
    <>
      <main className="spending-page">
        <Segmented label="Periode" options={PERIODS} value={kind} onChange={setKind} />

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
                  ? `${formatKr(Math.abs(diff), true)} ${diff >= 0 ? 'mere' : 'mindre'} end samme tid ${kind === 'week' ? 'sidste uge' : 'sidste måned'}`
                  : kind === 'week'
                    ? 'Denne uge'
                    : today.toLocaleDateString('da-DK', { month: 'long' })}
              </p>
            </section>

            {(summary.categories.length > 0 || summary.unassigned_ore > 0) && (
              <section className="spending-section">
                <h3>Kategorier</h3>
                <ul className="spending-list">
                  {summary.categories.map((c) => (
                    <li key={c.key} className="spending-bar">
                      <span className="spending-bar__name">{c.name}</span>
                      <span className="spending-amount">{formatKr(c.ore, true)}</span>
                      <span className="spending-bar__meter">
                        <Meter value={c.ore / biggest} label={c.name} />
                      </span>
                    </li>
                  ))}
                  {summary.unassigned_ore > 0 && (
                    <li className="spending-bar is-muted">
                      <span className="spending-bar__name">Ikke fordelt</span>
                      <span className="spending-amount">{formatKr(summary.unassigned_ore, true)}</span>
                      <span className="spending-bar__meter">
                        <Meter value={summary.unassigned_ore / biggest} label="Ikke fordelt" />
                      </span>
                    </li>
                  )}
                </ul>
              </section>
            )}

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
                    <span className="muted small">{s.receipts.length}</span>
                    <span className="spending-chevron">
                      <Icon name="chevron-right" size={16} strokeWidth={2} />
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          </>
        )}
      </main>

      <div className="spending-scanbar">
        <IconButton label="Vælg billeder" disabled={!online} onClick={() => libraryRef.current?.click()}>
          <Icon name="image" size={22} />
        </IconButton>
        <Button variant="primary" wide disabled={!online} onClick={() => cameraRef.current?.click()}>
          <Icon name="camera" size={20} />
          {online ? 'Scan kvittering' : 'Kræver internet'}
        </Button>
      </div>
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

      {!capture && !open && notice && <Toast message={notice} />}

      {capture && (
        <CaptureSheet
          photos={capture.photos}
          reading={capture.reading}
          error={capture.error}
          onAddPhoto={() => cameraRef.current?.click()}
          onRemovePhoto={(i) => setCapture((c) => (c ? { ...c, photos: c.photos.filter((_, j) => j !== i), error: null } : c))}
          onRead={() => void read()}
          onClose={() => setCapture(null)}
        />
      )}

      {archiveOpen && <ArchiveSheet receipts={s.receipts} onOpen={openReceipt} onClose={() => setArchiveOpen(false)} />}

      {open && (
        <ReceiptSheet
          key={open.id}
          receipt={open}
          stores={s.stores}
          categories={s.categories}
          warning={photoWarning}
          onPhotos={s.photoUrls}
          onUpdate={(patch) => report(s.updateReceipt(open.id, patch))}
          onUpdateLine={(line, patch) => report(s.updateLine(line, patch))}
          onDeleteLine={(line) => report(s.deleteLine(line))}
          onDelete={() => {
            setOpenId(null)
            report(s.deleteReceipt(open.id))
          }}
          onClose={() => {
            setOpenId(null)
            setPhotoWarning(null)
          }}
        />
      )}
    </>
  )
}
