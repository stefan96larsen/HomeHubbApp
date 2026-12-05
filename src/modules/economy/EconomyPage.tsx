import { useState } from 'react'
import { isoDay, parseDay } from '../../core/dates'
import {
  accountMonth,
  paymentIn,
  perMonth,
  runsIn,
  upcomingBills,
  yearMonthOf,
  type EconomyAccount,
  type EconomyItem,
} from '../../core/economy'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { formatKr } from '../../core/money'
import { load, save } from '../../core/storage'
import {
  Avatar,
  Button,
  Card,
  Chips,
  EmptyState,
  Icon,
  Mascot,
  NavRow,
  Notice,
  PageBar,
  ShareDot,
  Shares,
  Toaster,
  type ShareTone,
} from '../../ui'
import { AccountSheet } from './AccountSheet'
import { ItemSheet } from './ItemSheet'
import { useEconomy } from './useEconomy'

const EVERY_TEXT = { quarter: 'hvert kvartal', half: 'hvert halve år', year: 'om året' } as const
const kr = (ore: number) => formatKr(ore, true)
const shortDate = (day: string) => parseDay(day).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })

/** How often, from when (not started yet) and whether it can change, for a regular post's second line. */
function regularText(it: EconomyItem, today: string): string {
  const parts = [it.every === 'month' || it.every === 'once' ? 'Hver måned' : `${kr(it.amount)} ${EVERY_TEXT[it.every]}`]
  if (it.pay_day === 'first_bank' || it.pay_day === 'last_bank')
    parts.push(it.pay_day === 'first_bank' ? 'første bankdag' : 'sidste bankdag')
  // A banking-day post starts on its month's 1st; say the day it is first paid.
  const first = paymentIn(it, yearMonthOf(it.start_on)) ?? it.start_on
  if (first > today) parts.push(`fra ${shortDate(first)}`)
  if (it.varies) parts.push('kan ændre sig')
  return parts.join(' · ')
}

/** The loading / failed state both pages show before anything is cached. */
function Loading({ failed }: { failed: boolean }) {
  return failed ? (
    <Notice mood="sover" title="Kunne ikke hente jeres økonomi" alert>
      Tjek forbindelsen, og træk ned for at prøve igen.
    </Notice>
  ) : (
    <Toaster mode="loading" caption="Henter…" />
  )
}

/**
 * Økonomi → Konto: one account at a time, picked at the top (the accounts the family made; 0030). What is left on it
 * this month, this month's one-offs, the coming bills, the regular incomes, transfers and expenses.
 */
