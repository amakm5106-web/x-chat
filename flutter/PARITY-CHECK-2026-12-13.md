# X Chat webapp → APK parity check (2026-12-13 ~15:25 Asia/Yangon)

Read-only source check: `~/workspace/unofficial-telegram-web/src/` vs
`~/workspace/xchat-flutter/lib/` (14,281 lines Dart). Builder was still
actively editing (lib mtime 08:15 UTC), so re-verify before APK build.
User order: finish all webapp features first, then build APK once,
leave nothing out.

## Present in Flutter source (keyword + spot check)
News tab (For you/Added, fullscreen), comments, Stories, polls,
stickers/GIF, search, folders, passcode, voice notes, reactions,
forward/pin/archive/mute/block, phone/code/2FA login, location,
contacts, channels/groups, scheduled, drafts, typing/online,
edit/delete/reply/copy, spoiler, slow mode, invite/username/bio,
downloads, privacy/blocked/sessions, accent/theme, PhooSar.

## Gaps found — not in Flutter source yet
1. Telegram call (voice/video) — no call engine/UI in Dart; webapp has
   call.tsx/callengine.ts/callmedia.ts. Biggest gap.
2. Multi-account switcher — no add/switch account code.
3. Round video notes — no VideoNote recorder/player.
4. Quick replies — none.
5. Message effects — none.
6. Wallpaper / message font size / night-mode schedule — none found.
7. Accessibility (reduce motion, larger targets/text, contrast) — none.
8. Power saving / battery settings — none.
9. Group/channel media auto-download toggles (default off) — none found.
10. Common groups + shared media tabs in profile — none found.
11. View-once / TTL media send — only 1 ttl mention, verify.
12. QR login — other-device link shown as text, no rendered QR code.
13. Gift / Business settings rows — none (webapp shows honest limits).

## Verify before claiming parity
- News: popular posts from unjoined channels + comments where enabled
  (user order 2026-12-13) in both webapp and APK.
- Translate depth, statistics, bot inline/keyboards, live location.
- Login-code preview hidden in APK notifications/previews.
