import { useState } from 'react'
import { isoDay } from '../../core/dates'
import { EVERY_MONTHS, type EconomyEvery, type EconomyItem, type EconomyKind, type EconomyPayDay } from '../../core/economy'
import { formatKr, krInput, parseKr } from '../../core/money'
import { Button, Chips, Field, Segmented, Sheet, Toggle } from '../../ui'
import type { EconomyDraft } from './useEconomy'

type Regular = Exclude<EconomyEvery, 'once'>

const EVERY_OPTIONS: { value: Regular; label: string }[] = [
  { value: 'month', label: 'Måned' },
  { value: 'quarter', label: 'Kvartal' },
  { value: 'half', label: 'Halvår' },
  { value: 'year', label: 'År' },
]

const PAY_DAY_OPTIONS: { value: EconomyPayDay; label: string }[] = [
  { value: 'date', label: 'Fast dato' },
  { value: 'first_bank', label: 'Første bankdag' },
  { value: 'last_bank', label: 'Sidste bankdag' },
]

/** Expense categories: few and broad, so the overview stays readable. */
const CATEGORIES = ['Bolig', 'Bil', 'Barn', 'El og varme', 'Mad', 'Forsikring', 'Abonnement', 'Fritid', 'Opsparing', 'Andet'] as const

/** What a post is: money in or out of one account, or a transfer from one account to another. */
type Mode = EconomyKind

interface Props {
  /** The post to edit; none = a new one. */
  item?: EconomyItem
  /** The family's accounts, in the page's order (at least one). */
  accounts: { id: string; name: string }[]
  /** The account shown on the page: where a new post starts (and a new transfer's "from"). */
  account: string
  /** `id` is the post's own (editing) or one made for this sheet (a new post), so a second tap can't save it twice. */
  onSave: (id: string, draft: EconomyDraft) => Promise<string | null>
  onDelete?: () => Promise<string | null>
  onClose: () => void
}

