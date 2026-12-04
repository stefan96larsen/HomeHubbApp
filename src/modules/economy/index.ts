import type { HubModule } from '../../core/module'
import { EconomyPage } from './EconomyPage'
import './economy.css'

/** Økonomi → Fælles: the joint account's month (the adults only; see docs/OEKONOMI-PLAN.md). */
export const economyModule: HubModule = {
  id: 'economy',
  title: 'Fælles',
  icon: 'wallet',
  Page: EconomyPage,
}
