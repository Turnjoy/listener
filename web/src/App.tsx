import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type { Section } from './lib/types'
import Nav from './components/Nav'
import Dashboard from './components/Dashboard'
import PinGate from './components/PinGate'
import Login from './pages/Login'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState<Section>('conversations')
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setSection('conversations')
  }, [])

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center text-sm text-muted">
        Loading…
      </div>
    )
  }

  if (!session)
    return (
      <Login
        onAuthed={() =>
          supabase.auth.getSession().then(({ data }) => setSession(data.session))
        }
      />
    )

  return (
    <PinGate>
    <div className="flex h-full">
      <Nav section={section} onChange={setSection} unread={0} />
      <main className="flex-1 overflow-y-auto">
        {!online && (
          <div className="sticky top-0 z-10 bg-[#2a2100] px-4 py-2 text-center text-xs text-[#ffd166]">
            Offline — realtime updates paused
          </div>
        )}
        <Dashboard page={section} sessionUserId={session.user?.id ?? null} />
        {section === 'settings' && (
          <div className="mx-auto max-w-6xl px-4 pb-16">
            <button
              onClick={signOut}
              className="rounded-lg border border-line bg-panel px-4 py-2 text-sm text-muted hover:text-text"
            >
              Sign out
            </button>
          </div>
        )}
      </main>
    </div>
    </PinGate>
  )
}
