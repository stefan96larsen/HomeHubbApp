import type { Member } from '../core/types'
import type { HubArea } from './modules'

/** Where the app was left: the area, and per area the page last shown there. Stored on the phone. */
export interface Place {
  area: string
  pages: Record<string, string>
}

/** The areas this person may see, in Hjem order. */
export function visibleAreas(areas: HubArea[], me: Member | null): HubArea[] {
  return areas.filter((a) => !a.visibleTo || (me !== null && a.visibleTo(me)))
}

/**
 * The area and page to show: the stored ones while they still exist and may be seen (a page can be removed, an area
 * hidden from this person), else the first area and its first page.
 */
export function resolvePlace(place: unknown, areas: HubArea[]): { area: HubArea; index: number } {
  const p = isPlace(place) ? place : null
  const area = areas.find((a) => a.id === p?.area) ?? areas[0]
  const index = Math.max(
    0,
    area.modules.findIndex((m) => m.id === p?.pages[area.id]),
  )
  return { area, index }
}

/** The place after showing `moduleId` in `areaId`; the other areas keep their last page. */
export function moveTo(place: unknown, areaId: string, moduleId: string): Place {
  const pages = isPlace(place) ? place.pages : {}
  return { area: areaId, pages: { ...pages, [areaId]: moduleId } }
}

function isPlace(v: unknown): v is Place {
  if (!v || typeof v !== 'object') return false
  const p = v as Partial<Place>
  return typeof p.area === 'string' && !!p.pages && typeof p.pages === 'object'
}
