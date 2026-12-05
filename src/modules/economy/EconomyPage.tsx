import { useState } from 'react'
import { load, save } from '../../core/storage'
import type { Member } from '../../core/types'
import { isoDay, parseDay } from '../../core/dates'
import { accountMonth, paymentIn, perMonth, runsIn, upcomingBills, yearMonthOf, type EconomyItem } from '../../core/economy'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { formatKr } from '../../core/money'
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
import { ItemSheet } from './ItemSheet'
import { useEconomy } from './useEconomy'

const EVERY_TEXT = { quarter: 'hvert kvartal', half: 'hvert halve år', year: 'om året' } as const
const kr = (ore: number) => formatKr(ore, true)
const shortDate = (day: string) => parseDay(day).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })

/** How often, from when (not started yet) and whether it can change, for a regular post's second line. */
function regularText(it: EconomyItem, today: string): string {
  const parts = [it.every === 'month' || it.every === 'once' ? 'Hver måned' : `${kr(it.amount)} ${EVERY_TEXT[it.every]}`]
  if (it.start_on > today) parts.push(`fra ${shortDate(it.start_on)}`)
  if (it.varies) parts.push('kan ændre sig')
  return parts.join(' · ')
}

/** The joint account in the picker (a person's account is their user id). */
const JOINT = 'joint'

interface Account {
  id: string | null
  name: string
  whose: string
}

/** "Mads" → "Mads'", "Mor" → "Mors" (Danish genitive). */
const genitive = (name: string) => (/[sxz]$/i.test(name) ? `${name}'` : `${name}s`)

/**
 * The accounts the adults share: the joint one, each adult's own, then the account of anyone who still has posts but is
 * no longer an adult but still has posts or pays into the joint account (they stay visible, editable and in the totals).
 */
function accounts(adults: Member[], members: Member[], items: EconomyItem[], me: string): Account[] {
  const person = (id: string, name: string): Account => ({ id, name, whose: id === me ? 'din konto' : `${genitive(name)} konto` })
  const list: Account[] = [{ id: null, name: 'Fælles', whose: 'fælleskontoen' }, ...adults.map((m) => person(m.user_id, m.display_name))]
  // Their own posts, or what they still pay into the joint account (an overførsel names them).
  for (const id of items.flatMap((it) => [it.owner_id, it.member_id])) {
    if (id && !list.some((a) => a.id === id))
      list.push(person(id, members.find((m) => m.user_id === id)?.display_name ?? 'Tidligere voksen'))
  }
  return list
}

/**
 * Økonomi → Konto: one account at a time, picked at the top (Fælles or an adult's own; the adults see them all, 0029).
 * What is left on it this month, this month's one-offs, the coming bills, the fixed posts.
 */
