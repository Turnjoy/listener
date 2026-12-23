import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Device } from '../lib/types'
import DeviceCard from '../components/DeviceCard'

export default function Devices() {
  const [devices, setDevices] = useState<Device[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('devices')
      .select('*')
      .order('slot_number')
    if (error) setError(error.message)
    else setDevices((data ?? []) as Device[])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    const channel = supabase
      .channel('devices-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'devices' },
        () => load()
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  const startEdit = (d: Device) => {
    setEditing(d.id)
    setName(d.display_name)
    setNumber(d.whatsapp_number)
    setError('')
  }

  const save = async (id: string) => {
    setBusy(true)
    const { error } = await supabase
      .from('devices')
      .update({ display_name: name.trim(), whatsapp_number: number.trim() })
      .eq('id', id)
    setBusy(false)
    if (error) setError(error.message)
    else {
      setEditing(null)
      load()
    }
  }

  const remove = async (d: Device) => {
    if (
      !window.confirm(
        `Remove Phone ${d.slot_number}${d.display_name ? ` (${d.display_name})` : ''}? This frees the slot for a new device.`
      )
    )
      return
    const { error } = await supabase.from('devices').delete().eq('id', d.id)
    if (error) setError(error.message)
    else load()
  }

  const bySlot = [1, 2, 3].map((s) => devices.find((d) => d.slot_number === s))

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-5 md:pb-8">
      <h2 className="text-lg font-semibold text-white">Device Management</h2>
      <p className="mt-1 text-sm text-muted">
        Rename phones, update WhatsApp numbers, or remove old installations to
        free a slot.
      </p>

      {error && <p className="mt-3 text-sm text-danger">{error}</p>}

      <div className="mt-4 flex flex-col gap-3">
        {loading ? (
          <p className="py-10 text-center text-sm text-muted">Loading…</p>
        ) : (
          bySlot.map((d, i) => {
            const slot = i + 1
            return (
              <div key={slot}>
                {d ? (
                  <div>
                    <DeviceCard device={d} />
                    {editing === d.id ? (
                      <div className="mt-2 rounded-xl border border-line bg-panel p-4">
                        <label className="text-xs text-muted">Display name</label>
                        <input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="e.g. Personal, Business, Family"
                          className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text outline-none focus:border-accent"
                        />
                        <label className="mt-3 block text-xs text-muted">
                          WhatsApp account number
                        </label>
                        <input
                          value={number}
                          onChange={(e) => setNumber(e.target.value)}
                          placeholder="+234 801 234 5678"
                          className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text outline-none focus:border-accent"
                        />
                        <div className="mt-3 flex gap-2">
                          <button
                            onClick={() => save(d.id)}
                            disabled={busy}
                            className="flex-1 rounded-lg bg-accent py-2 text-sm font-semibold text-charcoal disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditing(null)}
                            className="rounded-lg border border-line px-4 py-2 text-sm text-muted"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 flex gap-2">
                        <button
                          onClick={() => startEdit(d)}
                          className="flex-1 rounded-lg border border-line bg-panel py-2 text-sm text-accent"
                        >
                          Rename / edit number
                        </button>
                        <button
                          onClick={() => remove(d)}
                          className="rounded-lg border border-line bg-panel px-4 py-2 text-sm text-danger"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-line bg-panel/50 p-4 text-sm text-muted">
                    Phone {slot} — not registered. Install the collector app on a
                    phone and sign in; it will take this slot automatically.
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
