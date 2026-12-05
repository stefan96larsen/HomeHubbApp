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
/** The joint account in the account chips (a person's account is their user id). */
const JOINT = 'joint'

interface Props {
  /** The post to edit; none = a new one. */
  item?: EconomyItem
  /** The adults: each has an account of their own and can pay into the joint account. */
  adults: Member[]
  /** Which account a new post starts on (the one shown on the page): null = the joint account. */
  account: string | null
  /** `id` is the post's own (editing) or one made for this sheet (a new post), so a second tap can't save it twice. */
  onSave: (id: string, draft: EconomyDraft) => Promise<string | null>
  onDelete?: () => Promise<string | null>
  onClose: () => void
}

/**
 * The adults' accounts as chips. A post on the account of someone who is no longer an adult keeps its chip, so
 * opening it doesn't quietly move it.
 */
function accountOptions(adults: Member[], current: string): { value: string; label: string }[] {
  const options = adults.map((m) => ({ value: m.user_id, label: m.display_name }))
  if (current !== JOINT && !options.some((o) => o.value === current)) options.push({ value: current, label: 'Tidligere voksen' })
  return options
}

/** Add or edit a post on the joint account or an adult's own: an expense or an income, once or regular. */
export function ItemSheet({ item, adults, account: startAccount, onSave, onDelete, onClose }: Props) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  /** The account it is on (it can be moved later): JOINT or an adult's user id. */
  const [account, setAccount] = useState<string>((item ? item.owner_id : startAccount) ?? JOINT)
  const joint = account === JOINT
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
    const draft: EconomyDraft = {
      owner_id: joint ? null : account,
      kind,
      name: name.trim(),
      amount: ore,
      every: regular ? every : 'once',
      start_on: startOn,
      // Aconto and Betalingsservice are bills; an income has no such switch.
      varies: regular && kind === 'expense' && varies,
      category: kind === 'expense' ? category : null,
      // Only a joint income has someone who pays it in (an expense that was an income loses it).
      member_id: joint && kind === 'income' && payer !== NOBODY ? payer : null,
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
        <div className="economy-form__group">
          <span className="economy-form__label">Konto</span>
          <Chips
            label="Konto"
            layout="wrap"
            options={[{ value: JOINT, label: 'Fælles' }, ...accountOptions(adults, account)]}
            value={account}
            onChange={setAccount}
          />
        </div>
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
          placeholder={kind === 'income' ? (joint ? 'Fx fra Papa' : 'Fx løn') : joint ? 'Fx husleje' : 'Fx mobil'}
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
          joint && (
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
