import { useState } from 'react'
import { isoDay } from '../../core/dates'
import { EVERY_MONTHS, type EconomyEvery, type EconomyItem } from '../../core/economy'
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

/** Expense categories: few and broad, so the overview stays readable. */
const CATEGORIES = ['Bolig', 'Bil', 'Barn', 'El og varme', 'Mad', 'Forsikring', 'Abonnement', 'Fritid', 'Opsparing', 'Andet'] as const

/**
 * What a post is. An overførsel (money a person moves to the joint account) is stored as a fælles income that names
 * them (member_id): it counts on Fælles and is taken off their own account as "Til fælleskontoen", so it is never
 * entered twice.
 */
type Mode = 'expense' | 'income' | 'transfer'

/** The joint account in the account chips (a person's account is their user id). */
const JOINT = 'joint'

interface Props {
  /** The post to edit; none = a new one. */
  item?: EconomyItem
  /** The accounts to pick from (Fælles first; id null = the joint account), as the page lists them. */
  accounts: { id: string | null; name: string }[]
  /** Which account a new post starts on (the one shown on the page): null = the joint account. */
  account: string | null
  /** The person using the app: who a new overførsel is from unless their own account isn't the one shown. */
  me: string
  /** `id` is the post's own (editing) or one made for this sheet (a new post), so a second tap can't save it twice. */
  onSave: (id: string, draft: EconomyDraft) => Promise<string | null>
  onDelete?: () => Promise<string | null>
  onClose: () => void
}

/** Add or edit a post: an expense, an income or an overførsel to the joint account, once or regular. */
export function ItemSheet({ item, accounts, account: startAccount, me, onSave, onDelete, onClose }: Props) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID())
  /** The account it is on (it can be moved later): JOINT or an adult's user id. */
  const [account, setAccount] = useState<string>((item ? item.owner_id : startAccount) ?? JOINT)
  const joint = account === JOINT
  const [mode, setMode] = useState<Mode>(item ? (item.owner_id === null && item.member_id ? 'transfer' : item.kind) : 'expense')
  const kind = mode === 'expense' ? 'expense' : 'income'
  const people = accounts.flatMap((a) => (a.id ? [{ value: a.id, label: a.name }] : []))
  /** An overførsel's sender: by default the person whose account is shown, else you. */
  const [from, setFrom] = useState<string>(item?.member_id ?? startAccount ?? me)
  const [regular, setRegular] = useState(item ? item.every !== 'once' : false)
  const [every, setEvery] = useState<Regular>(item && item.every !== 'once' ? item.every : 'month')
  const [amount, setAmount] = useState(item ? krInput(item.amount) : '')
  const [name, setName] = useState(item?.name ?? '')
  const [date, setDate] = useState(item?.start_on ?? isoDay(new Date()))
  const [varies, setVaries] = useState(item?.varies ?? false)
  const [category, setCategory] = useState<string | null>(item?.category ?? null)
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
  const transfer = mode === 'transfer'
  // An overførsel needs no name of its own ("Overførsel" when left empty).
  const valid =
    ore !== null &&
    ore > 0 &&
    (transfer ? people.some((p) => p.value === from) : name.trim().length > 0) &&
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
      owner_id: transfer || joint ? null : account,
      kind,
      name: name.trim() || 'Overførsel',
      amount: ore,
      every: regular ? every : 'once',
      start_on: startOn,
      // Aconto and Betalingsservice are bills; an income has no such switch.
      varies: regular && kind === 'expense' && varies,
      category: kind === 'expense' ? category : null,
      // Only an overførsel names who sends it (anything that was one loses it).
      member_id: transfer ? from : null,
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
              <span className="economy-form__label">Fra hvis konto</span>
              <Chips label="Fra hvis konto" layout="wrap" options={people} value={from} onChange={setFrom} />
            </div>
            <p className="economy-form__hint">Til fælleskontoen. Trækkes fra kontoen og lægges ind på Fælles.</p>
          </>
        ) : (
          <div className="economy-form__group">
            <span className="economy-form__label">Konto</span>
            <Chips
              label="Konto"
              layout="wrap"
              options={accounts.map((a) => ({ value: a.id ?? JOINT, label: a.name }))}
              value={account}
              onChange={setAccount}
            />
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
          placeholder={
            transfer ? 'Overførsel' : kind === 'income' ? (joint ? 'Fx børnepenge' : 'Fx løn') : joint ? 'Fx husleje' : 'Fx mobil'
          }
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />

        {regular && (
          <>
            <div className="economy-form__group">
              <span className="economy-form__label">
                {transfer ? 'Overføres hver' : kind === 'income' ? 'Udbetales hver' : 'Betales hver'}
              </span>
              <Chips
                label={transfer ? 'Overføres hver' : kind === 'income' ? 'Udbetales hver' : 'Betales hver'}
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

        {kind === 'expense' && (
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
