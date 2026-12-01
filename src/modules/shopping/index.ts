import type { HubModule } from '../../core/module'
import { ShoppingPage } from './ShoppingPage'
import { ShoppingSettings } from './ShoppingSettings'
import './shopping.css'

/** Public entry point of the shopping module (the only file other code may import). */
export const shoppingModule: HubModule = {
  id: 'shopping',
  title: 'Indkøb',
  icon: 'basket',
  Page: ShoppingPage,
  Settings: ShoppingSettings,
}
