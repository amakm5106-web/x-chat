import { TelegramClient, tl } from '@mtcute/web'
import type { ChatMember, Dialog, Message, Peer, User } from '@mtcute/web'
import { activeStorageName } from './accountStore'
import { authErrorToBurmese, rpcErrorText } from './authcore'
import { formatClock, formatDialogTime } from './datecore'
import { rewriteTgLinksInText } from './linkcore'

export { formatClock, formatDateLabel, formatDateTimeLabel, formatDialogTime } from './datecore'
export { initials } from './avatarcore'

export type { ChatMember, Dialog, Message, Peer, User }
export type TgClient = TelegramClient

const LS_API_ID = 'utg_api_id'
const LS_API_HASH = 'utg_api_hash'

export interface ApiCredentials {
  apiId: number
  apiHash: string
  source: 'env' | 'browser'
}

/** Credentials come from build-time env vars, or from this browser only. */
export function loadCredentials(): ApiCredentials | null {
  // A zero/negative/fractional ID is junk storage or a bad env value —
  // accepting it only fails later with a generic connection error.
  const validId = (raw: string | null | undefined): number | null => {
    const n = Number(raw)
    return raw && Number.isSafeInteger(n) && n > 0 ? n : null
  }
  const envId = validId(import.meta.env.VITE_TG_API_ID)
  const envHash = import.meta.env.VITE_TG_API_HASH
  if (envId && envHash) return { apiId: envId, apiHash: envHash, source: 'env' }
  try {
    const id = validId(localStorage.getItem(LS_API_ID))
    const hash = localStorage.getItem(LS_API_HASH)
    if (id && hash) return { apiId: id, apiHash: hash, source: 'browser' }
  } catch {
    /* storage unavailable */
  }
  return null
}

export function saveCredentialsToBrowser(apiId: number, apiHash: string): void {
  localStorage.setItem(LS_API_ID, String(apiId))
  localStorage.setItem(LS_API_HASH, apiHash)
}

export function createClient(creds: ApiCredentials): TgClient {
  return new TelegramClient({
    apiId: creds.apiId,
    apiHash: creds.apiHash,
    // Per-account local session store; lives only in this browser.
    storage: activeStorageName(),
  })
}

const rpcText = rpcErrorText

export function isPasswordNeeded(err: unknown): boolean {
  return rpcText(err).includes('SESSION_PASSWORD_NEEDED')
}

export function isUnauthorized(err: unknown): boolean {
  const t = rpcText(err)
  return (
    t.includes('AUTH_KEY_UNREGISTERED') ||
    t.includes('SESSION_REVOKED') ||
    t.includes('USER_DEACTIVATED')
  )
}

