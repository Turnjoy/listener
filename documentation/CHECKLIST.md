# Setup & connection checklists

## One-time backend setup

- [ ] Supabase project created
- [ ] `0001_schema.sql` executed in SQL Editor
- [ ] `0002_realtime.sql` executed in SQL Editor
- [ ] Auth → Site URL set to the dashboard URL
- [ ] Email auth provider enabled
- [ ] Dashboard account created (sign up on the PWA or via Supabase Auth)

## Per collector phone (repeat ×3)

- [ ] APK installed (same APK on all phones)
- [ ] App signed in with the dashboard account
- [ ] Slot shown: Phone 1 / Phone 2 / Phone 3 (auto-assigned)
- [ ] Notification access enabled for "NotifyBridge collector"
- [ ] Battery optimization disabled for NotifyBridge
- [ ] Display name set (Personal / Business / Family)
- [ ] WhatsApp account number entered
- [ ] Send a WhatsApp test message → appears on dashboard within ~1 min
      (immediate sync) or ≤15 min (periodic fallback)

## Phone 4 — dashboard

- [ ] PWA deployed to Cloudflare Pages (or `npm run dev` for testing)
- [ ] `.env` contains Supabase URL + anon key
- [ ] Signed in with the same account
- [ ] "Install dashboard app" tapped (or browser → Add to Home Screen)
- [ ] All three phones show Online in Device Management
- [ ] Test message from each phone appears under the right Phone N filter
- [ ] `VITE_APK_DOWNLOAD_URL` set if you want the in-app Download APK button

## Troubleshooting

| Symptom | Check |
|---|---|
| Phone shows "Not registered" on dashboard | App not signed in, or SLOTS_FULL — remove an old device first |
| Notifications not arriving | Notification access ON? Collection not paused? WhatsApp notifications actually arriving on that phone? |
| Phone offline on dashboard | `last_seen_at` updates on each sync — check battery optimization and network |
| Duplicates | Should not happen — `deduplication_key` unique constraint; report if seen |
| PWA shows offline banner | Expected when device has no connectivity; realtime resumes automatically |
