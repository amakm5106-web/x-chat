# X Chat — Android (Flutter)

X Chat webapp ရဲ့ Android version။ Flutter နဲ့ ဆောက်ထားပြီး Burmese UI,
bottom nav (Chat / ဖူးစာ / News / ဆက်တင် / ပရိုဖိုင်),
neutral palette, frosted header, floating pill nav ပါတယ်။

## အလုပ်လုပ်တာတွေ (real)

- **ဖူးစာ အပြည့်အစုံ** — PhooSar API (`phoosar-api.primren685.workers.dev`)
  နဲ့ တိုက်ရိုက်: bot deep-link login (အတည်ပြုမှ ဝင်ရ၊ အတု မလုပ်),
  profile ဖြည့်/ပြင်/ဖျက်, discover card + Like/ကျော်, mutual match
  dialog + Telegram link, ဆုံထားသူများ စာရင်း, အမည်မသိ queue chat
  (long-poll), block/report.
- **Server-driven update** — app ဖွင့်တိုင်း + foreground ပြန်ရောက်တိုင်း `GET /app/config` ကို ဖတ်တယ်:
  announcement banner, feature flag, maintenance mode, version စစ်ပြီး
  APK ဒေါင်းဖို့ prompt. Endpoint ကို Worker မှာ မထည့်ရသေးရင် default
  နဲ့ အလုပ်လုပ်တယ်။ ထည့်ဖို့ code က `server/app-config-endpoint.js` မှာ။
- **News tab** — subscribe လုပ်ထားတဲ့ ချန်နယ်တွေရဲ့ နောက်ဆုံး post တွေကို
  TDLib channel history ကနေ feed အဖြစ် ပြတယ်၊ post ကို နှိပ်ရင် အဲဒီ
  ချန်နယ် chat ပွင့်တယ်။ Realtime post အသစ်လည်း feed ထိပ်မှာ ပေါ်တယ်။
- **+ menu** — ချန်နယ် အသစ် (createNewSupergroupChat is_channel),
  အုပ်စု အသစ် (supergroup + အဆက်အသွယ်ထဲက အဖွဲ့ဝင် ရွေးထည့်),
  အဆက်အသွယ် အသစ် (addContact ဖုန်းနံပါတ်နဲ့), Chat အသစ်, အဆက်အသွယ်
  စာရင်း။ Contacts tab မရှိတော့ဘူး — + menu နဲ့ ဆက်တင်/ပရိုဖိုင် row ကနေ ဝင်ရတယ်။
- **ဆက်တင်** — အလင်း/အမှောင်/အလိုအလျောက်, accent အရောင် ၆ မျိုး,
  passcode lock (salted SHA-256), update စစ်, web version link.
- **ပရိုဖိုင်** — ဖူးစာ account profile ကြည့်/ပြင်/ထွက်/ဖျက်.

- **Telegram chat / contacts အစစ် (TDLib)** — official TDLib
  (`libtdjson.so`, ABI တိုင်းအတွက် prebuilt ကို `tdlib` package build hook က
  SHA-256 စစ်ပြီး ထည့်ပေးတယ်) နဲ့ MTProto တိုက်ရိုက်: ဖုန်းနံပါတ်/ကုဒ်/
  two-step စကားဝှက် login, chat list (folder filter + search + unread),
  history (အဟောင်း page ဆွဲ), realtime စာအသစ်, စာပို့, ဓာတ်ပုံ download,
  contacts, @username ရှာ chat စ, logout. UI က webapp (xchat-mm) အတိုင်း:
  floating pill bottom nav 5 tab + unread badge + compose FAB, frosted
  header/search/composer pill, neutral palette, dialog row, bubble
  (radius 20, အထွက် graphite), date separator.

## မပါသေးတာတွေ (honest)

