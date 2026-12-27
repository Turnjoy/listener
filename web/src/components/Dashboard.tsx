import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { appInfo, APPS, CATEGORIES } from '../lib/apps'
import { deleteAllInbox, deleteAppInbox } from '../lib/deletion'
import ChatView from './ChatView'
import ConversationList from './ConversationList'
import type { AppSummary, ConversationSummary, Device, NotificationRow } from '../lib/types'
import { relativeTime } from '../lib/format'

export type Page =
  | 'conversations'
  | 'activity'
  | 'archived'
  | 'devices'
  | 'apps'
  | 'settings'

interface Props {
  page: Page
  sessionUserId: string | null
}

/**
 * Dashboard with application-first navigation:
 *   Conversations  — every monitored app's conversations grouped by app
 *   Social activity — likes/matches/follows/etc, separated from messages
 *   Archived       — archived conversations
 * Selecting an app shows its conversations; selecting a conversation opens
 * the chat thread.
 */
export default function Dashboard({ page, sessionUserId }: Props) {
  const [apps, setApps] = useState<AppSummary[] | null>(null)
  const [convs, setConvs] = useState<ConversationSummary[] | null>(null)
  const [activity, setActivity] = useState<NotificationRow[] | null>(null)
  const [devices, setDevices] = useState<Device[]>([])
  const [deviceFilter, setDeviceFilter] = useState<string>(
    () => localStorage.getItem('nb_device') ?? ''
  )
  const [selectedApp, setSelectedApp] = useState<string | null>(null)
  const [openConv, setOpenConv] = useState<ConversationSummary | null>(null)
  const [query, setQuery] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [error, setError] = useState('')
  const [dangerBusy, setDangerBusy] = useState(false)

  const loadSummaries = useCallback(async () => {
    const deviceArg = deviceFilter ? { p_device_id: deviceFilter } : {}
    const [{ data: a, error: aErr }, { data: c, error: cErr }, { data: act, error: actErr }] =
      await Promise.all([
        supabase.rpc('app_summaries', deviceArg),
        supabase.rpc('conversation_summaries', deviceArg),
        supabase
          .from('notifications')
          .select('*, devices(slot_number, display_name, whatsapp_number)')
          .eq('category', 'activity')
          .order('received_at', { ascending: false })
          .limit(300),
      ])
    if (aErr) setError(aErr.message)
    else setApps((a ?? []) as AppSummary[])
    if (cErr) setError(cErr.message)
    else setConvs((c ?? []) as ConversationSummary[])
    if (actErr) setError(actErr.message)
    else setActivity((act ?? []) as NotificationRow[])
  }, [deviceFilter])

  const loadDevices = useCallback(async () => {
    const { data } = await supabase
      .from('devices')
      .select('id, slot_number, display_name, whatsapp_number, android_version, last_seen_at, is_active, app_version, enabled_apps, slot_released_at')
      .order('slot_number')
    setDevices((data ?? []) as Device[])
  }, [])

  useEffect(() => {
    loadDevices()
    const channel = supabase
      .channel('dashboard')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications' },
        () => {
          loadSummaries()
          if (page === 'activity') loadActivity()
        }
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reload summaries whenever the phone filter changes.
  useEffect(() => {
    loadSummaries()
  }, [loadSummaries])

  const loadActivity = useCallback(async () => {
    const { data } = await supabase
      .from('notifications')
      .select('*, devices(slot_number, display_name, whatsapp_number)')
      .eq('category', 'activity')
      .order('received_at', { ascending: false })
      .limit(300)
    setActivity((data ?? []) as NotificationRow[])
  }, [])

  // Reset view state when navigating between pages.
  useEffect(() => {
    setSelectedApp(null)
    setOpenConv(null)
    setQuery('')
    setCatFilter('')
  }, [page])

  const filteredConvs = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (convs ?? []).filter((c) => {
      if (selectedApp && c.app_package !== selectedApp) return false
      if (!q) return true
      return (
        c.title.toLowerCase().includes(q) ||
        (c.last_preview ?? '').toLowerCase().includes(q) ||
        c.app_name.toLowerCase().includes(q)
      )
    })
  }, [convs, selectedApp, query])

  const activeConvs = useMemo(() => filteredConvs.filter((c) => !c.archived), [filteredConvs])
  const archivedConvs = useMemo(() => filteredConvs.filter((c) => c.archived), [filteredConvs])

  const filteredActivity = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (activity ?? []).filter((n) => {
      if (catFilter && n.activity_category !== catFilter) return false
      if (deviceFilter && n.device_id && n.device_id !== deviceFilter) return false
      if (!q) return true
      return (
        (n.sender_name ?? '').toLowerCase().includes(q) ||
        (n.message_preview ?? '').toLowerCase().includes(q) ||
        (n.app_name ?? '').toLowerCase().includes(q)
      )
    })
  }, [activity, query, catFilter, deviceFilter])

  // ---- derived stats ----
  const totalUnread = (convs ?? []).reduce((s, c) => s + c.unread_count, 0)
  const lastActivity = useMemo(() => {
    let latest = ''
    for (const c of convs ?? []) if (c.last_at > latest) latest = c.last_at
    return latest
  }, [convs])

  const refresh = () => {
    loadSummaries()
    loadDevices()
  }

  const pickDevice = (id: string) => {
    setDeviceFilter(id)
    if (id) localStorage.setItem('nb_device', id)
    else localStorage.removeItem('nb_device')
  }

  /** Phone selector shown before apps/conversations so each phone's inbox stays separate. */
  const devicePicker = (
    <div className="mb-4 flex items-center gap-2 text-xs text-muted">
      <span className="font-semibold uppercase tracking-wide">Phone</span>
      <select
        value={deviceFilter}
        onChange={(e) => pickDevice(e.target.value)}
        className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-text"
      >
        <option value="">All phones</option>
        {devices
          .filter((d) => !(d.slot_released_at && !d.is_active))
          .map((d) => (
            <option key={d.id} value={d.id}>
              Slot {d.slot_number} — {d.display_name || 'Unnamed phone'}
            </option>
          ))}
      </select>
      {deviceFilter && (
        <button onClick={() => pickDevice('')} className="text-accent hover:underline">
          show all
        </button>
      )}
    </div>
  )

  // ---- page renderers ----

  const renderAppsHome = () => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(apps ?? []).map((a) => {
        const info = appInfo(a.app_package)
        const unread = a.unread_count ?? 0
        return (
          <button
            key={a.app_package}
            onClick={() => setSelectedApp(a.app_package)}
            className="rounded-xl border border-line bg-panel p-4 text-left transition-colors hover:border-accent/50"
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl">{info.emoji}</span>
              <div className="min-w-0">
                <div className="truncate font-semibold text-white">{a.app_name || info.name}</div>
                <div className="text-xs text-muted">{info.categoryLabel}</div>
              </div>
              {unread > 0 && (
                <span
                  className="ml-auto rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-charcoal"
                  title={`${unread} unread message${unread === 1 ? '' : 's'}`}
                >
                  {unread}
                </span>
              )}
            </div>
            <div className="mt-3 flex items-center gap-4 text-xs text-muted">
              <span>{a.conversation_count} conversations</span>
              {a.latest_at && <span>active {relativeTime(a.latest_at)}</span>}
            </div>
            {!a.has_data && <div className="mt-2 text-[10px] text-muted/60">No data yet</div>}
          </button>
        )
      })}
      {apps !== null && apps.length === 0 && (
        <p className="col-span-full py-10 text-center text-sm text-muted">
          No applications have reported yet. Install the collector on a phone and enable apps in its settings.
        </p>
      )}
    </div>
  )

  const renderAppConversations = (list: ConversationSummary[]) => {
    const app = list[0] ? appInfo(list[0].app_package) : null
    return (
      <div>
        <button
          onClick={() => setSelectedApp(null)}
          className="mb-3 text-sm text-accent hover:underline"
        >
          ← All applications
        </button>
        {devicePicker}
        {app && (
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-white">
            <span>{app.emoji}</span> {app.name}
          </h2>
        )}
        {list.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No conversations here yet.</p>
        ) : (
          <ConversationList items={list} onOpen={setOpenConv} onChanged={refresh} />
        )}
      </div>
    )
  }

  const renderConversationsPage = () => {
    if (openConv) {
      return (
        <ChatView
          conv={openConv}
          deviceId={deviceFilter || null}
          onBack={() => {
            setOpenConv(null)
            refresh()
          }}
          onChanged={refresh}
        />
      )
    }
    if (selectedApp) return renderAppConversations(activeConvs.filter((c) => c.app_package === selectedApp))
    return (
      <div>
        {devicePicker}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations…"
          className="mb-4 w-full rounded-lg border border-line bg-panel px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        />
        <div className="mb-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Applications</h2>
          <div className="mt-2">{renderAppsHome()}</div>
        </div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">
          All conversations
        </h2>
        {convs === null ? (
          <p className="py-10 text-center text-sm text-muted">Loading…</p>
        ) : activeConvs.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            No conversations yet. They'll appear here as phones collect notifications.
          </p>
        ) : (
          <ConversationList items={activeConvs} onOpen={setOpenConv} onChanged={refresh} />
        )}
      </div>
    )
  }

  const renderActivityPage = () => (
    <div>
      {devicePicker}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search activity…"
          className="w-full max-w-sm rounded-lg border border-line bg-panel px-3 py-2 text-sm text-text outline-none focus:border-accent"
        />
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-text"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        {filteredActivity.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">
            No social activity captured yet. Likes, matches, follows and similar alerts will appear here.
          </p>
        )}
        {filteredActivity.map((n) => (
          <div key={n.id} className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3">
            <span className="text-lg">{appInfo(n.app_package).emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-white">{n.sender_name ?? n.app_name ?? 'Activity'}</span>
                <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                  {n.activity_category ?? 'activity'}
                </span>
                <span className="text-muted">{relativeTime(n.received_at)}</span>
                {n.devices?.display_name && <span className="text-muted">· {n.devices.display_name}</span>}
              </div>
              <div className="mt-1 text-sm text-text/90">{n.message_preview ?? n.notification_title ?? '—'}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )

  const renderArchivedPage = () => {
    if (openConv) {
      return (
        <ChatView
          conv={openConv}
          deviceId={deviceFilter || null}
          onBack={() => {
            setOpenConv(null)
            refresh()
          }}
          onChanged={refresh}
        />
      )
    }
    return (
      <div>
        {devicePicker}
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Archived conversations</h2>
        {archivedConvs.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">Nothing archived.</p>
        ) : (
          <ConversationList items={archivedConvs} onOpen={setOpenConv} onChanged={refresh} />
        )}
      </div>
    )
  }

  const renderDevicesPage = () => (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Collector phones</h2>
        <div className="flex gap-2">
          <a
            href="notifybridge://settings"
            className="rounded-lg border border-line bg-panel px-4 py-2 text-sm text-text hover:border-accent"
          >
            Open app on phone
          </a>
          <a
            href={import.meta.env.VITE_APK_DOWNLOAD_URL || '/downloads/notifybridge.apk'}
            download="notifybridge.apk"
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-charcoal"
          >
            📱 Download Android app
          </a>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {devices.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">No phones registered yet.</p>
        )}
        {devices.map((d) => {
          const released = !!d.slot_released_at && !d.is_active
          return (
            <div key={d.slot_number} className="rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <div className="font-semibold text-white">
                    Slot {d.slot_number} — {d.display_name || 'Unnamed phone'}
                  </div>
                  <div className="text-xs text-muted">
                    {d.whatsapp_number ?? ''} {d.android_version ? `· Android ${d.android_version}` : ''}
                    {d.app_version ? ` · app v${d.app_version}` : ''}
                  </div>
                </div>
                {released && (
                  <span className="rounded-full bg-panel-2 px-2 py-0.5 text-[10px] text-muted">slot released</span>
                )}
                <span className="ml-auto text-xs text-muted">
                  last seen {d.last_seen_at ? relativeTime(d.last_seen_at) : '—'}
                </span>
              </div>
              {d.enabled_apps && d.enabled_apps.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {d.enabled_apps.map((pkg) => (
                    <span key={pkg} className="rounded bg-panel-2 px-2 py-0.5 text-[10px] text-muted">
                      {appInfo(pkg).name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="mt-4 text-xs text-muted">
        Phones are registered and managed from the Android app. Removing a phone is done via its slot —
        historical messages are kept.
      </p>
    </div>
  )

  const renderAppsManagePage = () => {
    const byPkg = new Map((apps ?? []).map((a) => [a.app_package, a]))
    return (
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Application registry</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {APPS.map((info) => {
            const a = byPkg.get(info.packageName)
            return (
              <div key={info.packageName} className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3">
                <span className="text-xl">{info.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">{info.name}</span>
                    <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[9px] text-muted">
                      {info.categoryLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {a ? `${a.conversation_count} conv · ${a.message_count} msgs` : 'No data yet'}
                  </div>
                  <div className="mt-0.5 text-[10px] text-muted/70">{info.capability}</div>
                </div>
                <span className={`shrink-0 text-[10px] ${a?.has_data ? 'text-accent' : 'text-muted'}`}>
                  {a?.has_data ? 'active' : 'waiting'}
                </span>
              </div>
            )
          })}
        </div>
        <p className="mt-4 text-xs text-muted">
          Enable/disable monitoring per app in the Android app's Settings → Monitored apps. Disabling stops
          new collection without deleting history. An app only reports data once a collector phone with it
          enabled posts a notification.
        </p>
      </div>
    )
  }

  const renderSettingsPage = () => (
    <div className="max-w-xl">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Settings</h2>
      <div className="rounded-xl border border-line bg-panel p-4">
        <h3 className="text-sm font-semibold text-white">Danger zone</h3>
        <p className="mt-1 text-xs text-muted">
          Deleting inbox data never removes registered phones, settings, or app configuration.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            disabled={dangerBusy}
            onClick={async () => {
              if (!window.confirm('Delete ALL inbox conversations and messages across every app? Phones stay registered.')) return
              setDangerBusy(true)
              const n = await deleteAllInbox()
              setDangerBusy(false)
              alert(`Deleted ${n} messages. Phones and settings are unchanged.`)
              refresh()
            }}
            className="rounded-lg border border-danger/60 px-4 py-2 text-sm text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            DELETE ALL INBOX
          </button>
          {(apps ?? []).length > 0 && (
            <select
              id="app-delete-select"
              className="rounded-lg border border-line bg-panel px-3 py-2 text-sm text-text"
              defaultValue=""
            >
              <option value="" disabled>
                Delete app data…
              </option>
              {(apps ?? []).map((a) => (
                <option key={a.app_package} value={a.app_package}>
                  {a.app_name}
                </option>
              ))}
            </select>
          )}
          <button
            disabled={dangerBusy}
            onClick={async () => {
              const sel = document.getElementById('app-delete-select') as HTMLSelectElement | null
              const pkg = sel?.value
              if (!pkg) return
              const name = appInfo(pkg).name
              if (!window.confirm(`Delete ALL conversations and messages for ${name}? Other apps are untouched.`)) return
              setDangerBusy(true)
              await deleteAppInbox(pkg)
              setDangerBusy(false)
              refresh()
            }}
            className="rounded-lg border border-danger/60 px-4 py-2 text-sm text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            Delete selected app's inbox
          </button>
        </div>
      </div>
      <div className="mt-4 rounded-xl border border-line bg-panel p-4 text-xs text-muted">
        Signed in{sessionUserId ? ` as ${sessionUserId.slice(0, 8)}…` : ''}. Data syncs automatically
        from collector phones; no manual sync needed.
      </div>
    </div>
  )

  // ---- stats header ----
  const stats = (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="text-2xl font-bold text-white">{(apps ?? []).length}</div>
        <div className="text-xs text-muted">Apps reporting</div>
      </div>
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="text-2xl font-bold text-white">{(convs ?? []).length}</div>
        <div className="text-xs text-muted">Conversations</div>
      </div>
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="text-2xl font-bold text-accent">{totalUnread}</div>
        <div className="text-xs text-muted">Unread</div>
      </div>
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="text-2xl font-bold text-white">{devices.length}/3</div>
        <div className="text-xs text-muted">Phones · {lastActivity ? `active ${relativeTime(lastActivity)}` : 'no activity yet'}</div>
      </div>
    </div>
  )

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      {stats}
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      {page === 'conversations' && renderConversationsPage()}
      {page === 'activity' && renderActivityPage()}
      {page === 'archived' && renderArchivedPage()}
      {page === 'devices' && renderDevicesPage()}
      {page === 'apps' && renderAppsManagePage()}
      {page === 'settings' && renderSettingsPage()}
    </div>
  )
}
