import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Browser-side PIN lock shown after login, before any inbox content renders.
 * The screen stays blank until the correct PIN is entered; the unlocked flag
 * lives in sessionStorage so it survives reloads within the tab but not new
 * tabs. This is a privacy screen for the browser UI — it is not a security
 * boundary (the PIN ships in client code).
 */
const REQUIRED_PIN = '1061998'

export default function PinGate({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setOpen(sessionStorage.getItem('nb_unlocked') === '1')
  }, [])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pin === REQUIRED_PIN) {
      sessionStorage.setItem('nb_unlocked', '1')
      setOpen(true)
    } else {
      setError('Wrong PIN')
      setPin('')
    }
  }

  if (open === null) {
    return (
      <div className="flex min-h-full items-center justify-center text-sm text-muted">
        Loading…
      </div>
    )
  }
  if (open) return <>{children}</>

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6"
      >
        <h1 className="text-2xl font-bold text-accent">NotifyBridge</h1>
        <p className="mt-1 text-sm text-muted">Enter your PIN</p>

        <label className="mt-6 block text-xs text-muted">PIN</label>
        <input
          type="password"
          inputMode="numeric"
          pattern="\d*"
          required
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2.5 text-center text-lg tracking-[0.5em] text-text outline-none focus:border-accent"
        />

        {error && <p className="mt-3 text-sm text-danger">{error}</p>}

        <button
          type="submit"
          className="mt-5 w-full rounded-lg bg-accent py-2.5 text-sm font-semibold text-charcoal"
        >
          Unlock
        </button>

        <button
          type="button"
          onClick={() => supabase.auth.signOut()}
          className="mt-3 w-full text-center text-sm text-muted hover:text-text"
        >
          Sign out
        </button>
      </form>
    </div>
  )
}