- **api_id/api_hash** — source/repo ထဲ မထည့်ပါ။ Build time မှာပဲ
  `--dart-define=TG_API_ID=... --dart-define=TG_API_HASH=...` (GitHub
  Actions မှာ repo secrets) နဲ့ ထည့်ရတယ်။ မပါရင် app က setup screen
  ပြပြီး Telegram မချိတ်ပါ (အတု login မလုပ်)။ သတိ: web bundle လိုပဲ
  build ပြီးသား APK ထဲမှာ ဒီတန်ဖိုးတွေ ပါပြီး APK ဖြည်ကြည့်ရင် မြင်ရတယ်။
- Call (NTgCalls), secret chat, sticker ပို့တာ မပါသေးပါ။
- ဖူးစာ profile ပုံ တင်တာ — Bot/Mini App မှာ တင်ထားတဲ့ပုံကို သုံးတယ်
  (webapp နဲ့ အတူတူပဲ)။

## Build

GitHub Actions (`.github/workflows/build-apk.yml`) က main push တိုင်း
release APK (split-per-abi) build ပြီး artifact `xchat-apk` တင်ပေးတယ်။
Repo secrets `TG_API_ID` / `TG_API_HASH` ထည့်ထားရင် Telegram ချိတ်နိုင်တဲ့
APK ရတယ်။

```bash
flutter pub get
flutter analyze --no-fatal-infos
flutter test
flutter build apk --release --split-per-abi \
  --dart-define=TG_API_ID=<id> --dart-define=TG_API_HASH=<hash>
# APK: build/app/outputs/flutter-apk/app-arm64-v8a-release.apk
```

Version: `pubspec.yaml` နဲ့ `lib/config.dart` (`RemoteConfig.appVersion`)
နှစ်နေရာလုံး တိုးရမယ်။ Update ထုတ်ရင် APK ကို host လုပ်ပြီး
`/app/config` မှာ `latestVersion` + `apkUrl` ပြောင်းလိုက်ရုံပဲ —
တင်ထားတဲ့ app တွေက နောက်တစ်ခါ ဖွင့်ရင် update prompt ပြမယ်။

## 1.2.0 (2026-12-13)
- Telegram service chat (777000) preview/search မှာ login code မပေါ်အောင်
  mask လုပ်ထားတယ် (လုံခြုံရေး မက်ဆေ့ချ် •••)။ Chat ထဲဝင်ကြည့်ရင် အစစ် မြင်ရတယ်။
- Media ပို့ (ဓာတ်ပုံ/ဗီဒီယို/ဖိုင်), voice သွင်း/ပို့/နားထောင်, reply, reaction,
  edit, delete, forward, pin, copy — message long-press ကနေ။
- Global search + chat ထဲ search, folder chip အစစ်, archive, mute/pin/block,
  stories ကြည့်/တင်, typing indicator, pinned banner။
- ဆက်တင်: Telegram profile ပြင် (နာမည်/Bio/Username/ပုံ), Privacy rules,
  Block စာရင်း, Sessions။
- News: official Telegram layout — filter icon | For you/Added segmented pill |
  expand, Search pill, post (avatar+အရောင်နာမည်, views+အချိန်, Show more,
  media အောက်, divider)။ Added = filter ကနေ ရွေးထည့်တဲ့ ချန်နယ်များ (local သိမ်း)။
- PhooSar API: primary https://phoosar-api-mm.vercel.app, fallback
  workers.dev, remote config `apiBase` နဲ့ ပြောင်းနိုင်။
- မပါသေးတာ: Telegram call (NTgCalls native လိုတယ်), secret chat,
  sticker/GIF ပို့, video story အပြည့်ဖွင့်, push notification (FCM)။

## 1.3.0 parity additions (2026-12-13)
Multi-account slots (separate TDLib DB per account, switch + app restart),
round video notes (camera intent), quick replies, message effects,
wallpaper/font-size/night schedule, accessibility (reduce motion),
power saving, auto-download toggles, common groups, shared media tabs,
view-once/TTL photo, QR login image (qr_flutter), gift/business honest
limitation screens, call button with honest NTgCalls gap + web fallback.
APK still built without TG credentials in this sandbox; use GitHub
Actions secrets build for a login-capable APK.
