import type { HubModule } from '../../core/module'
import { TodoPage } from './TodoPage'
import './todo.css'

/** Opgaver: the family's shared to-do list for the home (everyone in the family). */
export const todoModule: HubModule = {
  id: 'todo',
  title: 'Opgaver',
  icon: 'checklist',
  Page: TodoPage,
  // Changes made without signal are sent wherever the app opens, not only once Opgaver is shown (like Liste).
  keepMounted: true,
}
