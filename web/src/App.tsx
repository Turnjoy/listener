import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type { Section } from './lib/types'
import Nav from './components/Nav'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Devices from './pages/Devices'
import Settings from './pages/Settings'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [section, setSection] = useState<Section>('all')
  const [online, setOnline] = useState(navigator.onLine)
  const [unread, setUnread] = useState(0)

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
    setSection('all')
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
    <div className="flex h-full">
      <Nav section={section} onChange={setSection} unread={unread} />
      <main className="flex-1 overflow-y-auto">
        {!online && (
          <div className="sticky top-0 z-10 bg-[#2a2100] px-4 py-2 text-center text-xs text-[#ffd166]">
            Offline — realtime updates paused
          </div>
        )}
        {section === 'devices' ? (
          <Devices />
        ) : section === 'settings' ? (
          <Settings onSignOut={signOut} />
        ) : (
          <Dashboard section={section} online={online} onUnreadChange={setUnread} />
        )}
      </main>
    </div>
  )
}
