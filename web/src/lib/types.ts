export interface Device {
  id: string
  user_id: string
  installation_id: string
  slot_number: number
  display_name: string
  whatsapp_number: string
  platform: string
  last_seen_at: string | null
  last_sync_at: string | null
  created_at: string
  updated_at: string
}

export interface NotificationRow {
  id: string
  user_id: string
  device_id: string
  sender_name: string
  notification_title: string
  message_preview: string | null
  notification_category: string | null
  conversation_name: string | null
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

export type Section = 'all' | 'phone1' | 'phone2' | 'phone3' | 'devices' | 'settings'
