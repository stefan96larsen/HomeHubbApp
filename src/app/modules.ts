import type { HubModule } from '../core/module'
import { shoppingModule } from '../modules/shopping'
import { spendingModule } from '../modules/spending'
import { mealsModule } from '../modules/meals'

/**
 * Every feature of the hub, in tab order. Add new modules with
 * `npm run new:module -- <id> "<Title>"` (it registers them here).
 * A tab bar appears automatically once there is more than one module.
 */
export const MODULES: HubModule[] = [
  shoppingModule,
  spendingModule,
  mealsModule,
  // new modules are inserted above this line
]
