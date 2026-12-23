# Supabase setup

## 1. Create the project

1. Go to https://supabase.com and create a free project.
2. Note **Project URL** and **anon public key** (Project Settings → API).

## 2. Run migrations

In **SQL Editor**, run these files in order:

1. `supabase/migrations/0001_schema.sql` — tables, indexes, RLS, `register_device()` RPC.
2. `supabase/migrations/0002_realtime.sql` — adds `notifications` to the realtime publication.

## 3. Auth settings

- **Authentication → Providers → Email**: enabled by default. Keep
  "Confirm email" ON (recommended) — the apps handle both flows.
- **Authentication → URL Configuration**: set **Site URL** to your deployed
  dashboard (e.g. `https://notifybridge.pages.dev`).

## 4. What gets created

- `profiles` — one row per user (auto-created on signup).
- `devices` — one row per collector installation; `slot_number` 1–3 is unique
  per user. `register_device()` assigns the lowest free slot atomically and
  raises `SLOTS_FULL` when all three are taken.
- `notifications` — captured events; unique `(user_id, deduplication_key)`
  prevents duplicates even if a device uploads twice.
- RLS: every table is restricted to `auth.uid()` — users only see their own
  devices and notifications. No service-role key is used client-side.

## 5. Keys you need elsewhere

| Where | Value |
|---|---|
| `android/local.properties` | `SUPABASE_URL`, `SUPABASE_ANON_KEY` |
| `web/.env` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `VITE_APK_DOWNLOAD_URL` |

The **anon key is safe to embed** in the apps — it only grants access subject
to RLS and requires a signed-in user JWT for all data operations. Never use
the `service_role` key in either app.
