import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * Invisible browser lock: renders a completely blank screen after login.
 * Keystrokes are captured silently — when the typed digits match the PIN,
 * the dashboard unlocks for this tab session. Nothing on screen hints that
 * a PIN is expected.
 */
const REQUIRED_PIN = '1061998'

export default function PinGate({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const buffer = useRef('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setOpen(sessionStorage.getItem('nb_unlocked') === '1')
  }, [])

  // Keep focus on the hidden input so keystrokes always land.
  useEffect(() => {
    if (open === false) {
      inputRef.current?.focus()
      const t = setInterval(() => inputRef.current?.focus(), 1000)
      return () => clearInterval(t)
    }
  }, [open])

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (/^\d$/.test(e.key)) {
      buffer.current = (buffer.current + e.key).slice(-8)
      if (buffer.current === REQUIRED_PIN) {
        sessionStorage.setItem('nb_unlocked', '1')
        setOpen(true)
      }
    } else if (e.key === 'Backspace') {
      buffer.current = buffer.current.slice(0, -1)
    } else {
      buffer.current = ''
    }
  }

  if (open === null) {
    return <div className="min-h-full bg-[#0b0f14]" />
  }
  if (open) return <>{children}</>

  return (
    <div className="relative min-h-full bg-[#0b0f14]">
      <input
        ref={inputRef}
        type="password"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-hidden="true"
        tabIndex={-1}
        onKeyDown={onKey}
        className="absolute left-1/2 top-1/2 h-px w-px -translate-x-1/2 -translate-y-1/2 opacity-0"
      />
      {/* Invisible escape hatch for the owner: long-press does nothing,
          but signing out stays possible via keyboard-free path below. */}
      <button
        onClick={() => supabase.auth.signOut()}
        aria-label="sign out"
        className="absolute bottom-2 right-2 h-6 w-6 opacity-0"
        tabIndex={-1}
      />
    </div>
  )
}
