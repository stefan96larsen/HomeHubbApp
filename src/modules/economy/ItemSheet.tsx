import { useState } from 'react'
import { isoDay } from '../../core/dates'
import { EVERY_MONTHS, type EconomyEvery, type EconomyItem, type EconomyKind } from '../../core/economy'
import { formatKr, krInput, parseKr } from '../../core/money'
import type { Member } from '../../core/types'
import { Button, Chips, Field, Segmented, Sheet, Toggle } from '../../ui'
import type { EconomyDraft } from './useEconomy'

type Regular = Exclude<EconomyEvery, 'once'>

const EVERY_OPTIONS: { value: Regular; label: string }[] = [
  { value: 'month', label: 'Måned' },
  { value: 'quarter', label: 'Kvartal' },
  { value: 'half', label: 'Halvår' },
  { value: 'year', label: 'År' },
]

/** Expense categories: few and broad, so the overview stays readable. */
const CATEGORIES = ['Bolig', 'Bil', 'Barn', 'El og varme', 'Mad', 'Forsikring', 'Abonnement', 'Fritid', 'Opsparing', 'Andet'] as const

const NOBODY = 'nobody'

interface Props {
  /** The post to edit; none = a new one. */
  item?: EconomyItem
  /** The adults, who can pay into the joint account. */
  adults: Member[]
  /** The person using the app: a post on "Min konto" is theirs alone. */
  me: string
  /** Which account a new post starts on: the page it was added from (Mig = your own). */
  mine: boolean
  /** `id` is the post's own (editing) or one made for this sheet (a new post), so a second tap can't save it twice. */
  onSave: (id: string, draft: EconomyDraft) => Promise<string | null>
  onDelete?: () => Promise<string | null>
  onClose: () => void
}