/** Add or edit a post: an expense or an income on an account, or a transfer between two, once or regular. */
export function ItemSheet({ item, accounts, account: startAccount, onSave, onDelete, onClose }: Props) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  const [mode, setMode] = useState<Mode>(item?.kind ?? 'expense')
  const transfer = mode === 'transfer'
  /** The account it is on; a transfer's "from". */
  const [account, setAccount] = useState<string>(item?.account_id ?? startAccount)
  /** A transfer's "to": by default the first other account (the joint one comes first). */
  const [to, setTo] = useState<string | null>(
    item?.to_account_id ?? accounts.find((a) => a.id !== (item?.account_id ?? startAccount))?.id ?? null,
  )
  const options = accounts.map((a) => ({ value: a.id, label: a.name }))
  /** A new "from" that is the chosen "to" moves "to" to the first other account, so one stays picked. */
  const pickFrom = (from: string) => {
    setAccount(from)
    if (to === from || to === null) setTo(accounts.find((a) => a.id !== from)?.id ?? null)
  }
  const [regular, setRegular] = useState(item ? item.every !== 'once' : false)
  const [every, setEvery] = useState<Regular>(item && item.every !== 'once' ? item.every : 'month')
  const [amount, setAmount] = useState(item ? krInput(item.amount) : '')
  const [name, setName] = useState(item?.name ?? '')
  const [date, setDate] = useState(item?.start_on ?? isoDay(new Date()))
  /** A regular post's day in the month: its date's day, or the month's first or last banking day. */
  const [payDay, setPayDay] = useState<EconomyPayDay>(item?.pay_day ?? 'date')
  const bankDay = regular && payDay !== 'date'
  const [varies, setVaries] = useState(item?.varies ?? false)
  const [category, setCategory] = useState<string | null>(item?.category ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const ore = parseKr(amount)
  /** Every post has its date: a regular one's first payment (on a banking day only its month counts: the 1st). */
  const startOn = bankDay ? `${date.slice(0, 7)}-01` : date
  // A transfer needs no name of its own ("Overførsel" when left empty), but two different accounts.
  const valid =
    ore !== null &&
    ore > 0 &&
    accounts.some((a) => a.id === account) &&
    (transfer ? to !== null && to !== account && accounts.some((a) => a.id === to) : name.trim().length > 0) &&
    /^\d{4}-\d{2}-\d{2}$/.test(startOn)
  const months = regular ? EVERY_MONTHS[every] : 1
  /** A one-off dated in another month counts in that month, not this one: say so before it seems to vanish. */
  const thisMonth = isoDay(new Date()).slice(0, 7)
  const otherMonth = !regular && /^\d{4}-\d{2}-\d{2}$/.test(date) && date.slice(0, 7) !== thisMonth
  const later = date.slice(0, 7) > thisMonth

  const save = async () => {
    if (!valid || ore === null) return
    setBusy(true)
    const draft: EconomyDraft = {
      account_id: account,
      to_account_id: transfer ? to : null,
      // Legacy (pre-0030) fields: cleared on every save, so a post no longer hangs on a person's user account.
      owner_id: null,
      member_id: null,
      kind: mode,
      name: name.trim() || 'Overførsel',
      amount: ore,
      every: regular ? every : 'once',
      start_on: startOn,
      pay_day: regular ? payDay : 'date',
      // Aconto and Betalingsservice are bills; an income has no such switch.
      varies: regular && mode === 'expense' && varies,
      category: mode === 'expense' ? category : null,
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
          label="Slags post"
          options={[
            { value: 'expense', label: 'Udgift' },
            { value: 'income', label: 'Indtægt' },
            { value: 'transfer', label: 'Overførsel' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {transfer ? (
          <>
            <div className="economy-form__group">
              <span className="economy-form__label">Fra</span>
              <Chips label="Fra" layout="wrap" options={options} value={account} onChange={pickFrom} />
            </div>
            {accounts.length > 1 ? (
              <div className="economy-form__group">
                <span className="economy-form__label">Til</span>
                <Chips label="Til" layout="wrap" options={options.filter((o) => o.value !== account)} value={to} onChange={setTo} />
              </div>
            ) : (
              <p className="economy-form__hint">Opret en konto mere under Oversigt for at overføre mellem dem.</p>
            )}
          </>
        ) : (
          <div className="economy-form__group">
            <span className="economy-form__label">Konto</span>
            <Chips label="Konto" layout="wrap" options={options} value={account} onChange={setAccount} />
          </div>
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
          label={transfer ? 'Navn (kan udelades)' : 'Hvad er det'}
          placeholder={transfer ? 'Overførsel' : mode === 'income' ? 'Fx løn' : 'Fx husleje'}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />

        {regular && (
          <>
            <div className="economy-form__group">
              <span className="economy-form__label">
                {transfer ? 'Overføres hver' : mode === 'income' ? 'Udbetales hver' : 'Betales hver'}
              </span>
              <Chips
                label={transfer ? 'Overføres hver' : mode === 'income' ? 'Udbetales hver' : 'Betales hver'}
                layout="wrap"
                options={EVERY_OPTIONS}
                value={every}
                onChange={setEvery}
              />
            </div>
            <div className="economy-form__group">
              <span className="economy-form__label">Hvornår i måneden</span>
              <Chips label="Hvornår i måneden" layout="wrap" options={PAY_DAY_OPTIONS} value={payDay} onChange={setPayDay} />
            </div>
            {ore !== null && ore > 0 && months > 1 && (
              <p className="economy-form__hint">Svarer til {formatKr(Math.round(ore / months), true)} om måneden.</p>
            )}
          </>
        )}
        {bankDay ? (
          <Field
            label={transfer ? 'Første måned med overførsel' : 'Første måned med betaling'}
            type="month"
            value={date.slice(0, 7)}
            onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)}
          />
        ) : (
          <Field
            label={regular ? (transfer ? 'Første overførsel' : 'Første betaling') : 'Dato'}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        )}
        {otherMonth && (
          <p className="economy-form__hint">
            {later
              ? 'Den tæller med i den måned, den betales, og står under Enkeltposter indtil da.'
              : 'Datoen er i en tidligere måned, så den tæller ikke med i denne måned.'}
          </p>
        )}
        {regular && mode === 'expense' && (
          <Toggle
            label="Beløbet kan ændre sig"
            hint="Aconto eller Betalingsservice. Ret beløbet, når regningen kommer."
            checked={varies}
            onChange={setVaries}
          />
        )}

        {mode === 'expense' && (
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
