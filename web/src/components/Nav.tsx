import type { Section } from '../lib/types'

const ITEMS: { id: Section; label: string; short: string }[] = [
  { id: 'all', label: 'All Messages', short: 'All' },
  { id: 'phone1', label: 'Phone 1', short: 'P1' },
  { id: 'phone2', label: 'Phone 2', short: 'P2' },
  { id: 'phone3', label: 'Phone 3', short: 'P3' },
  { id: 'devices', label: 'Device Management', short: 'Devices' },
  { id: 'settings', label: 'Settings', short: 'Settings' },
]

export default function Nav({
  section,
  onChange,
  unread,
}: {
  section: Section
  onChange: (s: Section) => void
  unread: number
}) {
  return (
    <>
      {/* Desktop side rail */}
      <nav className="hidden md:flex w-56 shrink-0 flex-col border-r border-line bg-panel p-4 gap-1">
        <div className="px-3 pb-4 text-lg font-bold text-accent">NotifyBridge</div>
        {ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => onChange(item.id)}
            className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
              section === item.id
                ? 'bg-accent/15 text-accent font-medium'
                : 'text-muted hover:bg-panel-2 hover:text-text'
            }`}
          >
            {item.label}
            {item.id === 'all' && unread > 0 && (
              <span className="ml-2 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-charcoal">
                {unread}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 border-t border-line bg-panel/95 backdrop-blur">
        <div className="grid grid-cols-6">
          {ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => onChange(item.id)}
              className={`py-2.5 text-[10px] leading-tight ${
                section === item.id ? 'text-accent' : 'text-muted'
              }`}
            >
              {item.short}
              {item.id === 'all' && unread > 0 && (
                <span className="ml-1 rounded-full bg-accent px-1 text-[9px] font-bold text-charcoal">
                  {unread}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>
    </>
  )
}
