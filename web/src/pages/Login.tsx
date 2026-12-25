import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login({ onAuthed }: { onAuthed: () => void }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        onAuthed()
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password })
        if (error) throw error
        if (data.session) {
          onAuthed()
        } else {
          setNotice('Account created. Check your email to confirm, then sign in.')
          setMode('signin')
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6"
      >
        <h1 className="text-2xl font-bold text-accent">NotifyBridge</h1>
        <p className="mt-1 text-sm text-muted">
          Central dashboard for WhatsApp notifications on your phones.
        </p>

        <label className="mt-6 block text-xs text-muted">Email</label>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        />

        <label className="mt-4 block text-xs text-muted">Password</label>
        <input
          type="password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        />

        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        {notice && <p className="mt-3 text-sm text-accent">{notice}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-lg bg-accent py-2.5 text-sm font-semibold text-charcoal disabled:opacity-50"
        >
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin')
            setError('')
            setNotice('')
          }}
          className="mt-3 w-full text-center text-sm text-accent hover:underline"
        >
          {mode === 'signin' ? 'Need an account? Sign up' : 'Have an account? Sign in'}
        </button>

        <a
          href={import.meta.env.VITE_APK_DOWNLOAD_URL || '/downloads/notifybridge.apk'}
          className="mt-4 block rounded-lg border border-line bg-panel-2 px-4 py-2.5 text-center text-sm text-text hover:border-accent"
        >
          📱 Download Android app
        </a>
        <p className="mt-2 text-center text-[11px] text-muted">
          Install on each phone you want to collect notifications from.
        </p>
      </form>
    </div>
  )
}
