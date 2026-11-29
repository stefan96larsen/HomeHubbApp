import type { HubModule } from '../core/module'
import { shoppingModule } from '../modules/shopping'

/**
 * Every feature of the hub, in tab order. Add new modules with
 * `npm run new:module -- <id> "<Title>" <emoji>` (it registers them here).
 * A tab bar appears automatically once there is more than one module.
 */
export const MODULES: HubModule[] = [
  shoppingModule,
  // new modules are inserted above this line
]
