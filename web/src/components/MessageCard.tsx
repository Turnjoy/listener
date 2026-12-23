import type { NotificationRow } from '../lib/types'
import { formatTime } from '../lib/format'

export default function MessageCard({
  n,
  onToggleRead,
}: {
  n: NotificationRow
  onToggleRead: (id: string, read: boolean) => void
}) {
  const slot = n.devices?.slot_number ?? 0
  const name = n.devices?.display_name || (slot ? `Phone ${slot}` : 'Unknown device')
  const wa = n.devices?.whatsapp_number

  return (
    <button
      onClick={() => onToggleRead(n.id, !n.is_read)}
      className={`w-full text-left rounded-xl border p-4 transition-colors ${
        n.is_read
          ? 'bg-panel border-line opacity-70'
          : 'bg-panel-2 border-accent/40'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`font-semibold truncate ${n.is_read ? 'text-text' : 'text-white'}`}>
              {n.sender_name || n.notification_title || 'Unknown sender'}
            </span>
            {!n.is_read && <span className="h-2 w-2 rounded-full bg-accent shrink-0" />}
          </div>
          <div className="mt-0.5 text-xs text-muted truncate">
            Phone {slot} · {name}
            {wa ? ` · WhatsApp: ${wa}` : ''}
          </div>
        </div>
        <span className="text-xs text-muted shrink-0">{formatTime(n.received_at)}</span>
      </div>
      {n.message_preview && (
        <p className="mt-2 text-sm text-text/90 line-clamp-3">“{n.message_preview}”</p>
      )}
      {n.conversation_name && n.conversation_name !== n.sender_name && (
        <p className="mt-1 text-xs text-muted">in {n.conversation_name}</p>
      )}
    </button>
  )
}
