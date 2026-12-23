# NotifyBridge

Central dashboard for WhatsApp notifications from your own Android phones.

- **Android collector app** (`android/`): one APK installs on Phones 1–3. It
  uses `NotificationListenerService` to capture WhatsApp / WhatsApp Business
  notifications, stores them in a local Room queue while offline, and uploads
  them to Supabase over HTTPS.
- **Web dashboard** (`web/`): React + Vite + TypeScript + Tailwind PWA showing
  all messages in realtime, with device management. Installable on Phone 4.
- **Backend** (`supabase/`): PostgreSQL + Auth + Realtime + Row Level Security.

```
notifybridge/
  android/          Kotlin Android app (collector)
  web/              React PWA (dashboard)
  supabase/         SQL migrations + config notes
  documentation/    Setup guides
  README.md
```

## Quick start

1. **Supabase** — create a project, run `supabase/migrations/*.sql` in order,
   copy URL + anon key. See `documentation/SUPABASE_SETUP.md`.
2. **Android** — put the keys in `android/local.properties`, open in Android
   Studio, build APK. See `documentation/ANDROID_SETUP.md`.
3. **Web** — `cp web/.env.example web/.env`, fill keys, `npm install && npm run
   dev` (or deploy to Cloudflare Pages). See `documentation/DEPLOYMENT.md`.

## Privacy & scope

- Only notifications from packages `com.whatsapp` and `com.whatsapp.w4b` are
  captured, and only fields Android exposes through the notification API.
- Nothing is read from WhatsApp's private storage; end-to-end encryption is
  not bypassed. If the user hides message previews in Android settings, only
  the exposed fields are recorded.
- All data is isolated per Supabase user via Row Level Security.
- The collector never posts its own notifications and can be paused or removed
  at any time.
