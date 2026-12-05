import type { HubModule } from '../../core/module'
import { JointPage, MinePage } from './EconomyPage'
import './economy.css'

/** Økonomi → Fælles: the joint account's month (the adults only; see docs/OEKONOMI-PLAN.md). */
export const economyModule: HubModule = {
  id: 'economy',
  title: 'Fælles',
  icon: 'wallet',
  Page: JointPage,
}

/** Økonomi → Mig: your own account's month (only you see your posts), with what you pay into the joint account. */
export const economyMineModule: HubModule = {
  id: 'economy-mine',
  title: 'Mig',
  icon: 'wallet',
  Page: MinePage,
}
