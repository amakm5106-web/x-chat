# X Chat

Based on Telegram

Telegram API (MTProto) ကိုသုံးထားတဲ့ **unofficial** web client။ Telegram ကုမ္ပဏီနဲ့
မသက်ဆိုင်ပါဘူး။ Webapp-only ဖြစ်ပြီး backend server မလိုပါဘူး — browser ကနေ
Telegram server ကို WebSocket နဲ့ တိုက်ရိုက် MTProto ချိတ်ပါတယ်။

Stack: React + Vite + TypeScript + [`@mtcute/web`](https://mtcute.dev)
(IndexedDB session storage, WebCrypto/WASM, WebSocket transport)။

## လုပ်နိုင်တာ (MVP)

- ဖုန်းနံပါတ် + အတည်ပြုကုဒ် login၊ QR login (Telegram app → Settings →
  Devices → Link Desktop Device နဲ့ scan; QR ကို browser ထဲမှာပဲ local render
  လုပ်တယ်၊ token ကို ဘယ် external service ဆီမှ မပို့ဘူး၊ သက်တမ်းကုန်ရင်
  အလိုအလျောက် အသစ်လဲပေးတယ်)၊ Two-Step Verification (2FA) password
- Session ကို browser IndexedDB ထဲမှာ သိမ်းတယ် — page ပြန်ဖွင့်ရင် login ပြန်ဝင်စရာမလို
- Chat စာရင်း (avatar, နောက်ဆုံးမက်ဆေ့ချ်, အချိန်, unread badge, pinned) + ရှာဖွေခြင်း
- Chat history (အပေါ်ဆွဲရင် အဟောင်းတွေ ထပ်တင်), realtime မက်ဆေ့ချ်အသစ်, ဖတ်ပြီးအမှတ်
- စာသား ပို့ခြင်း (Enter = ပို့, Shift+Enter = စာကြောင်းအသစ်)
- ဓာတ်ပုံ ကြည့်ခြင်း/ပို့ခြင်း, ဖိုင် ပို့ခြင်း/ဒေါင်းလုဒ်လုပ်ခြင်း
- Desktop နှစ်ကန့် / ဖုန်း တစ်ကန့် responsive UI, မြန်မာဘာသာ UI
- Neutral iOS palette + restrained Liquid Glass (bar/composer/card တွေမှာပဲ),
  Auto/Light/Dark theme toggle, browser default blue (tap highlight/focus/
  selection/autofill) ဖျောက်ထားတယ်
- Instant send: ပို့တာနဲ့ bubble ချက်ချင်းပေါ် (နာရီအမှတ် → ✓ → ✓✓ ဖတ်ပြီး),
  ရှုံးရင် ထပ်ပို့/ဖျက်, typing indicator, online/last-seen, connection pill
- Message actions: reply, edit, delete, forward, copy, reactions, pin
- Media: video/voice/audio play, sticker/GIF, photo viewer, poll vote,
  location/contact, ပို့ခါနီး preview + caption
- Chat list: folder tabs (အားလုံး/ပုဂ္ဂိုလ်/Group/Channel/မဖတ်ရသေး/သိမ်းထားတာ),
  long-press menu (pin/mute/archive/read-unread/leave/delete), draft သိမ်း
- Global search + in-chat search, contacts, @username ဖွင့်, Saved Messages,
  group ဖန်တီး, profile/settings (နာမည်/bio ပြင်), peer info, join/leave
- Emoji picker, **bold** *italic* `code` formatting, link/mention rendering
- အသံဖမ်းပို့ခြင်း: စာမရိုက်ထားရင် mic ခလုတ်, နှိပ်ပြီးဖမ်း (timer + level bars),
  ဖျက်/ပို့, waveform နဲ့ duration ပါတယ်။ Chrome/Android (WebM/Opus) ကို
  browser ထဲမှာပဲ Ogg/Opus voice note အဖြစ် remux လုပ်တယ် (re-encode မလုပ်),
  Firefox က Ogg/Opus တိုက်ရိုက်, Safari (MP4/AAC) က audio file အဖြစ် ပို့တယ်
- Stories: chat list အပေါ်မှာ stories row (ကိုယ့်ဟာ + / unread ring),
  fullscreen viewer (photo timer, video play, tap next/prev, ဖိထားရင် pause,
  reaction, ပြန်ဖြေ, ကိုယ့်ဟာ ဖျက်), story တင်ခြင်း (photo/video, caption,
  လူတိုင်း/အဆက်အသွယ်/ရင်းနှီးသူ, upload %)
- Scheduled message: ပို့ခလုတ်ဘေးက နာရီခလုတ် (သို့) ပို့ခလုတ်ကို ဖိထားပြီး
  နောက် ၁ နာရီ / မနက်ဖြန် မနက် ၉ နာရီ / နောက်အပတ် / ကိုယ်တိုင်ရွေးတဲ့ အချိန် /
  တစ်ဖက်လူ online ဖြစ်မှ ပို့ဖို့ သတ်မှတ်လို့ရတယ် (စာ၊ ဓာတ်ပုံ/ဖိုင်၊ အသံ၊ ဗီဒီယို အဝိုင်း)။
  Chat header က နာရီခလုတ်မှာ သတ်မှတ်ထားတာတွေ ကြည့်/ပြင်/အခုပို့/ဖျက် လို့ရတယ်
- Channel ဖန်တီးခြင်း: Chat အသစ် (+) ထဲမှာ နာမည်/ဖော်ပြချက်/ဓာတ်ပုံနဲ့
  သီးသန့် (ဖိတ်ခေါ်လင့်ခ်) သို့ အများသုံး (username ရနိုင်မရ စစ်ပေးတယ်) channel
  ဖန်တီးလို့ရတယ်။ ကိုယ့် channel/group ဆက်တင်ကိုလည်း အချက်အလက်ထဲမှာ ပြင်လို့ရတယ်
- Channel / စာရေးခွင့်မရှိတဲ့ group မှာ composer အစား အသံပိတ်/ဖွင့်,
  ဝင်မယ်, မှတ်ချက်ပေးမယ် (discussion group ရှိရင်) bar ပြတယ်။
  ပို့မရရင် အကြောင်းရင်း အတိအကျကို bubble ထဲမှာ မြန်မာလို ပြတယ်
- အပြည့်မျက်နှာပြင်: ဝင်ပြီး ပထမဆုံး နှိပ်လိုက်တာနဲ့ အလိုအလျောက်
  fullscreen ဝင်တယ် (browser က load မှာတင် ခွင့်မပေးလို့ ပထမ tap လိုတယ်;
  ဆက်တင်မှာ ပိတ်လို့ရတယ်)။ App အဖြစ် install လုပ်ထားရင် (manifest
  display: fullscreen) icon ကနေ ဖွင့်တာနဲ့ အပြည့်မျက်နှာပြင်နဲ့ ပွင့်တယ်။
  Service worker မထည့်ထားဘူး — stale bundle မှာ ပိတ်မနေအောင်ပါ
- ဗီဒီယို အဝိုင်း (video note): composer က ကင်မရာ ခလုတ် (သို့) mic ကို ဖိထားပြီး
  အဝိုင်း preview နဲ့ ဖမ်းပို့လို့ရတယ် (ကင်မရာ လှန်လို့ရ, အများဆုံး ၁ မိနစ်,
  480×480 square crop)။ MP4/H.264 ဖမ်းလို့ရတဲ့ browser (Safari, encoder ပါတဲ့
  Chrome) မှာ တကယ့် round note အဖြစ် ပို့တယ်; WebM ပဲ ရတဲ့ browser မှာ
  round အဖြစ် အရင်စမ်းပြီး server က လက်မခံရင် ဗီဒီယိုအနေနဲ့ ပြန်ပို့တယ်။
  ရောက်လာတဲ့ အဝိုင်းဗီဒီယိုတွေကို အဝိုင်းပုံစံနဲ့ပဲ ဖွင့်ကြည့်လို့ရတယ်
  (progress ring, အသံပိတ်/ဖွင့်, အပြည့်မျက်နှာပြင်)
- Logout (session ကို browser ထဲက ဖျက်တယ်)

## Setup

1. [my.telegram.org](https://my.telegram.org) → **API development tools** မှာ
   ကိုယ်ပိုင် app ဆောက်ပြီး `api_id` / `api_hash` ယူပါ။
   (ဖုန်းနံပါတ်တစ်ခုကို api_id တစ်ခုပဲ ရပါတယ်။ သူများ api_id မသုံးပါနဲ့။)
2. Env var အဖြစ် ထည့်ပါ (`.env.example` ကြည့်ပါ):

   ```bash
   VITE_TG_API_ID=12345678
   VITE_TG_API_HASH=your_api_hash
   ```

   Env var မရှိရင် app က first-run setup screen ပြပြီး browser ထဲမှာပဲ သိမ်းပါမယ်။
3. Run:

   ```bash
   npm install
   npm run dev     # local dev
   npm run build   # typecheck + production build (dist/)
   ```

Vercel မှာ deploy ရင် project settings / env vars မှာ `VITE_TG_API_ID` နဲ့
`VITE_TG_API_HASH` (Production) ထည့်ထားပါ။ `vercel.json` မှာ CSP နဲ့
security headers ပါပြီးသားပါ။

## လုံခြုံရေး

- Session (auth key) ကို user ရဲ့ browser IndexedDB ထဲမှာပဲ သိမ်းပြီး
  Telegram ကလွဲလို့ ဘယ် server ဆီမှ မပို့ပါဘူး။
- Analytics / third-party script / font လုံးဝ မပါပါဘူး။ CSP တင်းတင်းထားထားပါတယ်
  (`connect-src` က Telegram WebSocket domain တွေပဲ ခွင့်ပြုထားတယ်)။
- Web client ဖြစ်လို့ `api_hash` က built JS bundle ထဲမှာ မြင်ရမှာပါ — ဒါက
  web client တိုင်းရဲ့ သဘာဝပါ (official Telegram Web လည်း ဒီလိုပဲ)။
  တကယ့်လျှို့ဝှက်ချက်က user session ဖြစ်ပြီး အဲဒါကို ဘယ်သူ့ကိုမှ မပေးပါနဲ့။
- Login ကုဒ် / 2FA password ကို ဘယ်သူ့ကိုမှ မပြောပါနဲ့။

## Telegram API Terms

[Telegram API Terms of Service](https://core.telegram.org/api/terms) အတိုင်း:

- ကိုယ်ပိုင် `api_id` သုံးရမယ်
- App နာမည်မှာ "Telegram" ပါရင် "Unofficial" ရှေ့ကခံရမယ် (ဒီ app နာမည်က
  "X Chat" ဖြစ်ပြီး "Based on Telegram" လို့ ဖော်ပြထားတယ်)
- Official Telegram logo မသုံးရ (ကိုယ်ပိုင် icon သုံးထားတယ်)
- Ghost mode လို read/online status ဖျောက်တာ မလုပ်ရ
- Spam / flood / fake activity လုပ်ရင် account ပိတ်ခံရနိုင်တယ်

## ကန့်သတ်ချက်များ (သိထားရန်)

- Voice / video call မရသေးဘူး
- Secret chat မရဘူး
- Tab ပိတ်ထားချိန် push notification မရဘူး (web push backend မရှိလို့)
- Mini App, payment မပါသေးဘူး
- Chat စာရင်း ပထမ ၁၀၀ ခုပဲ တင်တယ်
