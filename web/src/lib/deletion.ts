import { supabase } from './supabase'

/**
 * Inbox deletion. Every delete writes a tombstone FIRST so collector phones
 * with stale offline queues cannot resurrect the data on next sync
 * (enforced server-side by public.ingest_notifications).
 * Never touches devices, auth, or settings.
 */

async function insertTombstones(rows: object[]) {
  const { error } = await supabase.from('deletion_tombstones').insert(rows)
  // Never proceed with deletes if the tombstone write failed — that would
  // silently disable offline-delete protection.
  if (error) throw new Error(`Tombstone write failed: ${error.message}`)
}

export async function deleteConversation(convKey: string, appPackage: string) {
  await insertTombstones([
    { scope: 'conversation', app_package: appPackage, conversation_key: convKey },
  ])
  await supabase.from('notifications').delete().eq('conversation_key', convKey)
  await supabase.from('conversation_meta').delete().eq('conversation_key', convKey)
}

export async function deleteConversationsBulk(items: { key: string; app: string }[]) {
  if (items.length === 0) return
  await insertTombstones(
    items.map((i) => ({ scope: 'conversation', app_package: i.app, conversation_key: i.key }))
  )
  for (const i of items) {
    await supabase.from('notifications').delete().eq('conversation_key', i.key)
    await supabase.from('conversation_meta').delete().eq('conversation_key', i.key)
  }
}

export async function deleteAppInbox(appPackage: string) {
  await insertTombstones([
    { scope: 'app', app_package: appPackage, conversation_key: null },
  ])
  await supabase.from('notifications').delete().eq('app_package', appPackage)
  await supabase.from('conversation_meta').delete().eq('app_package', appPackage)
}

/** Deletes ALL inbox messages/conversations across every app.
 *  Devices, slots, auth and settings are untouched. */
export async function deleteAllInbox() {
  await insertTombstones([{ scope: 'all', app_package: null, conversation_key: null }])
  await supabase.from('notifications').delete().neq('id', '00000000-0000-0000-0000-000000000000')
  await supabase.from('conversation_meta').delete().neq('conversation_key', '')
}

// ---- archive -----------------------------------------------------------

export async function setArchived(convKey: string, appPackage: string, title: string, archived: boolean) {
  const { error } = await supabase.from('conversation_meta').upsert(
    {
      conversation_key: convKey,
      app_package: appPackage,
      title,
      archived,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,conversation_key' }
  )
  if (error) throw new Error(error.message)
}
