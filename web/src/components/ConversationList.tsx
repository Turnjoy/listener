import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { ConversationSummary } from '../lib/types'
import { relativeTime } from '../lib/format'
import { deleteConversationsBulk, setArchived } from '../lib/deletion'

/**
 * Selectable conversation list shared by the app view and the archived view.
 * Supports multi-select delete, mark-read and archive.
 */
export default function ConversationList({
  items,
  onOpen,
  onChanged,
}: {
  items: ConversationSummary[]
  onOpen: (c: ConversationSummary) => void
  onChanged: () => void
}) {
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const bulkDelete = async () => {
    const targets = items.filter((c) => selected.has(c.conversation_key))
    if (targets.length === 0) return
    if (!window.confirm(`Delete ${targets.length} conversation(s) and all their messages? This cannot be undone.`)) return
    setBusy(true)
    await deleteConversationsBulk(targets.map((c) => ({ key: c.conversation_key, app: c.app_package })))
    setSelected(new Set())
    setSelectMode(false)
    setBusy(false)
    onChanged()
  }

  const bulkArchive = async (archived: boolean) => {
    const targets = items.filter((c) => selected.has(c.conversation_key))
    setBusy(true)
    for (const c of targets) {
      await setArchived(c.conversation_key, c.app_package, c.title, archived)
    }
    setSelected(new Set())
    setSelectMode(false)
    setBusy(false)
    onChanged()
  }

  const bulkRead = async () => {
    const targets = items.filter((c) => selected.has(c.conversation_key) && c.unread_count > 0)
    setBusy(true)
    for (const c of targets) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('conversation_key', c.conversation_key)
        .eq('is_read', false)
    }
    setSelected(new Set())
    setSelectMode(false)
    setBusy(false)
    onChanged()
  }

  return (
    <div>
      {/* Bulk action bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          onClick={() => {
            setSelectMode((v) => !v)
            setSelected(new Set())
          }}
          className={`rounded-lg border px-3 py-1.5 text-xs ${
            selectMode ? 'border-accent text-accent' : 'border-line text-muted'
          }`}
        >
          {selectMode ? 'Done' : 'Select'}
        </button>
        {selectMode && (
          <>
            <button
              onClick={() => setSelected(new Set(items.map((c) => c.conversation_key)))}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted"
            >
              All
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted"
            >
              None
            </button>
            <button
              onClick={() => setSelected(new Set(items.filter((c) => c.unread_count > 0).map((c) => c.conversation_key)))}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted"
            >
              Unread
            </button>
            <button onClick={bulkRead} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-xs text-accent">
              Mark read
            </button>
            <button onClick={() => bulkArchive(true)} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted">
              Archive
            </button>
            <button onClick={bulkDelete} disabled={busy} className="rounded-lg border border-danger/50 px-3 py-1.5 text-xs text-danger">
              Delete ({selected.size})
            </button>
          </>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {items.map((c) => {
          const checked = selected.has(c.conversation_key)
          const preview = c.last_is_outgoing
            ? `You: ${c.last_preview ?? ''}`
            : (c.last_preview ?? '')
          return (
            <div
              key={c.conversation_key}
              className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                checked ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-accent/40'
              }`}
            >
              {selectMode && (
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(c.conversation_key)}
                  className="h-4 w-4 accent-[#25D366]"
                />
              )}
              <button
                onClick={() => (selectMode ? toggle(c.conversation_key) : onOpen(c))}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-base font-bold text-accent">
                  {c.title.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">{c.title}</span>
                    {c.unread_count > 0 && (
                      <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-charcoal">
                        {c.unread_count}
                      </span>
                    )}
                    {c.is_group && (
                      <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[9px] font-semibold text-accent">
                        Group
                      </span>
                    )}
                    {c.last_origin === 'import' && (
                      <span className="rounded bg-panel-2 px-1 py-0.5 text-[9px] text-muted">imported</span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">{preview}</div>
                  <div className="mt-0.5 text-[10px] text-muted">
                    {c.message_count} msg · {relativeTime(c.last_at)}
                  </div>
                </div>
              </button>
              {!selectMode && (
                <button
                  onClick={async () => {
                    await setArchived(c.conversation_key, c.app_package, c.title, !c.archived)
                    onChanged()
                  }}
                  className="shrink-0 rounded-lg border border-line px-2 py-1 text-[10px] text-muted hover:text-text"
                  title={c.archived ? 'Unarchive' : 'Archive'}
                >
                  {c.archived ? 'Unarchive' : 'Archive'}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
