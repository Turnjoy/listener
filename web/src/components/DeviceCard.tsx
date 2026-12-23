import type { Device } from '../lib/types'
import { isOnline, relativeTime } from '../lib/format'

export default function DeviceCard({ device }: { device: Device }) {
  const online = isOnline(device.last_seen_at)
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold text-white">
            Phone {device.slot_number}
            {device.display_name ? ` · ${device.display_name}` : ''}
          </div>
          <div className="text-xs text-muted">
            {device.whatsapp_number || 'WhatsApp number not set'}
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 text-xs font-medium ${
            online ? 'text-accent' : 'text-muted'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${online ? 'bg-accent' : 'bg-[#555]'}`}
          />
          {online ? 'Online' : 'Offline'}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted">
        <div>
          Last sync<br />
          <span className="text-text/80">{relativeTime(device.last_sync_at)}</span>
        </div>
        <div>
          Last seen<br />
          <span className="text-text/80">{relativeTime(device.last_seen_at)}</span>
        </div>
      </div>
    </div>
  )
}
