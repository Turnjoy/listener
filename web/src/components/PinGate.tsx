import { useEffect, useRef, useState } from 'react'

/**
 * Invisible browser lock: renders a completely blank screen after login.
 * Keystrokes are captured with a window-level listener — when the typed
 * digits match the PIN, the dashboard unlocks for this tab session.
 * Nothing on screen hints that a PIN is expected.
 */
const REQUIRED_PIN = '1061998'

export default function PinGate({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null)
  const buffer = useRef('')

  useEffect(() => {
    setOpen(sessionStorage.getItem('nb_unlocked') === '1')
  }, [])

  useEffect(() => {
    if (open !== false) return
    const onKey = (e: KeyboardEvent) => {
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
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (open === null || open === false) {
    // Fully blank screen — no elements at all.
    return <div className="min-h-full bg-[#0b0f14]" />
  }
  return <>{children}</>
}
