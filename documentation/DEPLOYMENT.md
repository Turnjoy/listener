# Deploy the PWA to Cloudflare Pages

## Option A — connect Git (recommended)

1. Push this repo to GitHub/GitLab.
2. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
3. Build settings:
   - **Framework preset**: Vite
   - **Root directory**: `web`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. **Environment variables** (Settings → Environment variables):
   - `VITE_SUPABASE_URL` = your project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon key
   - `VITE_APK_DOWNLOAD_URL` = (optional) URL where the APK is hosted
5. Deploy. Note the `*.pages.dev` URL and set it as the Supabase Site URL.

## Option B — Wrangler CLI

```bash
cd web
npm run build
npx wrangler pages deploy dist --project-name=notifybridge
```

## Hosting the APK for the download button

The dashboard's "Download APK" button reads `VITE_APK_DOWNLOAD_URL`. Host the
APK anywhere static, e.g.:

- **Cloudflare R2** bucket with public access, or
- upload `app-release.apk` into `web/public/` before building so it ships
  inside the Pages site (simplest for personal use — note repo size), or
- any static host; then set the env var and redeploy.

## iPhone note

Safari → Share → **Add to Home Screen** installs the PWA. The APK button is
Android-only; iPhones cannot install the collector APK.
