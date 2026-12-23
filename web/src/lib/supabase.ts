import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !anonKey) {
  // Surface a clear error in dev instead of a cryptic client failure.
  console.error(
    'NotifyBridge: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set. Copy web/.env.example to web/.env.'
  )
}

export const supabase = createClient(url ?? 'https://invalid.supabase.co', anonKey ?? 'invalid')

/** Direct APK download link, configured via VITE_APK_DOWNLOAD_URL. */
export const APK_DOWNLOAD_URL: string | undefined = import.meta.env.VITE_APK_DOWNLOAD_URL
