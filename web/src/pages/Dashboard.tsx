import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Device, NotificationRow, Section } from '../lib/types'
import { isOnline, relativeTime } from '../lib/format'
import MessageCard from '../components/MessageCard'

const PAGE_SIZE = 30

export default function Dashboard({
  section,
  online,
  onUnreadChange,
}: {
  section: Exclude<Section, 'devices' | 'settings'>
  online: boolean
  onUnreadChange: (n: number) => void
}) {
  const slotFilter = section === 'all' ? null : Number(section.replace('phone', ''))

  const [devices, setDevices] = useState<Device[]>([])
  const [messages, setMessages] = useState<NotificationRow[]>([])
  const [total, setTotal] = useState(0)
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [search, setSearch] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [error, setError] = useState('')
  const offsetRef = useRef(0)

  const deviceIdsForSlot = useMemo(() => {
    if (slotFilter == null) return null
    return devices.filter((d) => d.slot_number === slotFilter).map((d) => d.id)
  }, [devices, slotFilter])

  const fetchDevices = useCallback(async () => {
    const { data, error } = await supabase
      .from('devices')
      .select('*')
      .order('slot_number')
    if (!error && data) setDevices(data as Device[])
  }, [])

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      let q = supabase
        .from('notifications')
        .select('*, devices(slot_number, display_name, whatsapp_number)', {
          count: 'exact',
        })
        .order('received_at', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)

      if (deviceIdsForSlot != null) {
        if (deviceIdsForSlot.length === 0) {
          setMessages([])
          setTotal(0)
          return
        }
        q = q.in('device_id', deviceIdsForSlot)
      }
      if (unreadOnly) q = q.eq('is_read', false)
      const term = search.trim()
      if (term) {
        q = q.or(
          `sender_name.ilike.%${term}%,message_preview.ilike.%${term}%,notification_title.ilike.%${term}%`
        )
      }

      const { data, error, count } = await q
      if (error) {
        setError(error.message)
        return
      }
      const rows = (data ?? []) as NotificationRow[]
      setMessages((prev) => (append ? [...prev, ...rows] : rows))
      setTotal(count ?? rows.length)
      offsetRef.current = offset + rows.length
    },
    [deviceIdsForSlot, unreadOnly, search]
  )

  const fetchCounts = useCallback(async () => {
    const [{ count: totalCount }, { count: unreadCount }] = await Promise.all([
      supabase.from('notifications').select('id', { count: 'exact', head: true }),
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('is_read', false),
    ])
    const u = unreadCount ?? 0
    setUnread(u)
    onUnreadChange(u)
    void totalCount
  }, [onUnreadChange])

  // Initial load + reload on filter changes
  useEffect(() => {
    setLoading(true)
    setError('')
    offsetRef.current = 0
    Promise.all([fetchDevices(), fetchCounts()])
      .then(() => fetchPage(0, false))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotFilter, unreadOnly])

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true)
      offsetRef.current = 0
      fetchPage(0, false).finally(() => setLoading(false))
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel('notifications-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          const row = payload.new as NotificationRow
          // Keep device embed if we already know the device
          const dev = devices.find((d) => d.id === row.device_id)
          if (dev) {
            row.devices = {
              slot_number: dev.slot_number,
              display_name: dev.display_name,
              whatsapp_number: dev.whatsapp_number,
            }
          }
          const matchesSlot =
            slotFilter == null || row.devices?.slot_number === slotFilter
          const matchesUnread = !unreadOnly || !row.is_read
          const term = search.trim().toLowerCase()
          const matchesSearch =
            !term ||
            [row.sender_name, row.message_preview, row.notification_title]
              .filter(Boolean)
              .some((s) => s!.toLowerCase().includes(term))
          if (matchesSlot && matchesUnread && matchesSearch) {
            setMessages((prev) => [row, ...prev])
            setTotal((t) => t + 1)
          }
          if (!row.is_read) {
            setUnread((u) => {
              const next = u + 1
              onUnreadChange(next)
              return next
            })
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications' },
        (payload) => {
          const row = payload.new as NotificationRow
          setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...row } : m)))
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications' },
        (payload) => {
          const id = (payload.old as { id: string }).id
          setMessages((prev) => prev.filter((m) => m.id !== id))
        }
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [slotFilter, unreadOnly, search, devices, onUnreadChange])

  const toggleRead = async (id: string, read: boolean) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, is_read: read } : m))
    )
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: read })
      .eq('id', id)
    if (error) {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, is_read: !read } : m))
      )
    } else {
      fetchCounts()
    }
  }

  const markAllRead = async () => {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('is_read', false)
    if (!error) {
      setMessages((prev) => prev.map((m) => ({ ...m, is_read: true })))
      fetchCounts()
    }
  }

  const loadMore = async () => {
    setLoadingMore(true)
    await fetchPage(offsetRef.current, true)
    setLoadingMore(false)
  }

  const phoneSlots = [1, 2, 3].map((s) => ({
    slot: s,
    device: devices.find((d) => d.slot_number === s),
  }))

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-5 md:pb-8">
      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Messages" value={total} />
        <Stat label="Unread" value={unread} accent={unread > 0} />
        <div className="col-span-3 grid grid-cols-3 gap-3">
          {phoneSlots.map(({ slot, device }) => (
            <div
              key={slot}
              className="rounded-xl border border-line bg-panel px-3 py-2.5 text-center"
            >
              <div className="text-[10px] uppercase tracking-wide text-muted">
                Phone {slot}
              </div>
              <div
                className={`mt-0.5 text-xs font-medium ${
                  device && isOnline(device.last_seen_at)
                    ? 'text-accent'
                    : 'text-muted'
                }`}
              >
                {device
                  ? isOnline(device.last_seen_at)
                    ? 'Online'
                    : `Seen ${relativeTime(device.last_seen_at)}`
                  : 'Not registered'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!online && (
        <div className="mt-4 rounded-lg border border-[#7a5b00] bg-[#2a2100] px-4 py-2.5 text-sm text-[#ffd166]">
          You are offline. Showing cached app only — messages will refresh when
          the connection returns.
        </div>
      )}

      {/* Controls */}
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sender or message…"
          className="flex-1 rounded-lg border border-line bg-panel px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        />
        <div className="flex gap-2">
          <button
            onClick={() => setUnreadOnly((v) => !v)}
            className={`rounded-lg border px-3 py-2.5 text-sm ${
              unreadOnly
                ? 'border-accent bg-accent/15 text-accent'
                : 'border-line bg-panel text-muted'
            }`}
          >
            Unread
          </button>
          <button
            onClick={markAllRead}
            className="rounded-lg border border-line bg-panel px-3 py-2.5 text-sm text-muted hover:text-text"
          >
            Mark all read
          </button>
        </div>
      </div>

      {/* List */}
      <div className="mt-4 flex flex-col gap-3">
        {loading ? (
          <p className="py-10 text-center text-sm text-muted">Loading…</p>
        ) : error ? (
          <p className="py-10 text-center text-sm text-danger">{error}</p>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            {search || unreadOnly
              ? 'No messages match.'
              : 'No messages yet. Install the collector app on your phones and enable notification access.'}
          </p>
        ) : (
          messages.map((n) => (
            <MessageCard key={n.id} n={n} onToggleRead={toggleRead} />
          ))
        )}
      </div>

      {!loading && messages.length < total && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-4 w-full rounded-lg border border-line bg-panel py-2.5 text-sm text-muted hover:text-text disabled:opacity-50"
        >
          {loadingMore ? 'Loading…' : `Load more (${messages.length} of ${total})`}
        </button>
      )}
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-panel px-4 py-3">
      <div className="text-[10px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-0.5 text-xl font-bold ${accent ? 'text-accent' : 'text-white'}`}>
        {value}
      </div>
    </div>
  )
}
