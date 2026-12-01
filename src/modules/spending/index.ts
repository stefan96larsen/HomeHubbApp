import type { HubModule } from '../../core/module'
import { SpendingPage } from './SpendingPage'
import './spending.css'

/** Public entry point of the spending module (the only file other code may import). */
export const spendingModule: HubModule = {
  id: 'spending',
  title: 'Forbrug',
  icon: 'receipt',
  Page: SpendingPage,
}
