import { REALTIME_SUBSCRIBE_STATES, type RealtimePostgresInsertPayload, type RealtimePostgresUpdatePayload } from '@supabase/supabase-js'
import { supabase } from './supabase'

type Row = Record<string, unknown>

/** What a page hears about one table. */
export interface TableListener {
  /** A change to one of the family's rows (filtered by household). A delete never arrives here: see onDelete. */
  onChange?: (change: RealtimePostgresInsertPayload<Row> | RealtimePostgresUpdatePayload<Row>) => void
  /**
   * A row deleted, by id. Realtime can't filter deletes by household (the old row carries only its id), so this hears
   * every delete in the table: ids from other families simply match nothing the page has. Never set replica identity
   * full on these tables: this listener would then receive other families' whole deleted rows.
   */
  onDelete?: (id: string) => void
}

/**
 * One realtime channel for a page's tables in one household. `onConnected` runs on the first connect and after every
 * reconnect, when changes may have been missed: read everything again there. Returns the function that closes it.
 */
export function householdChannel(
  topic: string,
  householdId: string,
  tables: Record<string, TableListener>,
  onConnected: () => void,
): () => void {
  const channel = supabase.channel(`${topic}:${householdId}:${crypto.randomUUID()}`)
  for (const [table, { onChange, onDelete }] of Object.entries(tables)) {
    if (onChange)
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` }, (change) => {
        // Not expected (a filtered listener gets no deletes while the table keeps the default replica identity): dropped in case.
        if (change.eventType !== 'DELETE') onChange(change)
      })
    if (onDelete)
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (change) => {
        const id = (change.old as { id?: string }).id
        if (id) onDelete(id)
      })
  }
  channel.subscribe((status) => {
    if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) onConnected()
  })
  return () => void supabase.removeChannel(channel)
}