export function AccountPage({ householdId }: ModuleProps) {
  const { items, accounts, loaded, failed, add, update, remove, addAccount } = useEconomy(householdId)
  const { members } = useHome()
  const [sheet, setSheet] = useState<{ item?: EconomyItem } | null>(null)
  const [newAccount, setNewAccount] = useState(false)
  const pickKey = `economy:account:${householdId}`
  const [picked, setPicked] = useState<string | null>(() => load(pickKey, null))

  const today = isoDay(new Date())
  const ym = yearMonthOf(today)
  const monthName = parseDay(today).toLocaleDateString('da-DK', { month: 'long' })
  const adults = members.filter((m) => m.role === 'admin')
  // A deleted account (or none picked yet): the first one, which is Fælles for a family that started with 0030.
  const shown: EconomyAccount | undefined = accounts.find((a) => a.id === picked) ?? accounts[0]
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? 'en slettet konto'
  const pick = (value: string) => {
    setPicked(value)
    save(pickKey, value)
  }
  const here = (it: EconomyItem) => it.account_id === shown?.id || it.to_account_id === shown?.id
  const own = items.filter(here)
  const sum = shown ? accountMonth(items, shown.id, ym) : null
  // One-offs of this month and planned ones (later): the rest belong to past months.
  const once = own
    .filter((it) => it.every === 'once' && (paymentIn(it, ym) || it.start_on > today))
    .sort((a, b) => (a.start_on < b.start_on ? -1 : 1))
  // The next few only (expenses paid from this account): the full list of fixed posts is further down.
  const bills = upcomingBills(
    own.filter((it) => it.account_id === shown?.id),
    today,
    31,
  ).slice(0, 3)
  // The same rule as the total (runsIn), plus posts that start later (marked "fra …", not in the total yet).
  const running = own.filter((it) => it.every !== 'once' && (runsIn(it, ym) || it.start_on > today))
  const byMonth = (a: EconomyItem, b: EconomyItem) => perMonth(b) - perMonth(a)
  const incomes = running.filter((it) => it.kind === 'income').sort(byMonth)
  const transfers = running.filter((it) => it.kind === 'transfer').sort(byMonth)
  const expenses = running.filter((it) => it.kind === 'expense').sort(byMonth)
  const who = (id: string | null) => members.find((m) => m.user_id === id)
  const spread = running.some((it) => it.kind === 'expense' && it.every !== 'month')

  /** "+ 500 kr" for money coming in, plain for money going out. */
  const signed = (it: EconomyItem, ore: number) =>
    it.kind === 'income' || (it.kind === 'transfer' && it.to_account_id === shown?.id) ? `+ ${kr(ore)}` : kr(ore)
  /** A transfer's direction seen from this account: "Til Fælles" or "Fra Lønkonto". */
  const direction = (it: EconomyItem) =>
    it.account_id === shown?.id ? `Til ${accountName(it.to_account_id)}` : `Fra ${accountName(it.account_id)}`

  const open = (item?: EconomyItem) => setSheet({ item })

  let body
  if (!loaded && accounts.length === 0) {
    body = <Loading failed={failed} />
  } else if (!shown || !sum) {
    body = (
      <EmptyState mascot="sover" title="Opret jeres første konto">
        Fx Fælles og en lønkonto til hver af jer. Så kan I skrive løn, udgifter og overførsler ind.
      </EmptyState>
    )
  } else if (own.length === 0) {
    body = (
      <EmptyState mascot="sover" title={`Intet på ${shown.name} endnu`}>
        Tilføj løn, faste udgifter eller en overførsel fra en anden konto.
      </EmptyState>
    )
  } else {
    // What goes out of the account, in the bar and its legend (tones 1–2; 3 is what is left).
    const out: { label: string; value: number; tone: ShareTone }[] = [
      { label: 'Udgifter', value: sum.fixed + sum.once, tone: 1 },
      ...(sum.transferOut > 0 ? [{ label: 'Overført herfra', value: sum.transferOut, tone: 2 as const }] : []),
    ]
    const inTotal = sum.income + sum.transferIn
    body = (
      <>
        <section className="economy-hero" aria-label={`Tilbage i ${monthName}`}>
          <div className="economy-hero__top">
            <div>
              <p className="economy-hero__label">
                Tilbage på {shown.name} i {monthName}
              </p>
              <p className={`economy-hero__left${sum.left < 0 ? ' is-negative' : ''}`}>{kr(sum.left)}</p>
            </div>
            <Mascot mood={sum.left < 0 ? 'braendt' : 'glad'} size={64} />
          </div>
          <Shares
            total={Math.max(inTotal, inTotal - sum.left)}
            parts={[...out.map(({ value, tone }) => ({ value, tone })), { value: sum.left, tone: 3 }]}
          />
          <dl className="economy-sum">
            <div>
              <dt>Indtægter</dt>
              <dd>{kr(sum.income)}</dd>
            </div>
            {sum.transferIn > 0 && (
              <div>
                <dt>Overført hertil</dt>
                <dd>+ {kr(sum.transferIn)}</dd>
              </div>
            )}
            {out.map(({ label, value, tone }) => (
              <div key={label}>
                <dt>
                  <ShareDot tone={tone} />
                  {label}
                </dt>
                <dd>− {kr(value)}</dd>
              </div>
            ))}
            <div className="economy-sum__total">
              <dt>
                <ShareDot tone={3} />
                Tilbage
              </dt>
              <dd>{kr(sum.left)}</dd>
            </div>
          </dl>
          {spread && <p className="economy-hero__note">Regninger, der kommer sjældnere end hver måned, tæller med en del hver måned.</p>}
        </section>

        {once.length > 0 && (
          <Card title="Enkeltposter" flush>
            {once.map((it) => {
              const by = who(it.created_by)
              return (
                <NavRow
                  key={it.id}
                  media={by ? <Avatar member={by} size="sm" /> : undefined}
                  icon={by ? undefined : 'receipt'}
                  label={
                    <span className="economy-row">
                      {it.name}
                      <span className="economy-row__sub">
                        {[shortDate(it.start_on), it.kind === 'transfer' ? direction(it) : it.category].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  }
                  value={signed(it, it.amount)}
                  onClick={() => open(it)}
                />
              )
            })}
          </Card>
        )}

        {bills.length > 0 && (
          <Card title="Næste regninger" flush>
            {bills.map(({ item: it, day }) => (
              <NavRow
                key={`${it.id}:${day}`}
                media={
                  <span className="economy-date">
                    <b>{parseDay(day).getDate()}.</b>
                    {parseDay(day).toLocaleDateString('da-DK', { month: 'short' }).replace('.', '')}
                  </span>
                }
                label={
                  <span className="economy-row">
                    {it.name}
                    <span className="economy-row__sub">{regularText(it, today)}</span>
                  </span>
                }
                value={kr(it.amount)}
                onClick={() => open(it)}
              />
            ))}
          </Card>
        )}

        {incomes.length > 0 && (
          <Card title="Indtægter pr. måned" flush>
            {incomes.map((it) => (
              <NavRow
                key={it.id}
                label={
                  <span className="economy-row">
                    {it.name}
                    <span className="economy-row__sub">{regularText(it, today)}</span>
                  </span>
                }
                value={kr(perMonth(it))}
                onClick={() => open(it)}
              />
            ))}
          </Card>
        )}

        {transfers.length > 0 && (
          <Card title="Overførsler pr. måned" flush>
            {transfers.map((it) => (
              <NavRow
                key={it.id}
                label={
                  <span className="economy-row">
                    {direction(it)}
                    <span className="economy-row__sub">{[it.name, regularText(it, today)].join(' · ')}</span>
                  </span>
                }
                value={signed(it, perMonth(it))}
                onClick={() => open(it)}
              />
            ))}
          </Card>
        )}

        {expenses.length > 0 && (
          <Card title="Faste udgifter pr. måned" flush>
            {expenses.map((it) => (
              <NavRow
                key={it.id}
                label={
                  <span className="economy-row">
                    {it.name}
                    <span className="economy-row__sub">{[it.category, regularText(it, today)].filter(Boolean).join(' · ')}</span>
                  </span>
                }
                value={kr(perMonth(it))}
                onClick={() => open(it)}
              />
            ))}
          </Card>
        )}
      </>
    )
  }

  return (
    <main className="economy-page">
      {accounts.length > 1 && shown && (
        <Chips label="Konto" options={accounts.map((a) => ({ value: a.id, label: a.name }))} value={shown.id} onChange={pick} />
      )}
      {body}
      {loaded && (
        <PageBar>
          <div className="economy-bar-bottom">
            {shown ? (
              <Button variant="primary" wide onClick={() => open()}>
                <Icon name="plus" size={20} />
                Tilføj
              </Button>
            ) : (
              <Button variant="primary" wide onClick={() => setNewAccount(true)}>
                <Icon name="plus" size={20} />
                Ny konto
              </Button>
            )}
          </div>
        </PageBar>
      )}
      {sheet && shown && (
        <ItemSheet
          item={sheet.item}
          accounts={accounts}
          account={shown.id}
          onSave={(id, draft) => (sheet.item ? update(id, draft, sheet.item.updated_at) : add(id, draft))}
          onDelete={sheet.item ? () => remove(sheet.item!.id) : undefined}
          onClose={() => setSheet(null)}
        />
      )}
      {newAccount && <AccountSheet adults={adults} members={members} onSave={addAccount} onClose={() => setNewAccount(false)} />}
    </main>
  )
}

/**
 * Økonomi → Oversigt: every account's month side by side, and what is left in all (a transfer leaves one account and
 * arrives on another, so it is counted once). Accounts are added, renamed, re-owned and deleted here.
 */
export function OverviewPage({ householdId }: ModuleProps) {
  const { items, accounts, loaded, failed, addAccount, updateAccount, removeAccount } = useEconomy(householdId)
  const { members } = useHome()
  const [sheet, setSheet] = useState<{ account?: EconomyAccount } | null>(null)

  const today = isoDay(new Date())
  const ym = yearMonthOf(today)
  const monthName = parseDay(today).toLocaleDateString('da-DK', { month: 'long' })
  const adults = members.filter((m) => m.role === 'admin')
  const rows = accounts.map((a) => ({ account: a, sum: accountMonth(items, a.id, ym) }))
  const left = rows.reduce((total, r) => total + r.sum.left, 0)
  const ownerName = (id: string | null) =>
    id === null ? 'Fælles' : (members.find((m) => m.user_id === id)?.display_name ?? 'Tidligere voksen')

  let body
  if (!loaded && accounts.length === 0) {
    body = <Loading failed={failed} />
  } else if (accounts.length === 0) {
    body = (
      <EmptyState mascot="sover" title="Her kommer jeres overblik">
        Opret jeres konti, fx Fælles og en lønkonto til hver af jer. Så ser I her, hvad der er tilbage på hver.
      </EmptyState>
    )
  } else {
    body = (
      <>
        <section className="economy-hero" aria-label={`Tilbage i alt i ${monthName}`}>
          <div className="economy-hero__top">
            <div>
              <p className="economy-hero__label">Tilbage i alt i {monthName}</p>
              <p className={`economy-hero__left${left < 0 ? ' is-negative' : ''}`}>{kr(left)}</p>
            </div>
            <Mascot mood={left < 0 ? 'braendt' : 'glad'} size={64} />
          </div>
        </section>

        <Card title="Konti denne måned" hint="Tryk på en konto for at omdøbe den, skifte ejer eller slette den." flush>
          {rows.map(({ account: a, sum }) => (
            <NavRow
              key={a.id}
              label={
                <span className="economy-row">
                  {a.name}
                  <span className="economy-row__sub">
                    {ownerName(a.owner_id)} · Ind {kr(sum.income + sum.transferIn)} · Ud {kr(sum.fixed + sum.once + sum.transferOut)}
                  </span>
                </span>
              }
              value={kr(sum.left)}
              onClick={() => setSheet({ account: a })}
            />
          ))}
        </Card>
      </>
    )
  }

  const editing = sheet?.account
  return (
    <main className="economy-page">
      {body}
      {loaded && (
        <PageBar>
          <div className="economy-bar-bottom">
            <Button variant="primary" wide onClick={() => setSheet({})}>
              <Icon name="plus" size={20} />
              Ny konto
            </Button>
          </div>
        </PageBar>
      )}
      {sheet && (
        <AccountSheet
          account={editing}
          adults={adults}
          members={members}
          onSave={(id, draft) => (editing ? updateAccount(id, draft) : addAccount(id, draft))}
          onDelete={editing ? () => removeAccount(editing.id) : undefined}
          onClose={() => setSheet(null)}
        />
      )}
    </main>
  )
}
