/* Offline send queue helpers.
   A send that fails because of the connection (not because Telegram
   refused it) is kept as "queued": the bubble stays in the chat with a
   waiting note, and it is retried automatically once the connection is
   back. Refusals (no write permission, flood wait, too long, ...) are
   never auto-retried — they need the user's decision. */

export const MAX_AUTO_RETRIES = 5

export const QUEUED_TEXT = 'အင်တာနက် မရှိသေးလို့ စောင့်နေတယ် — လိုင်းပြန်ကောင်းရင် အလိုအလျောက် ပို့မယ်။'

const REFUSAL = /FLOOD|PEER_FLOOD|FORBIDDEN|RESTRICTED|BANNED|TOO_LONG|ADMIN_REQUIRED|CHAT_PRIVATE|CHANNEL_PRIVATE|USER_IS_BLOCKED|MESSAGE_EMPTY|MEDIA_INVALID|FILE_REFERENCE|SCHEDULE/i
const NETWORK = /network|websocket|fetch|timeout|timed out|offline|SEND_TIMEOUT|connection|socket|econn|enotfound|failed to fetch|load failed/i

export function isNetworkSendError(err: unknown): boolean {
  if (!err) return false
  let t = ''
  if (typeof err === 'object') {
    const e = err as { text?: unknown; message?: unknown; name?: unknown }
    t = [e.text, e.message, e.name].filter((x) => typeof x === 'string').join(' ')
  }
  if (!t) t = String(err)
  if (REFUSAL.test(t)) return false
  return NETWORK.test(t)
}
