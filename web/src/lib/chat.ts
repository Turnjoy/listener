import type { NotificationRow } from './types'

/** Display name of the chat a notification belongs to. */
export function chatName(n: NotificationRow): string {
  return (
    n.conversation_name?.trim() ||
    n.sender_name?.trim() ||
    n.notification_title?.trim() ||
    'Unknown'
  )
}

/** Stable grouping key — chats are per-device (each phone has its own WhatsApp). */
export function chatKey(n: NotificationRow): string {
  return `${n.device_id}|${chatName(n).toLowerCase()}`
}
