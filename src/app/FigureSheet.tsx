import { useEffect, useState } from 'react'
import { figureFor, type FigureSex } from '../core/figure'
import { useHome } from '../core/home'
import { Avatar, Button, MASCOT_NAMES, Segmented, SelectField, Sheet } from '../ui'

const SEXES: { value: FigureSex; label: string }[] = [
  { value: 'mand', label: 'Mand' },
  { value: 'kvinde', label: 'Kvinde' },
  { value: 'andet', label: 'Vil ikke sige' },
]

/** "Din figur": gender + birth year → your toast (core/figure.ts). The birth year is saved, so the figure grows up. */
export function FigureSheet({ onClose }: { onClose: () => void }) {
  const { me, updateMe } = useHome()
  const thisYear = new Date().getFullYear()
  const [sex, setSex] = useState<FigureSex | null>(me?.figure_sex ?? null)
  const [year, setYear] = useState<number | null>(me?.birth_year ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [waving, setWaving] = useState(0)
  useEffect(() => {
    if (!waving) return
    const t = window.setTimeout(() => setWaving(0), 900)
    return () => window.clearTimeout(t)
  }, [waving])
  if (!me) return null

  const kind = figureFor(sex, year, new Date())
  const age = year ? thisYear - year : null
  const summary = [SEXES.find((s) => s.value === sex)?.label, age !== null ? `${age} år` : null].filter(Boolean).join(' · ')

  const save = async () => {
    setBusy(true)
    setError(null)
    const err = await updateMe({ figure_sex: sex, birth_year: year })
    setBusy(false)
    if (err) setError(`Kunne ikke gemme: ${err}`)
    else onClose()
  }

  return (
    <Sheet
      title="Din figur"
      locked={busy}
      onClose={onClose}
      closeLabel="Annullér"
      footer={
        <Button variant="primary" wide disabled={busy} onClick={() => void save()}>
          {busy ? 'Gemmer…' : 'Gem'}
        </Button>
      }
    >
      <div className="app-figure">
        <button type="button" className="app-figure__wave" aria-label="Vink" onClick={() => setWaving((n) => n + 1)}>
          <Avatar key={waving} member={{ ...me, display_name: '' }} kind={kind} size="xl" wave={waving > 0} />
          {waving > 0 && <span className="app-figure__hello">Hej!</span>}
        </button>
        <p className="app-figure__name">{MASCOT_NAMES[kind]}</p>
        <p className="muted small">{summary || 'Vælg køn og fødselsår'}</p>
      </div>
      <Segmented label="Køn" options={SEXES} value={sex ?? ('' as FigureSex)} onChange={setSex} />
      <SelectField label="Født" value={year ?? ''} onChange={(e) => setYear(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Vælg år</option>
        {Array.from({ length: thisYear - 1919 }, (_, i) => thisYear - i).map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </SelectField>
      <p className="muted small">Kun familien kan se det. Vi gemmer fødselsåret, så figuren bliver ældre af sig selv.</p>
      {error && <p className="error small">{error}</p>}
    </Sheet>
  )
}
