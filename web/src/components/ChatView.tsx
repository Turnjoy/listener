import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { chatName } from '../lib/chat'
import type { NotificationRow } from '../lib/types'
import { formatDateTime } from '../lib/format'

const CHAT_LIMIT = 300

/**
 * WhatsApp-style thread view for one conversation.
 * Fetches the latest messages for the chat directly (the dashboard list is
 * paginated, so the open thread loads its own history), marks them read,
 * and subscribes to new incoming messages.
 */
export default function ChatView({
  deviceId,
  name,
  slot,
  onBack,
  onRead,
}: {
  deviceId: string
  name: string
  slot: number
  onBack: () => void
  onRead: () => void
}) {
  const [messages, setMessages] = useState<NotificationRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setMessages(null)
    setError('')

    ;(async () => {
      const { data, error: qErr } = await supabase
        .from('notifications')
        .select('*, devices(slot_number, display_name, whatsapp_number)')
        .eq('device_id', deviceId)
        .order('received_at', { ascending: false })
        .limit(CHAT_LIMIT)
      if (cancelled) return
      if (qErr) {
        setError(qErr.message)
        setMessages([])
        return
      }
      const rows = ((data ?? []) as NotificationRow[])
        .filter((n) => chatName(n).toLowerCase() === name.toLowerCase())
        .reverse() // oldest -> newest for chat display
      setMessages(rows)

      const unreadIds = rows.filter((r) => !r.is_read).map((r) => r.id)
      if (unreadIds.length > 0) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .in('id', unreadIds)
        if (!cancelled) {
          setMessages((prev) =>
            prev?.map((m) => (unreadIds.includes(m.id) ? { ...m, is_read: true } : m)) ?? prev
          )
          onRead()
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [deviceId, name, onRead])

  // Live incoming messages for this chat
  useEffect(() => {
    const channel = supabase
      .channel(`chat-${deviceId}-${name}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `device_id=eq.${deviceId}`,
        },
        (payload) => {
          const row = payload.new as NotificationRow
          if (chatName(row).toLowerCase() !== name.toLowerCase()) return
          setMessages((prev) => {
            if (!prev || prev.some((m) => m.id === row.id)) return prev
            return [...prev, row]
          })
        }
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [deviceId, name])

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-4 pb-6 pt-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-muted hover:text-text"
        >
          ← Chats
        </button>
        <div className="min-w-0">
          <div className="truncate font-semibold text-white">{name}</div>
          <div className="text-xs text-muted">
            Phone {slot} · replies captured via accessibility
          </div>
        </div>
      </div>

      {/* Thread */}
      <div className="mt-4 flex-1 overflow-y-auto rounded-xl border border-line bg-panel/50 p-3">
        {messages === null ? (
          <p className="py-10 text-center text-sm text-muted">Loading chat…</p>
        ) : error ? (
          <p className="py-10 text-center text-sm text-danger">{error}</p>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No messages in this chat yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${
                  m.is_outgoing
                    ? 'self-end rounded-br-sm border border-accent/40 bg-accent/20'
                    : 'self-start rounded-bl-sm border border-line bg-panel-2'
                }`}
              >
                {m.is_outgoing && (
                  <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                    You
                  </div>
                )}
                <p className="text-sm text-text/95">
                  {m.message_preview || m.notification_title || '—'}
                </p>
                <div className="mt-1 flex items-center gap-2 text-[10px] text-muted">
                  <span>{formatDateTime(m.received_at)}</span>
                  {m.notification_title && m.message_preview && (
                    <span className="truncate opacity-70">· {m.notification_title}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
