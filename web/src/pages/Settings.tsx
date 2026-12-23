import { useEffect, useState } from 'react'
import { APK_DOWNLOAD_URL, supabase } from '../lib/supabase'

/**
 * Captures the browser's beforeinstallprompt so we can offer a real
 * "Install dashboard" button (works on Android Chrome and desktop).
 */
export function useInstallPrompt() {
  const [deferred, setDeferred] = useState<any>(null)
  const [installed, setInstalled] = useState(false)

  useEffect(() => {
    setInstalled(window.matchMedia('(display-mode: standalone)').matches)
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e)
    }
    const onInstalled = () => {
      setInstalled(true)
      setDeferred(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const prompt = async () => {
    if (!deferred) return false
    deferred.prompt()
    await deferred.userChoice
    setDeferred(null)
    return true
  }

  return { canInstall: !!deferred && !installed, installed, prompt }
}

const RETENTION_KEY = 'notifybridge_retention_days'

export default function Settings({
  onSignOut,
}: {
  onSignOut: () => void
}) {
  const { canInstall, installed, prompt } = useInstallPrompt()
  const [retention, setRetention] = useState('0')
  const [confirmText, setConfirmText] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    setRetention(localStorage.getItem(RETENTION_KEY) ?? '0')
  }, [])

  const saveRetention = (v: string) => {
    setRetention(v)
    localStorage.setItem(RETENTION_KEY, v)
  }

  const purgeOld = async () => {
    const days = Number(retention)
    if (!days || days <= 0) {
      setMsg('Set a retention period (in days) first, then delete older messages.')
      return
    }
    const cutoff = new Date(Date.now() - days * 86400_000).toISOString()
    const { error, count } = await supabase
      .from('notifications')
      .delete({ count: 'exact' })
      .lt('received_at', cutoff)
    setMsg(
      error
        ? `Delete failed: ${error.message}`
        : `Deleted ${count ?? 0} notifications older than ${days} days.`
    )
  }

  const wipeAll = async () => {
    if (confirmText !== 'DELETE') {
      setMsg('Type DELETE to confirm wiping all notifications.')
      return
    }
    const { error } = await supabase.from('notifications').delete().neq('id', '00000000-0000-0000-0000-000000000000')
    setMsg(error ? `Delete failed: ${error.message}` : 'All notifications deleted.')
    setConfirmText('')
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-5 md:pb-8">
      <h2 className="text-lg font-semibold text-white">Settings</h2>

      {/* Install dashboard app */}
      <section className="mt-5 rounded-xl border border-line bg-panel p-4">
        <h3 className="font-medium text-white">Install this dashboard</h3>
        <p className="mt-1 text-sm text-muted">
          Install NotifyBridge on this device (Phone 4) for an app-like
          experience with realtime updates.
        </p>
        {installed ? (
          <p className="mt-3 text-sm text-accent">Already installed as an app.</p>
        ) : canInstall ? (
          <button
            onClick={prompt}
            className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-charcoal"
          >
            Install dashboard app
          </button>
        ) : (
          <p className="mt-3 text-sm text-muted">
            Use your browser menu → “Add to Home screen” / “Install app” to
            install the dashboard.
          </p>
        )}
      </section>

      {/* Download collector APK */}
      <section className="mt-4 rounded-xl border border-line bg-panel p-4">
        <h3 className="font-medium text-white">Collector app (Android)</h3>
        <p className="mt-1 text-sm text-muted">
          Download the NotifyBridge listener APK and install it on Phones 1–3.
        </p>
        {APK_DOWNLOAD_URL ? (
          <a
            href={APK_DOWNLOAD_URL}
            download
            className="mt-3 inline-block rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-charcoal"
          >
            Download APK
          </a>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-line p-3 text-xs text-muted">
            APK download is not configured yet. Build the APK (see
            documentation/ANDROID_SETUP.md), host it anywhere static, and set{' '}
            <code className="text-accent">VITE_APK_DOWNLOAD_URL</code> in{' '}
            <code className="text-accent">web/.env</code>.
          </p>
        )}
      </section>

      {/* Privacy / retention */}
      <section className="mt-4 rounded-xl border border-line bg-panel p-4">
        <h3 className="font-medium text-white">Privacy & retention</h3>
        <p className="mt-1 text-sm text-muted">
          Message previews may contain sensitive information. Automatically
          delete notifications older than:
        </p>
        <div className="mt-3 flex items-center gap-2">
          <select
            value={retention}
            onChange={(e) => saveRetention(e.target.value)}
            className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text"
          >
            <option value="0">Keep forever</option>
            <option value="1">1 day</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
          </select>
          <button
            onClick={purgeOld}
            className="rounded-lg border border-line px-3 py-2 text-sm text-muted hover:text-text"
          >
            Delete older than this
          </button>
        </div>

        <div className="mt-4 border-t border-line pt-4">
          <p className="text-sm text-muted">
            Delete <span className="text-danger">all</span> stored notifications:
          </p>
          <div className="mt-2 flex gap-2">
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="flex-1 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text outline-none focus:border-danger"
            />
            <button
              onClick={wipeAll}
              className="rounded-lg border border-danger/50 px-4 py-2 text-sm text-danger"
            >
              Wipe all
            </button>
          </div>
        </div>
        {msg && <p className="mt-3 text-sm text-accent">{msg}</p>}
      </section>

      <button
        onClick={onSignOut}
        className="mt-6 w-full rounded-lg border border-line py-2.5 text-sm text-muted hover:text-danger"
      >
        Sign out
      </button>
    </div>
  )
}
