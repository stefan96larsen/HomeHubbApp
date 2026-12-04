import type { ComponentType } from 'react'

/**
 * The contract every feature module fulfils (see docs/ARCHITECTURE.md).
 * A module lives in src/modules/<id>/ and exports one HubModule from its index.ts.
 */
export interface ModuleProps {
  householdId: string
}

export interface HubModule {
  /** Folder name, also the CSS class prefix (`.<id>-…`). */
  id: string
  /** Shown as the page title in the header (keep it one short word: neighbours are shown beside it). */
  title: string
  /** Kit icon name (src/ui/Icon.tsx), e.g. 'basket'. */
  icon?: string
  /** The module's main screen. */
  Page: ComponentType<ModuleProps>
  /**
   * Mounted from app start and kept mounted (hidden) while another page, area, Hjem or Settings is shown: for a page
   * whose hook does work that must not wait until it is opened (Liste sends its offline queue and stays live).
   */
  keepMounted?: boolean
  /** Optional cards rendered on the Settings screen, below the general settings. */
  Settings?: ComponentType<ModuleProps>
}
