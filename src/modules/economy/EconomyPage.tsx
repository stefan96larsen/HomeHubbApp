import { useState } from 'react'
import { isoDay, parseDay } from '../../core/dates'
import { jointMonth, paymentIn, perMonth, runsIn, upcomingBills, yearMonthOf, type EconomyItem } from '../../core/economy'
import { useHome } from '../../core/home'
import type { ModuleProps } from '../../core/module'
import { formatKr } from '../../core/money'
import { Avatar, Button, Card, EmptyState, Icon, Mascot, NavRow, Notice, PageBar, ShareDot, Shares, Toaster } from '../../ui'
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

/** Økonomi → Fælles: what is left on the joint account this month, this month's one-offs, the coming bills, the fixed posts. */
export function EconomyPage({ householdId }: ModuleProps) {
  const { items, loaded, failed, add, update, remove } = useEconomy(householdId)
  const { members } = useHome()
  const [sheet, setSheet] = useState<{ item?: EconomyItem } | null>(null)

  const today = isoDay(new Date())
  const ym = yearMonthOf(today)
  const monthName = parseDay(today).toLocaleDateString('da-DK', { month: 'long' })
  const joint = items.filter((it) => it.owner_id === null)
  const sum = jointMonth(joint, ym)
  // One-offs of this month and planned ones (later): the rest belong to past months.
  const once = joint
    .filter((it) => it.every === 'once' && (paymentIn(it, ym) || it.start_on > today))
    .sort((a, b) => (a.start_on < b.start_on ? -1 : 1))
  // The next few only: the full list of fixed posts is further down.
  const bills = upcomingBills(joint, today, 31).slice(0, 3)
  // The same rule as the total (runsIn), plus posts that start later (marked "fra …", not in the total yet).
  const running = joint.filter((it) => it.every !== 'once' && (runsIn(it, ym) || it.start_on > today))
  const byMonth = (a: EconomyItem, b: EconomyItem) => perMonth(b) - perMonth(a)
  const incomes = running.filter((it) => it.kind === 'income').sort(byMonth)
  const expenses = running.filter((it) => it.kind === 'expense').sort(byMonth)
  const adults = members.filter((m) => m.role === 'admin')
  const who = (id: string | null) => members.find((m) => m.user_id === id)
  const spread = running.some((it) => it.kind === 'expense' && it.every !== 'month')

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
  } else if (joint.length === 0) {
    body = (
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
              <p className="economy-hero__label">Tilbage på fælleskontoen i {monthName}</p>
              <p className={`economy-hero__left${sum.left < 0 ? ' is-negative' : ''}`}>{kr(sum.left)}</p>
            </div>
            <Mascot mood={sum.left < 0 ? 'braendt' : 'glad'} size={64} />
          </div>
          <Shares
            total={Math.max(sum.income, sum.fixed + sum.once)}
            parts={[
              { value: sum.fixed, tone: 1 },
              { value: sum.once, tone: 2 },
              { value: sum.left, tone: 3 },
            ]}
          />
          <dl className="economy-sum">
            <div>
              <dt>Ind på fælleskontoen</dt>
              <dd>{kr(sum.income)}</dd>
            </div>
            <div>
              <dt>
                <ShareDot tone={1} />
                Faste udgifter
              </dt>
              <dd>− {kr(sum.fixed)}</dd>
            </div>
            <div>
              <dt>
                <ShareDot tone={2} />
                Enkeltudgifter
              </dt>
              <dd>− {kr(sum.once)}</dd>
            </div>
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
          adults={adults}
          onSave={(id, draft) => {
            if (!sheet.item) return add(id, draft)
            const { owner_id: _owner, ...rest } = draft
            return update(id, rest, sheet.item.updated_at)
          }}
          onDelete={sheet.item ? () => remove(sheet.item!.id) : undefined}
          onClose={() => setSheet(null)}
        />
      )}
    </main>
  )
}
