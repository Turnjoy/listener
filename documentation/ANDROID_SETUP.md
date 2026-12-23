# Android collector — build & install

## Requirements

- Android Studio (Ladybug or newer) with Android SDK 34
- JDK 17+ (Android Studio bundles one)
- A Supabase project (see SUPABASE_SETUP.md)

## Configure

1. Copy `android/local.properties.example` → `android/local.properties` and fill in:
   ```
   SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   ```
   (`local.properties` is git-ignored.)

2. Open the `android/` folder in Android Studio and let Gradle sync.
   (First sync downloads dependencies; the Gradle wrapper is generated
   automatically. If prompted, accept the SDK licenses.)

## Build the APK

- **Debug APK**: Build → Build Bundle(s) / APK(s) → Build APK(s)
  → `app/build/outputs/apk/debug/app-debug.apk`
- **Release APK**: Build → Generate Signed Bundle / APK → APK → create/select a
  keystore → `app/build/outputs/apk/release/app-release.apk`

The **same APK installs on all three phones** — each generates its own
installation ID on first launch and is assigned the next free slot
(Phone 1, 2, or 3) automatically. No device IDs are entered manually.

## Install on each collector phone

1. Copy the APK to the phone (USB, Drive, etc.) and tap to install
   (allow "install unknown apps" for your file manager/browser).
2. Open NotifyBridge → sign in with the **same Supabase account** used on the
   dashboard.
3. The app registers automatically and shows e.g. "Phone 1".
4. Tap **Enable notification access** → find "NotifyBridge collector" → ON.
5. Tap **Disable battery optimization** → allow.
6. In Settings, set the display name (Personal / Business / Family) and the
   WhatsApp account number on that phone.

Repeat for the other phones — each takes the next free slot.

## What the app does

- Listens only to `com.whatsapp` and `com.whatsapp.w4b` notifications.
- Queues events in Room when offline; WorkManager uploads in batches with
  retry/backoff. Original timestamps are preserved.
- Pausing collection, signing out, or removing the device is available in-app.
- If all 3 slots are occupied, registration shows a clear error — remove a
  device from the dashboard's Device Management page first.

## Honest limitations (Android)

- **No guaranteed background delivery.** Android may kill the listener on
  aggressive OEMs (Xiaomi, Huawei, Oppo…). Keep battery optimization off and
  the app in recent apps; the app reschedules sync on boot where permitted.
- **Message previews depend on Android settings.** If the user enables
  "hide sensitive notification content", only the exposed fields (sender,
  title) are recorded — this is respected, not bypassed.
- **WhatsApp account number cannot be detected reliably** from
  notifications, which is why it is entered once in the app settings.
- NotificationListenerService cannot read messages that never produce a
  notification (e.g. WhatsApp Web/Linked devices with notifications off).
