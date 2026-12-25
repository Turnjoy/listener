export interface Device {
  id: string
  user_id: string
  installation_id: string
  slot_number: number
  display_name: string
  whatsapp_number: string
  platform: string
  app_version?: string | null
  enabled_apps?: string[] | null
  android_version?: string | null
  last_seen_at: string | null
  last_sync_at: string | null
  is_active?: boolean
  slot_released_at?: string | null
  created_at: string
  updated_at: string
}

export interface NotificationRow {
  id: string
  user_id: string
  device_id: string | null
  app_package?: string | null
  app_name?: string | null
  sender_name: string
  notification_title: string
  message_preview: string | null
  notification_category: string | null
  conversation_name: string | null
  category?: string | null
  activity_category?: string | null
  conversation_key?: string | null
  is_group?: boolean
  origin?: string | null
  account_label?: string | null
  received_at: string
  is_read: boolean
  is_outgoing?: boolean
  deduplication_key: string
  created_at: string
  devices?: {
    slot_number: number
    display_name: string
    whatsapp_number: string
  } | null
}

/** One row per conversation from public.conversation_summaries(). */
export interface ConversationSummary {
  app_package: string
  app_name: string
  conversation_key: string
  title: string
  category: string
  last_at: string
  last_preview: string | null
  last_is_outgoing: boolean
  last_origin: string | null
  message_count: number
  unread_count: number
  archived: boolean
  is_group: boolean
}

/** One row per app from public.app_summaries(). */
export interface AppSummary {
  app_package: string
  app_name: string
  conversation_count: number
  message_count: number
  unread_count: number
  latest_at: string | null
  has_data: boolean
}

export type Section = 'conversations' | 'activity' | 'archived' | 'devices' | 'apps' | 'settings'
