import type { HubModule } from '../core/module'
import type { Member } from '../core/types'
import type { IconName } from '../ui'
import { shoppingModule } from '../modules/shopping'
import { spendingModule } from '../modules/spending'
import { mealsModule } from '../modules/meals'
import { economyModule, economyOverviewModule } from '../modules/economy'
import { todoModule } from '../modules/todo'

/**
 * An area of the app (Indkøb, Økonomi …): a tile on the Hjem screen and its own set of swipeable pages.
 * Hjem (and its button in the header) only exists for someone who can see more than one area.
 */
export interface HubArea {
  /** Stable id, stored on the phone to reopen the app where it was left. */
  id: string
  title: string
  icon: IconName
  /** One short line under the title on Hjem. */
  hint: string
  /** Its pages, in swipe order (wrapping around). */
  modules: HubModule[]
  /** Who sees it; missing = everyone in the family. The database must enforce the same rule. */
  visibleTo?: (me: Member) => boolean
}

/**
 * Every area, in the order of the Hjem screen. The first one is for everyone (no `visibleTo`): it is where the app
 * opens before it knows who you are. Add new modules with `npm run new:module -- <id> "<Title>"` (it
 * registers them in the first area; move them if they belong elsewhere).
 */
export const AREAS: HubArea[] = [
  {
    id: 'indkoeb',
    title: 'Indkøb',
    icon: 'basket',
    hint: 'Liste, forbrug og madplan',
    modules: [
      shoppingModule,
      spendingModule,
      mealsModule,
      // new modules are inserted above this line
    ],
  },
  {
    id: 'oekonomi',
    title: 'Økonomi',
    icon: 'wallet',
    hint: 'Indtægter og udgifter',
    modules: [economyModule, economyOverviewModule],
    // The adults; the database enforces the same (economy_items RLS, private.is_admin).
    visibleTo: (me) => me.role === 'admin',
  },
  {
    id: 'opgaver',
    title: 'Opgaver',
    icon: 'checklist',
    hint: 'Familiens to-do-liste',
    // Everyone in the family, children too (RLS: private.is_member).
    modules: [todoModule],
  },
]