/** Turn Telegram / mtcute errors into clear Burmese messages. */
export function errorToBurmese(err: unknown): string {
  const auth = authErrorToBurmese(err)
  if (auth) return auth
  const t = rpcText(err)
  const flood = t.match(/FLOOD_WAIT_(\d+)/)
  if (flood) {
    const sec = Number(flood[1])
    const mins = Math.ceil(sec / 60)
    return sec > 90
      ? `ခဏစောင့်ရမယ်။ ${mins} မိနစ်လောက် စောင့်ပြီးမှ ထပ်စမ်းပါ။`
      : `ခဏစောင့်ရမယ်။ ${sec} စက္ကန့် စောင့်ပြီးမှ ထပ်စမ်းပါ။`
  }
  if (t.includes('PHONE_CODE_INVALID')) return 'ကုဒ် မှားနေတယ်။ ပြန်စစ်ပြီး ထည့်ပါ။'
  if (t.includes('PHONE_CODE_EXPIRED')) return 'ကုဒ် သက်တမ်းကုန်သွားပြီ။ ကုဒ်အသစ် ပြန်တောင်းပါ။'
  if (t.includes('PHONE_CODE_EMPTY')) return 'ကုဒ် ထည့်ပေးပါ။'
  if (t.includes('PHONE_NUMBER_INVALID')) return 'ဖုန်းနံပါတ် ပုံစံမှားနေတယ်။ နိုင်ငံကုဒ်နဲ့တကွ ထည့်ပါ (ဥပမာ +959xxxxxxxxx)။'
  if (t.includes('PHONE_NUMBER_BANNED')) return 'ဒီဖုန်းနံပါတ်ကို ပိတ်ထားတယ်။'
  if (t.includes('PASSWORD_HASH_INVALID')) return 'နှစ်ဆင့်ခံ လုံခြုံရေး password မှားနေတယ်။'
  if (t.includes('SESSION_PASSWORD_NEEDED')) return 'နှစ်ဆင့်ခံ လုံခြုံရေး password လိုတယ်။'
  if (t.includes('AUTH_TOKEN_EXPIRED') || t.includes('AUTH_TOKEN_INVALID'))
    return 'QR code သက်တမ်းကုန်သွားပြီ (သို့) မမှန်တော့ဘူး။ QR အသစ် ပြန်ထုတ်ပြီး scan လုပ်ပါ။'
  if (t.includes('API_ID_INVALID') || t.includes('API_ID_PUBLISHED_FLOOD'))
    return 'အချက်အလက် မမှန်ဘူး။ ပြန်စစ်ပြီး ထည့်ပါ။'
  if (t.includes('AUTH_KEY_UNREGISTERED') || t.includes('SESSION_REVOKED'))
    return 'ဝင်ထားတာ သက်တမ်းကုန်သွားပြီ။ ပြန် login ဝင်ပါ။'
  if (t.includes('USERNAME_OCCUPIED')) return 'ဒီ username ကို တခြားသူ သုံးထားပြီးပြီ။ တခြားတစ်ခု ရွေးပါ။'
  if (t.includes('USERNAME_PURCHASE_AVAILABLE')) return 'ဒီ username ကို ဝယ်မှရမယ့် အမည်ဖြစ်နေတယ်။ တခြားတစ်ခု ရွေးပါ။'
  if (t.includes('USERNAME_INVALID') || t.includes('USERNAME_NOT_MODIFIED'))
    return 'Username ပုံစံ မမှန်ဘူး။ အင်္ဂလိပ်စာလုံးနဲ့ စပြီး စာလုံး/ဂဏန်း/underscore ၅ လုံးကနေ ၃၂ လုံးအထိ ဖြစ်ရမယ်။'
  if (t.includes('CHANNELS_ADMIN_PUBLIC_TOO_MUCH'))
    return 'အများသုံး channel/group တွေ အရမ်းများနေပြီ။ တစ်ခုခုကို သီးသန့်ပြောင်းပြီးမှ ထပ်ဖန်တီးပါ။'
  if (t.includes('CHANNELS_TOO_MUCH')) return 'Channel/group တွေ အရမ်းများနေပြီ။ မလိုတာတွေ ထွက်ပြီးမှ ထပ်ဖန်တီးပါ။'
  if (t.includes('SCHEDULE_DATE_TOO_LATE')) return 'သတ်မှတ်ထားတဲ့ အချိန်က အရမ်းဝေးနေတယ်။ ပိုနီးတဲ့ အချိန် ရွေးပါ။'
  if (t.includes('SCHEDULE_DATE_INVALID') || t.includes('SCHEDULE_STATUS_PRIVATE'))
    return 'သတ်မှတ်ထားတဲ့ အချိန် မမှန်ဘူး။ အနာဂတ် အချိန်တစ်ခု ရွေးပါ။'
  if (t.includes('REACTION_INVALID') || t.includes('REACTION_EMPTY')) return 'ဒီ chat မှာ ဒီ reaction ပေးလို့မရဘူး။'
  if (t.includes('MSG_ID_INVALID')) return 'ဒီမက်ဆေ့ချ်ကို ရှာမတွေ့တော့ဘူး။ ပြန်တင်ပြီး ထပ်စမ်းပါ။'
  if (t.includes('AUTH_TIMEOUT'))
    return 'ကြာလွန်းလို့ ရပ်လိုက်တယ်။ ကွန်ရက် ကောင်းမကောင်း စစ်ပြီး တစ်ခါ ထပ်နှိပ်ပါ။'
  if (/network|websocket|fetch|timeout|timed out/i.test(t))
    return 'အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိတယ်။ လိုင်းကောင်းမကောင်း စစ်ပြီး ထပ်စမ်းပါ။'
  return 'အမှားဖြစ်သွားတယ်။ ခဏနေမှ ထပ်စမ်းကြည့်ပါ။'
}

export function mediaLabel(msg: Message): string {
  const m = msg.media
  if (!m) return ''
  switch (m.type) {
    case 'photo':
      return 'ဓာတ်ပုံ'
    case 'video':
      return m.isRound ? 'ဗီဒီယို အဝိုင်း' : 'ဗီဒီယို'
    case 'voice':
      return 'အသံမက်ဆေ့ချ်'
    case 'audio':
      return 'အသံဖိုင်'
    case 'sticker':
      return 'စတစ်ကာ'
    case 'document':
      return m.fileName ? `ဖိုင်: ${m.fileName}` : 'ဖိုင်'
    case 'poll':
      return 'စစ်တမ်း (Poll)'
    case 'location':
    case 'live_location':
      return 'တည်နေရာ'
    case 'contact':
      return 'အဆက်အသွယ်'
    case 'webpage':
      return 'လင့်ခ်'
    default:
      return 'မီဒီယာ'
  }
}

export { maskServiceText, isServicePeer, SERVICE_PEER_ID } from './previewcore'
import { maskedPreviewText } from './previewcore'

export function messagePreview(msg: Message | null): string {
  if (!msg) return ''
  const text = maskedPreviewText(msg.text, msg.chat?.id, msg.sender?.id)
  if (text) return rewriteTgLinksInText(text, 'display')
  const label = mediaLabel(msg)
  if (label) return label
  if (msg.isService) return 'စနစ်မက်ဆေ့ချ်'
  return ''
}

/** One-line snippet of a message for reply/quote/pinned/search rows.
    Always goes through the service-code mask — never render raw
    msg.text in a preview surface. */
export function previewText(msg: Message | null | undefined): string {
  if (!msg) return ''
  return messagePreview(msg)
}

