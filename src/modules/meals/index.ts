import type { HubModule } from '../../core/module'
import { MealsPage } from './MealsPage'
import './meals.css'

/** Public entry point of the meals module (the only file other code may import). */
export const mealsModule: HubModule = {
  id: 'meals',
  title: 'Madplan',
  icon: 'pot',
  Page: MealsPage,
}
