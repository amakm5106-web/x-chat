# X Chat

Based on Telegram. Burmese Telegram client: web app + Android WebView APK.

- `web/` — React + Vite + TypeScript web app (live: https://unofficial-telegram-web.vercel.app)
- `webview/` — Android WebView wrapper APK source (native permissions, no browser UI)
- `flutter/` — Flutter app source (fallback)

APK download: see Releases.

Build web: copy `web/.env.example` to `.env` with your own Telegram api_id/api_hash from my.telegram.org, then `npm install && npm run build`. Never commit real credentials.
