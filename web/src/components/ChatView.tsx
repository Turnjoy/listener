import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { appInfo } from '../lib/apps'
import { parseWhatsAppExport, importDedupKey, type ImportedMessage } from '../lib/importer'
import { deleteConversation, setArchived } from '../lib/deletion'
import type { ConversationSummary, NotificationRow } from '../lib/types'
import { formatDateTime } from '../lib/format'

const CHAT_LIMIT = 500

const ORIGIN_LABELS: Record<string, string> = {
  import: 'Imported',
  manual: 'Manual reply',
  accessibility: 'You (auto-detected)',
}

/**
 * Conversation thread for one conversation_key. Loads its own history
 * (independent of dashboard pagination), marks it read, live-appends new
 * messages, and supports manual replies, WhatsApp .txt import, archive and
 * deletion.
 */
export default function ChatView({
  conv,
  deviceId,
  onBack,
  onChanged,
}: {
  conv: ConversationSummary
  /** When set (a specific phone is selected), only that phone's messages show. */
  deviceId?: string | null
  onBack: () => void
  onChanged: () => void
}) {
  const [messages, setMessages] = useState<NotificationRow[] | null>(null)
  const [error, setError] = useState('')
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const convKey = conv.conversation_key
  const appPkg = conv.app_package

  useEffect(() => {
    let cancelled = false
    setMessages(null)
    setError('')

    ;(async () => {
      let query = supabase
        .from('notifications')
        .select('*, devices(slot_number, display_name, whatsapp_number)')
        .eq('conversation_key', convKey)
      // Manual replies/imports have device_id = null; keep them visible
      // under every phone filter.
      if (deviceId) query = query.or(`device_id.is.null,device_id.eq.${deviceId}`)
      const { data, error: qErr } = await query
        .order('received_at', { ascending: false })
        .limit(CHAT_LIMIT)
      if (cancelled) return
      if (qErr) {
        setError(qErr.message)
        setMessages([])
        return
      }
      const rows = ((data ?? []) as NotificationRow[]).reverse()
      setMessages(rows)

      const unreadIds = rows.filter((r) => !r.is_read).map((r) => r.id)
      if (unreadIds.length > 0) {
        await supabase.from('notifications').update({ is_read: true }).in('id', unreadIds)
        if (!cancelled) {
          setMessages((prev) =>
            prev?.map((m) => (unreadIds.includes(m.id) ? { ...m, is_read: true } : m)) ?? prev
          )
          onChanged()
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [convKey, deviceId, onChanged])

  // Live incoming messages for this conversation
  useEffect(() => {
    const channel = supabase
      .channel(`chat-${convKey}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          const row = payload.new as NotificationRow
          if (row.conversation_key !== convKey) return
          if (deviceId && row.device_id && row.device_id !== deviceId) return
          setMessages((prev) => {
            if (!prev || prev.some((m) => m.id === row.id)) return prev
            return [...prev, row]
          })
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications' },
        (payload) => {
          const id = (payload.old as { id: string }).id
          setMessages((prev) => prev?.filter((m) => m.id !== id) ?? prev)
        }
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [convKey, deviceId])

  const ingestRows = async (rows: object[]) => {
    const { data, error: rpcErr } = await supabase.rpc('ingest_notifications', {
      payload: rows,
    })
    if (rpcErr) throw new Error(rpcErr.message)
    return typeof data === 'number' ? data : 0
  }

  const sendReply = async () => {
    const text = reply.trim()
    if (!text || sending) return
    setSending(true)
    try {
      await ingestRows([
        {
          device_id: null,
          app_package: appPkg,
          app_name: conv.app_name,
          sender_name: conv.title,
          notification_title: conv.title,
          message_preview: text,
          conversation_name: conv.title,
          received_at: new Date().toISOString(),
          deduplication_key: 'manual-' + crypto.randomUUID(),
          is_outgoing: true,
          category: 'message',
          conversation_key: convKey,
          is_group: false,
          origin: 'manual',
        },
      ])
      setReply('')
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Send failed')
    } finally {
      setSending(false)
    }
  }

  const runImport = async (file: File) => {
    setImporting(true)
    setImportMsg('')
    try {
      const text = await file.text()
      const { messages: parsed, skippedLines } = parseWhatsAppExport(text)
      if (parsed.length === 0) {
        setImportMsg(`No messages parsed${skippedLines ? ` (${skippedLines} lines skipped)` : ''}.`)
        return
      }
      const rows = await Promise.all(
        parsed.map(async (m: ImportedMessage) => ({
          device_id: null,
          app_package: appPkg,
          app_name: conv.app_name,
          sender_name: m.sender,
          notification_title: conv.title,
          message_preview: m.text,
          conversation_name: conv.title,
          received_at: m.ts,
          deduplication_key: await importDedupKey([appPkg, convKey, m.sender, m.ts, m.text]),
          is_outgoing: false,
          category: 'message',
          conversation_key: convKey,
          is_group: false,
          origin: 'import',
        }))
      )
      // PostgREST body limit — chunk into batches of 200.
      let inserted = 0
      for (let i = 0; i < rows.length; i += 200) {
        inserted += await ingestRows(rows.slice(i, i + 200))
      }
      setImportMsg(
        `Imported ${inserted} of ${parsed.length} messages` +
          (skippedLines ? ` (${skippedLines} lines skipped)` : '') +
          '.'
      )
      // Reload thread
      let reload = supabase
        .from('notifications')
        .select('*, devices(slot_number, display_name, whatsapp_number)')
        .eq('conversation_key', convKey)
      if (deviceId) reload = reload.or(`device_id.is.null,device_id.eq.${deviceId}`)
      const { data } = await reload
        .order('received_at', { ascending: false })
        .limit(CHAT_LIMIT)
      setMessages(((data ?? []) as NotificationRow[]).reverse())
      onChanged()
    } catch (e) {
      setImportMsg(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const deleteMessage = async (id: string) => {
    setMessages((prev) => prev?.filter((m) => m.id !== id) ?? prev)
    await supabase.from('notifications').delete().eq('id', id)
    onChanged()
  }

  const toggleArchive = async () => {
    await setArchived(convKey, appPkg, conv.title, !conv.archived)
    onChanged()
    onBack()
  }

  const removeConversation = async () => {
    if (!window.confirm(`Delete this entire conversation ("${conv.title}") and all its messages? This cannot be undone.`)) return
    await deleteConversation(convKey, appPkg)
    onChanged()
    onBack()
  }

  const app = appInfo(appPkg)

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-4 pb-6 pt-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-muted hover:text-text"
        >
          ← Back
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-white">{conv.title}</div>
          <div className="text-xs text-muted">
            {app.name} · {conv.is_group ? 'Group · ' : ''}{conv.message_count} messages
            {conv.last_origin && ORIGIN_LABELS[conv.last_origin]
              ? ` · last: ${ORIGIN_LABELS[conv.last_origin]}`
              : ''}
          </div>
        </div>
        <button
          onClick={toggleArchive}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-muted hover:text-text"
        >
          {conv.archived ? 'Unarchive' : 'Archive'}
        </button>
        <button
          onClick={removeConversation}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-danger hover:text-danger"
        >
          Delete
        </button>
      </div>

      {/* Thread */}
      <div className="mt-4 flex-1 overflow-y-auto rounded-xl border border-line bg-panel/50 p-3">
        {messages === null ? (
          <p className="py-10 text-center text-sm text-muted">Loading chat…</p>
        ) : error ? (
          <p className="py-10 text-center text-sm text-danger">{error}</p>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            No messages in this conversation yet. Import history below or wait for new messages.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`group max-w-[85%] rounded-2xl px-3.5 py-2 ${
                  m.is_outgoing
                    ? 'self-end rounded-br-sm border border-accent/40 bg-accent/20'
                    : 'self-start rounded-bl-sm border border-line bg-panel-2'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  {conv.is_group && !m.is_outgoing && (
                    <span className="mb-0.5 text-[10px] font-semibold text-muted">
                      {m.sender_name}
                    </span>
                  )}
                  {m.is_outgoing && (
                    <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                      You{m.origin === 'manual' ? ' · manual' : m.origin === 'import' ? ' · imported' : ''}
                    </span>
                  )}
                  {!m.is_outgoing && m.origin === 'import' && (
                    <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                      Imported
                    </span>
                  )}
                  <button
                    onClick={() => deleteMessage(m.id)}
                    className="ml-auto text-[10px] text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                    title="Delete message"
                  >
                    ✕
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-sm text-text/95">
                  {m.message_preview || m.notification_title || '—'}
                </p>
                <div className="mt-1 flex items-center gap-2 text-[10px] text-muted">
                  <span>{formatDateTime(m.received_at)}</span>
                  {m.devices?.display_name && <span>· {m.devices.display_name}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Composer: manual outgoing reply */}
      <div className="mt-3 flex gap-2">
        <input
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendReply()}
          placeholder="Record a reply you already sent…"
          className="flex-1 rounded-lg border border-line bg-panel px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        />
        <button
          onClick={sendReply}
          disabled={sending || !reply.trim()}
          className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-charcoal disabled:opacity-50"
        >
          {sending ? '…' : 'Add'}
        </button>
      </div>
      <p className="mt-1 text-[10px] text-muted">
        Manually recorded — not sent or verified by NotifyBridge.
      </p>

      {/* Import */}
      <div className="mt-3 flex items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && runImport(e.target.files[0])}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={importing}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-muted hover:text-text disabled:opacity-50"
        >
          {importing ? 'Importing…' : 'Import WhatsApp .txt export'}
        </button>
        {importMsg && <span className="text-xs text-muted">{importMsg}</span>}
      </div>
    </div>
  )
}
