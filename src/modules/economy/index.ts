import type { HubModule } from '../../core/module'
import { AccountPage, OverviewPage } from './EconomyPage'
import './economy.css'

/** Økonomi → Konto: one account at a time, Fælles or an adult's own (the adults only; see docs/archive/OEKONOMI-PLAN.md). */
export const economyModule: HubModule = {
  id: 'economy',
  title: 'Konto',
  icon: 'wallet',
  Page: AccountPage,
}

/** Økonomi → Oversigt: every account's month side by side. */
export const economyOverviewModule: HubModule = {
  id: 'economy-overview',
  title: 'Oversigt',
  icon: 'wallet',
  Page: OverviewPage,
}
