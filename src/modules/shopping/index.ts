import type { HubModule } from '../../core/module'
import { ShoppingPage } from './ShoppingPage'
import { ShoppingSettings } from './ShoppingSettings'
import './shopping.css'

/** Public entry point of the shopping module (the only file other code may import). */
export const shoppingModule: HubModule = {
  id: 'shopping',
  title: 'Liste', // the area is Indkøb
  icon: 'basket',
  Page: ShoppingPage,
  // Its hook sends changes made offline and keeps the list live, also while the app is on another page.
  keepMounted: true,
  Settings: ShoppingSettings,
}