/** Message meta clock — same format as everywhere else (datecore). */
export const formatMessageTime = formatClock


const AVATAR_COLORS = ['#8e8e93', '#7d8590', '#6b7f8e', '#7a8b7a', '#8a7f72', '#757a8a', '#6e7b8b']
export function avatarColor(id: number): string {
  return AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length]
}

export { tl }

/** Specific Burmese reason for a failed send, shown in the failed bubble. */
export function sendErrorToBurmese(err: unknown): string {
  const t = rpcText(err)
  const slow = t.match(/SLOWMODE_WAIT_(\d+)/)
  if (slow) return `Slow mode ဖွင့်ထားလို့ ${slow[1]} စက္ကန့် စောင့်ပြီးမှ ပို့လို့ရမယ်။`
  const flood = t.match(/FLOOD_WAIT_(\d+)/)
  if (flood) return `အရမ်းမြန်မြန် ပို့နေလို့ ${flood[1]} စက္ကန့် စောင့်ရမယ်။`
  if (t.includes('PEER_FLOOD')) return 'ဒီအကောင့်ကနေ အသစ်တွေဆီ ပို့တာ ခဏ ကန့်သတ်ခံထားရတယ်။ နောက်မှ ထပ်စမ်းပါ။'
  if (t.includes('CHAT_WRITE_FORBIDDEN') || t.includes('CHAT_SEND_PLAIN_FORBIDDEN') || t.includes('CHAT_ADMIN_REQUIRED'))
    return 'ဒီ chat မှာ စာရေးပို့ခွင့် မရှိဘူး။ Channel ဆိုရင် admin တွေပဲ တင်လို့ရတယ်။'
  if (t.includes('CHAT_SEND_VOICES_FORBIDDEN') || t.includes('VOICE_MESSAGES_FORBIDDEN'))
    return 'ဒီ chat မှာ အသံမက်ဆေ့ချ် ပို့ခွင့် မရှိဘူး။'
  if (t.includes('CHAT_SEND_MEDIA_FORBIDDEN') || t.includes('CHAT_SEND_PHOTOS_FORBIDDEN') || t.includes('CHAT_SEND_VIDEOS_FORBIDDEN') || t.includes('CHAT_SEND_DOCS_FORBIDDEN'))
    return 'ဒီ chat မှာ ဒီလိုဖိုင် ပို့ခွင့် မရှိဘူး။'
  if (t.includes('USER_BANNED_IN_CHANNEL') || t.includes('CHAT_RESTRICTED'))
    return 'ဒီ chat မှာ ပို့ခွင့် ပိတ်ခံထားရတယ်။'
  if (t.includes('CHANNEL_PRIVATE') || t.includes('CHAT_FORBIDDEN'))
    return 'ဒီ chat ကို ဝင်ထားတာ မဟုတ်လို့ ပို့လို့မရဘူး။ အရင် ဝင်ပါ။'
  if (t.includes('MESSAGE_TOO_LONG')) return 'စာသား အရမ်းရှည်နေတယ်။ တိုတိုခွဲပြီး ပို့ပါ။'
  if (t.includes('MEDIA_CAPTION_TOO_LONG')) return 'စာသား အရမ်းရှည်နေတယ်။ တိုတိုရေးပြီး ပို့ပါ။'
  if (t.includes('SEND_TIMEOUT')) return 'ကြာလွန်းလို့ ရပ်လိုက်တယ်။ ကွန်ရက် စစ်ပြီး ထပ်ပို့ပါ။'
  if (/network|websocket|fetch|timeout|timed out|offline/i.test(t))
    return 'အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိတယ်။ လိုင်းပြန်ကောင်းမှ ထပ်ပို့ပါ။'
  return errorToBurmese(err)
}

export interface WriteState {
  canWrite: boolean
  reason: 'channel' | 'not-member' | 'restricted' | 'banned' | null
  canJoin: boolean
}
export function writeState(peer: Peer): WriteState {
  if (peer.type === 'user') return { canWrite: true, reason: null, canJoin: false }
  if (peer.isBanned) return { canWrite: false, reason: 'banned', canJoin: false }
  const isBroadcast = peer.chatType === 'channel' || peer.chatType === 'gigagroup'
  if (isBroadcast) {
    const rights = peer.adminRights as unknown as { postMessages?: boolean } | null
    if (peer.isCreator || rights?.postMessages === true || (peer.isAdmin && rights?.postMessages === undefined))
      return { canWrite: true, reason: null, canJoin: false }
    return { canWrite: false, reason: peer.isMember ? 'channel' : 'not-member', canJoin: !peer.isMember }
  }
  if (!peer.isMember && peer.chatType !== 'group')
    return { canWrite: false, reason: 'not-member', canJoin: true }
  if (!peer.isAdmin && !peer.isCreator) {
    if (peer.permissions && !peer.permissions.canSendMessages)
      return { canWrite: false, reason: 'restricted', canJoin: false }
    if (peer.defaultPermissions && !peer.defaultPermissions.canSendMessages)
      return { canWrite: false, reason: 'restricted', canJoin: false }
  }
  return { canWrite: true, reason: null, canJoin: false }
}