/** Add or edit a post on the joint account or your own: an expense or an income, once or regular. */
export function ItemSheet({ item, adults, me, mine: startMine, onSave, onDelete, onClose }: Props) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  /** Your own account (only you see it) or the joint one. Fixed once saved: the database never moves a post. */
  const [mine, setMine] = useState(item ? item.owner_id !== null : startMine)
  /**
   * Gem was tapped once: the account is fixed from then on. The first save may have reached the database with its
   * answer lost, and a second Gem saves over that row, which can't move to the other account.
   */
  const [tried, setTried] = useState(false)
  const [kind, setKind] = useState<EconomyKind>(item?.kind ?? 'expense')
  const [regular, setRegular] = useState(item ? item.every !== 'once' : false)
  const [every, setEvery] = useState<Regular>(item && item.every !== 'once' ? item.every : 'month')
  const [amount, setAmount] = useState(item ? krInput(item.amount) : '')
  const [name, setName] = useState(item?.name ?? '')
  const [date, setDate] = useState(item?.start_on ?? isoDay(new Date()))
  const [varies, setVaries] = useState(item?.varies ?? false)
  const [category, setCategory] = useState<string | null>(item?.category ?? null)
  const [payer, setPayer] = useState<string>(item?.member_id ?? NOBODY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const ore = parseKr(amount)
  /**
   * A regular income (salary on the last banking day, a quarterly benefit) needs no date: the overview counts it per
   * month and nothing uses its day. It counts from the month it was added in (an edited one keeps an earlier start of its own).
   */
  const regularIncome = regular && kind === 'income'
  const thisMonthStart = `${isoDay(new Date()).slice(0, 7)}-01`
  // Never later than this month: with no date to change, a future start would keep it out of the total for good.
  const kept = item && item.every !== 'once' ? item.start_on : thisMonthStart
  const startOn = regularIncome ? (kept < thisMonthStart ? kept : thisMonthStart) : date
  const valid = ore !== null && ore > 0 && name.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(startOn)
  const months = regular ? EVERY_MONTHS[every] : 1
  /** A one-off dated in another month counts in that month, not this one: say so before it seems to vanish. */
  const thisMonth = isoDay(new Date()).slice(0, 7)
  const otherMonth = !regular && /^\d{4}-\d{2}-\d{2}$/.test(date) && date.slice(0, 7) !== thisMonth
  const later = date.slice(0, 7) > thisMonth

  const save = async () => {
    if (!valid || ore === null) return
    setBusy(true)
    setTried(true)
    const draft: EconomyDraft = {
      owner_id: mine ? me : null,
      kind,
      name: name.trim(),
      amount: ore,
      every: regular ? every : 'once',
      start_on: startOn,
      // Aconto and Betalingsservice are bills; an income has no such switch.
      varies: regular && kind === 'expense' && varies,
      category: kind === 'expense' ? category : null,
      // Only a joint income has someone who pays it in (an expense that was an income loses it).
      member_id: !mine && kind === 'income' && payer !== NOBODY ? payer : null,
    }
    const message = await onSave(id, draft)
    setBusy(false)
    if (message) setError(message)
    else onClose()
  }

  const remove = async () => {
    if (!onDelete) return
    setBusy(true)
    const message = await onDelete()
    setBusy(false)
    if (message) setError(message)
    else onClose()
  }

  return (
    <Sheet
      title={item ? 'Ret post' : 'Ny post'}
      closeLabel="Annuller"
      locked={busy}
      onClose={onClose}
      footer={
        confirming ? (
          <>
            <Button onClick={() => setConfirming(false)}>Fortryd</Button>
            <span className="spacer" />
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              Slet {name.trim() || 'posten'}
            </Button>
          </>
        ) : (
          <>
            {onDelete && (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                Slet
              </Button>
            )}
            <Button variant="primary" wide disabled={!valid || busy} onClick={() => void save()}>
              {busy ? 'Gemmer…' : 'Gem'}
            </Button>
          </>
        )
      }
    >
      <form
        className="economy-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Segmented
          label="Udgift eller indtægt"
          options={[
            { value: 'expense', label: 'Udgift' },
            { value: 'income', label: 'Indtægt' },
          ]}
          value={kind}
          onChange={setKind}
        />
        {!item && !tried && (
          <Segmented
            label="Konto"
            options={[
              { value: 'joint', label: 'Fælleskonto' },
              { value: 'mine', label: 'Min konto' },
            ]}
            value={mine ? 'mine' : 'joint'}
            onChange={(v) => setMine(v === 'mine')}
          />
        )}
        {!item && mine && (
          <p className="economy-form__hint">{startMine ? 'Kun du kan se den.' : 'Kun du kan se den. Den står på siden Mig.'}</p>
        )}
        <Segmented
          label="Hvor tit"
          options={[
            { value: 'once', label: 'Én gang' },
            { value: 'regular', label: 'Fast' },
          ]}
          value={regular ? 'regular' : 'once'}
          onChange={(v) => setRegular(v === 'regular')}
        />
        <Field
          label="Beløb i kr"
          inputMode="decimal"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          autoFocus={!item}
        />
        <Field
          label="Hvad er det"
          placeholder={kind === 'income' ? (mine ? 'Fx løn' : 'Fx fra Papa') : mine ? 'Fx mobil' : 'Fx husleje'}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />

        {regular && (
          <>
            <div className="economy-form__group">
              <span className="economy-form__label">{kind === 'income' ? 'Udbetales hver' : 'Betales hver'}</span>
              <Chips
                label={kind === 'income' ? 'Udbetales hver' : 'Betales hver'}
                layout="wrap"
                options={EVERY_OPTIONS}
                value={every}
                onChange={setEvery}
              />
            </div>
            {ore !== null && ore > 0 && months > 1 && (
              <p className="economy-form__hint">Svarer til {formatKr(Math.round(ore / months), true)} om måneden.</p>
            )}
          </>
        )}
        {!regularIncome && (
          <Field label={regular ? 'Første betaling' : 'Dato'} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        )}
        {otherMonth && (
          <p className="economy-form__hint">
            {later
              ? 'Den tæller med i den måned, den betales, og står under Enkeltposter indtil da.'
              : 'Datoen er i en tidligere måned, så den tæller ikke med i denne måned.'}
          </p>
        )}
        {regular && kind === 'expense' && (
          <Toggle
            label="Beløbet kan ændre sig"
            hint="Aconto eller Betalingsservice. Ret beløbet, når regningen kommer."
            checked={varies}
            onChange={setVaries}
          />
        )}

        {kind === 'expense' ? (
          <div className="economy-form__group">
            <span className="economy-form__label">Kategori</span>
            <Chips
              label="Kategori"
              layout="wrap"
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
              value={category}
              onChange={(c) => setCategory(c === category ? null : c)}
            />
          </div>
        ) : (
          !mine && (
            <div className="economy-form__group">
              <span className="economy-form__label">Hvem sætter ind</span>
              <Chips
                label="Hvem sætter ind"
                layout="wrap"
                options={[...adults.map((m) => ({ value: m.user_id, label: m.display_name })), { value: NOBODY, label: 'Ingen af os' }]}
                value={payer}
                onChange={setPayer}
              />
            </div>
          )
        )}
        {error && (
          <p className="error small" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  )
}