export function AccountPage({ householdId }: ModuleProps) {
  const { items, loaded, failed, add, update, remove } = useEconomy(householdId)
  const { members, me } = useHome()
  const [sheet, setSheet] = useState<{ item?: EconomyItem } | null>(null)
  const pickKey = `economy:account:${householdId}`
  const [picked, setPicked] = useState<string>(() => load(pickKey, JOINT))

  const today = isoDay(new Date())
  const ym = yearMonthOf(today)
  const monthName = parseDay(today).toLocaleDateString('da-DK', { month: 'long' })
  const myId = me?.user_id ?? ''
  const adults = members.filter((m) => m.role === 'admin')
  const list = accounts(adults, members, items, myId)
  // Someone who is no longer an adult: back to the joint account.
  const shown = list.find((a) => (a.id ?? JOINT) === picked) ?? list[0]
  const owner = shown.id
  const pick = (value: string) => {
    setPicked(value)
    save(pickKey, value)
  }
  const own = items.filter((it) => it.owner_id === owner)
  const sum = accountMonth(items, owner, ym)
  // A person's account: what they pay into the joint account (fælles incomes that name them; also on Fælles).
  const toJoint =
    owner === null
      ? []
      : items.filter(
          (it) => it.owner_id === null && it.kind === 'income' && it.member_id === owner && (runsIn(it, ym) || paymentIn(it, ym) !== null),
        )
  // One-offs of this month and planned ones (later): the rest belong to past months.
  const once = own
    .filter((it) => it.every === 'once' && (paymentIn(it, ym) || it.start_on > today))
    .sort((a, b) => (a.start_on < b.start_on ? -1 : 1))
  // The next few only: the full list of fixed posts is further down.
  const bills = upcomingBills(own, today, 31).slice(0, 3)
  // The same rule as the total (runsIn), plus posts that start later (marked "fra …", not in the total yet).
  const running = own.filter((it) => it.every !== 'once' && (runsIn(it, ym) || it.start_on > today))
  const byMonth = (a: EconomyItem, b: EconomyItem) => perMonth(b) - perMonth(a)
  const incomes = running.filter((it) => it.kind === 'income').sort(byMonth)
  const expenses = running.filter((it) => it.kind === 'expense').sort(byMonth)
  const who = (id: string | null) => members.find((m) => m.user_id === id)
  const spread = running.some((it) => it.kind === 'expense' && it.every !== 'month')

  // What goes out of the account, in the bar and its legend (tones 1–2; 3 is what is left).
  const out: { label: string; value: number; tone: ShareTone }[] = owner
    ? [
        { label: 'Til fælleskontoen', value: sum.toJoint, tone: 1 },
        { label: 'Egne udgifter', value: sum.fixed + sum.once, tone: 2 },
      ]
    : [
        { label: 'Faste udgifter', value: sum.fixed, tone: 1 },
        { label: 'Enkeltudgifter', value: sum.once, tone: 2 },
      ]

  const open = (item?: EconomyItem) => setSheet({ item })

  let body
  if (!loaded && items.length === 0) {
    body = failed ? (
      <Notice mood="sover" title="Kunne ikke hente jeres økonomi" alert>
        Tjek forbindelsen, og træk ned for at prøve igen.
      </Notice>
    ) : (
      <Toaster mode="loading" caption="Henter…" />
    )
  } else if (own.length === 0 && toJoint.length === 0) {
    body = owner ? (
      <EmptyState mascot="sover" title={`Her kommer ${shown.whose}`}>
        Start med løn og egne faste udgifter, fx mobil og fritid.
      </EmptyState>
    ) : (
      <EmptyState mascot="sover" title="Her kommer jeres budget">
        Start med det, I hver sætter ind på fælleskontoen, og jeres faste udgifter.
      </EmptyState>
    )
  } else {
    body = (
      <>
        <section className="economy-hero" aria-label={`Tilbage i ${monthName}`}>
          <div className="economy-hero__top">
            <div>
              <p className="economy-hero__label">
                Tilbage på {shown.whose} i {monthName}
              </p>
              <p className={`economy-hero__left${sum.left < 0 ? ' is-negative' : ''}`}>{kr(sum.left)}</p>
            </div>
            <Mascot mood={sum.left < 0 ? 'braendt' : 'glad'} size={64} />
          </div>
          <Shares
            total={Math.max(sum.income, sum.income - sum.left)}
            parts={[...out.map(({ value, tone }) => ({ value, tone })), { value: sum.left, tone: 3 }]}
          />
          <dl className="economy-sum">
            <div>
              <dt>Ind på {shown.whose}</dt>
              <dd>{kr(sum.income)}</dd>
            </div>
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
              // Who wrote it, on the joint account (a person's own: the face would mostly be theirs).
              const by = owner ? undefined : who(it.created_by)
              return (
                <NavRow
                  key={it.id}
                  media={by ? <Avatar member={by} size="sm" /> : undefined}
                  icon={by ? undefined : 'receipt'}
                  label={
                    <span className="economy-row">
                      {it.name}
                      <span className="economy-row__sub">
                        {shortDate(it.start_on)}
                        {it.category ? ` · ${it.category}` : ''}
                      </span>
                    </span>
                  }
                  value={`${it.kind === 'income' ? '+ ' : ''}${kr(it.amount)}`}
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
          <Card title="Ind pr. måned" flush>
            {incomes.map((it) => (
              <NavRow
                key={it.id}
                label={
                  <span className="economy-row">
                    {it.name}
                    <span className="economy-row__sub">
                      {[who(it.member_id)?.display_name, regularText(it, today)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                }
                value={kr(perMonth(it))}
                onClick={() => open(it)}
              />
            ))}
          </Card>
        )}

        {toJoint.length > 0 && (
          <Card title="Til fælleskontoen pr. måned" hint="Står også på Fælles." flush>
            {toJoint.map((it) => (
              <NavRow
                key={it.id}
                label={
                  <span className="economy-row">
                    {it.name}
                    <span className="economy-row__sub">{it.every === 'once' ? shortDate(it.start_on) : regularText(it, today)}</span>
                  </span>
                }
                value={kr(it.every === 'once' ? it.amount : perMonth(it))}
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
      {adults.length > 0 && (
        <Chips label="Konto" options={list.map((a) => ({ value: a.id ?? JOINT, label: a.name }))} value={owner ?? JOINT} onChange={pick} />
      )}
      {body}
      <PageBar>
        <div className="economy-bar-bottom">
          <Button variant="primary" wide onClick={() => open()}>
            <Icon name="plus" size={20} />
            Tilføj
          </Button>
        </div>
      </PageBar>
      {sheet && (
        <ItemSheet
          item={sheet.item}
          accounts={list}
          account={owner}
          me={myId}
          onSave={(id, draft) => (sheet.item ? update(id, draft, sheet.item.updated_at) : add(id, draft))}
          onDelete={sheet.item ? () => remove(sheet.item!.id) : undefined}
          onClose={() => setSheet(null)}
        />
      )}
    </main>
  )
}

/**
 * Økonomi → Oversigt: every account's month side by side, and what is left in all. Money paid into the joint account
 * is counted once (it leaves a person's account and arrives on the joint one).
 */
export function OverviewPage({ householdId }: ModuleProps) {
  const { items, loaded, failed } = useEconomy(householdId)
  const { members, me } = useHome()

  const today = isoDay(new Date())
  const ym = yearMonthOf(today)
  const monthName = parseDay(today).toLocaleDateString('da-DK', { month: 'long' })
  const adults = members.filter((m) => m.role === 'admin')
  const rows = accounts(adults, members, items, me?.user_id ?? '').map((a) => ({ ...a, sum: accountMonth(items, a.id, ym) }))
  const left = rows.reduce((total, r) => total + r.sum.left, 0)

  let body
  if (!loaded && items.length === 0) {
    body = failed ? (
      <Notice mood="sover" title="Kunne ikke hente jeres økonomi" alert>
        Tjek forbindelsen, og træk ned for at prøve igen.
      </Notice>
    ) : (
      <Toaster mode="loading" caption="Henter…" />
    )
  } else if (items.length === 0) {
    body = (
      <EmptyState mascot="sover" title="Her kommer jeres overblik">
        Tilføj løn og udgifter på siden Konto, så ser I her, hvad der er tilbage på hver konto.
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

        <Card title="Pr. konto denne måned" flush>
          {rows.map((r) => (
            <NavRow
              key={r.id ?? JOINT}
              label={
                <span className="economy-row">
                  {r.name}
                  <span className="economy-row__sub">
                    Ind {kr(r.sum.income)} · Ud {kr(r.sum.income - r.sum.left)}
                  </span>
                </span>
              }
              value={kr(r.sum.left)}
            />
          ))}
        </Card>
      </>
    )
  }

  return <main className="economy-page">{body}</main>
}
