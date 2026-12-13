/* Pure login-form helpers (no mtcute imports, unit-tested). */

/** Myanmar digits ၀-၉ (U+1040–U+1049) typed on a Myanmar keyboard
 * become Latin digits — the server only understands Latin. */
export function toLatinDigits(s: string): string {
  return s.replace(/[၀-၉]/g, (d) => String(d.charCodeAt(0) - 0x1040))
}

/** Phone as the user typed it -> international format for sendCode.
 * Accepts Myanmar digits, spaces/dashes/parentheses, a local Myanmar
 * 09… number (becomes +959…), 00… international prefix, or a bare
 * country-code number without the +. Anything else is passed through
 * stripped so the server error stays truthful. */
export function normalizePhone(raw: string): string {
  const cleaned = toLatinDigits(raw).replace(/[\s\-().]/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+')) return '+' + cleaned.slice(1).replace(/\D/g, '')
  const digits = cleaned.replace(/\D/g, '')
  if (!digits) return cleaned
  if (digits.startsWith('00')) return '+' + digits.slice(2)
  if (digits.startsWith('0')) return '+95' + digits.slice(1)
  return '+' + digits
}

/** Phone for adding/searching a contact: same normalisation as login
 * (Myanmar digits, local 09… -> +959…) but validated, and letters are
 * rejected instead of silently stripped into a wrong number. Null =
 * show the format error, do not send to the server. */
export function contactPhone(raw: string): string | null {
  if (/[a-zA-Z]/.test(toLatinDigits(raw))) return null
  const n = normalizePhone(raw)
  return /^\+[1-9]\d{6,14}$/.test(n) ? n : null
}

/** Digits to match against a contact's stored international number
 * (959…) when the user searches by phone: Myanmar digits converted,
 * and a local 09… prefix rewritten to 959… so searching the number as
 * people actually write it finds the contact. */
export function phoneSearchDigits(query: string): string {
  const d = toLatinDigits(query).replace(/\D/g, '')
  return d.startsWith('0') ? `95${d.slice(1)}` : d
}

/** Inline hint for an obviously incomplete number, so the user fixes
 * it here instead of getting a generic server rejection. Null = let
 * the server judge (it knows every country's real lengths). */
export function phoneError(normalized: string): string | null {
  if (!normalized || normalized === '+') return 'ဖုန်းနံပါတ် ထည့်ပါ။'
  if (normalized === '+95') return 'ဖုန်းနံပါတ် အပြည့်အစုံ ထည့်ပါ။ ဥပမာ 09xxxxxxxxx'
  if (!/^\+[1-9]\d{6,14}$/.test(normalized)) {
    return 'ဖုန်းနံပါတ် မမှန်ဘူး။ နိုင်ငံကုဒ်နဲ့တကွ ထည့်ပါ။ ဥပမာ +959xxxxxxxxx'
  }
  return null
}

/** Confirmation code: digits only (Myanmar digits converted), capped
 * so a pasted sentence cannot become the code. */
export function normalizeCode(raw: string): string {
  return toLatinDigits(raw).replace(/\D/g, '').slice(0, 10)
}

/** SMS word/phrase codes are text, not digits — stripping letters (the
 * digit normaliser) made those logins impossible to complete. */
export function isTextCodeType(type: string | null | undefined): boolean {
  return type === 'sms_word' || type === 'sms_phrase'
}

/** Exact digit count the server expects (SentCode.length; flash/missed
 * call codes are the caller's last 5 digits and report length 0).
 * Null = unknown, accept any non-empty digit code. */
export function expectedCodeLength(
  type: string | null | undefined,
  length: number | null | undefined,
): number | null {
  if (type === 'flash_call' || type === 'missed_call') return 5
  if (isTextCodeType(type)) return null
  return typeof length === 'number' && Number.isInteger(length) && length > 0 && length <= 10
    ? length
    : null
}

/** Code as typed -> code to send, per delivery type. Text codes keep
 * their letters/spaces (ends trimmed); digit codes keep digits only,
 * capped at the expected length so a paste cannot overshoot. */
export function normalizeAuthCode(
  raw: string,
  type: string | null | undefined,
  length: number | null | undefined,
): string {
  if (isTextCodeType(type)) return raw.slice(0, 64)
  const cap = expectedCodeLength(type, length) ?? 10
  return toLatinDigits(raw).replace(/\D/g, '').slice(0, cap)
}

/** Ready to submit: exact length for digit codes (a short submit burns
 * a server attempt), any non-empty text for word/phrase codes. */
export function codeComplete(
  code: string,
  type: string | null | undefined,
  length: number | null | undefined,
): boolean {
  if (isTextCodeType(type)) return code.trim().length > 0
  const expected = expectedCodeLength(type, length)
  return expected === null ? code.length > 0 : code.length === expected
}

/** Login phone as typed: letters or a stray '+' must be rejected, not
 * silently stripped into a different number that receives the code. */
export function loginPhoneError(raw: string): string | null {
  const t = toLatinDigits(raw).trim()
  if (/[a-zA-Z]/.test(t) || /[^\d+\s\-().]/.test(t) || t.slice(1).includes('+')) {
    return 'ဖုန်းနံပါတ်ထဲမှာ ဂဏန်းပဲ ထည့်ပါ။ ဥပမာ 09xxxxxxxxx (သို့) +959xxxxxxxxx'
  }
  return phoneError(normalizePhone(raw))
}

/** Masked number for the code screen ("ကုဒ်ပို့ထားတဲ့ နံပါတ်") — enough
 * to recognise your own number, not enough to read it off a shoulder.
 * Keeps the country code for +95, last 3 digits always. */
export function maskPhone(normalized: string): string {
  const digits = normalized.replace(/\D/g, '')
  if (digits.length <= 3) return normalized
  const last3 = digits.slice(-3)
  const head = normalized.startsWith('+95') ? '+95' : '+••'
  return `${head} ••• ••• ${last3}`
}

/** Where the code went, in Burmese, per mtcute SentCode.type. The old
 * copy only knew app/SMS, so a voice-call or email code said just
 * "ပို့ထားတယ်" and the user waited in the wrong place. */
export function codeSentNotice(type: string): string {
  switch (type) {
    case 'app': return 'ကုဒ်ကို ဖုန်းထဲက Telegram app မှာ ပို့ထားတယ်။'
    case 'sms': return 'ကုဒ်ကို SMS နဲ့ ပို့ထားတယ်။'
    case 'call': return 'ကုဒ်ကို ဖုန်းခေါ်ပြီး ပြောပြမယ်။ ဖုန်းခေါ်လာရင် ကိုင်ပါ။'
    case 'flash_call':
    case 'missed_call': return 'ဖုန်းခေါ်လာမယ် — ခေါ်တဲ့နံပါတ်ရဲ့ နောက်ဆုံး ၅ လုံးက ကုဒ်ပဲ။'
    case 'email': return 'ကုဒ်ကို email နဲ့ ပို့ထားတယ်။'
    case 'email_required': return 'ကုဒ်ပို့ဖို့ email အရင် သတ်မှတ်ရမယ်လို့ ပြနေတယ်။ ကုဒ် ပြန်ပို့တာကို စောင့်ပြီး တခြားနည်းနဲ့ တောင်းကြည့်ပါ။'
    case 'sms_word':
    case 'sms_phrase': return 'ကုဒ်ကို SMS နဲ့ စာလုံးအနေနဲ့ ပို့ထားတယ်။ SMS ထဲက စာလုံးကို အတိအကျ ထည့်ပါ။'
    case 'fragment':
    case 'firebase': return 'ကုဒ်ကို SMS နဲ့ ပို့ထားတယ်။'
    default: return 'အတည်ပြုကုဒ် ပို့ထားတယ်။'
  }
}

/** Seconds left before resend is allowed (server SentCode.timeout).
 * 0 = resend now. */
export function resendWaitSec(resendAtMs: number | null, nowMs: number): number {
  if (!resendAtMs) return 0
  return Math.max(0, Math.ceil((resendAtMs - nowMs) / 1000))
}

/** Setup ID: digits only (Myanmar digits converted), capped — letters
 * or a pasted sentence must not become a NaN/garbage ID. */
export function normalizeSetupId(raw: string): string {
  return toLatinDigits(raw).replace(/\D/g, '').slice(0, 15)
}

/** Flatten an mtcute/RPC error into searchable text. RpcError carries
 * the server code in .text, but wrappers may nest it in .cause or
 * only in .message/.name — reading just one field turned real codes
 * (PHONE_CODE_HASH_EMPTY, PHONE_HASH_EXPIRED, …) into the generic
 * "အမှားဖြစ်သွားတယ်" with no reason shown. */
export function rpcErrorText(err: unknown): string {
  const parts: string[] = []
  let cur: unknown = err
  for (let depth = 0; depth < 4 && cur && typeof cur === 'object'; depth++) {
    const e = cur as { text?: unknown; message?: unknown; name?: unknown; cause?: unknown }
    if (typeof e.text === 'string') parts.push(e.text)
    if (typeof e.message === 'string') parts.push(e.message)
    if (typeof e.name === 'string') parts.push(e.name)
    cur = e.cause
  }
  if (!parts.length) parts.push(String(err))
  return parts.join(' ')
}

/** True only when the server actually rejected the 2FA password.
 * Anything else (timeout, network, flood) may mean the password was
 * accepted but the reply was lost — the caller must check the session
 * and keep the typed password instead of clearing it. */
export function isWrongPasswordError(err: unknown): boolean {
  return rpcErrorText(err).includes('PASSWORD_HASH_INVALID')
}

/** Specific Burmese reason for login-flow server errors, or null when
 * the error is not a known login error (caller falls back). */
export function authErrorToBurmese(err: unknown): string | null {
  const t = rpcErrorText(err)
  const flood = t.match(/(?:FLOOD_WAIT|PHONE_NUMBER_FLOOD|PHONE_PASSWORD_FLOOD)_?(\d+)?/)
  if (t.includes('PHONE_CODE_INVALID')) return 'ကုဒ် မှားနေတယ်။ ပြန်စစ်ပြီး ထည့်ပါ။'
  if (t.includes('PHONE_CODE_EXPIRED') || t.includes('PHONE_HASH_EXPIRED'))
    return 'ကုဒ် သက်တမ်းကုန်သွားပြီ။ ကုဒ်အသစ် ပြန်တောင်းပါ။'
  if (t.includes('PHONE_CODE_HASH_EMPTY') || t.includes('PHONE_CODE_HASH_INVALID'))
    return 'ကုဒ် အတည်ပြုချက် ပျောက်သွားတယ်။ ကုဒ်အသစ် ပြန်တောင်းပြီး ထည့်ပါ။'
  if (t.includes('PHONE_CODE_EMPTY')) return 'ကုဒ် ထည့်ပေးပါ။'
  if (t.includes('SESSION_PASSWORD_NEEDED')) return 'နှစ်ဆင့်ခံ လုံခြုံရေး password လိုတယ်။'
  if (t.includes('PASSWORD_HASH_INVALID')) return 'နှစ်ဆင့်ခံ လုံခြုံရေး password မှားနေတယ်။'
  if (t.includes('PHONE_NUMBER_UNOCCUPIED') || t.includes('PHONE_NOT_OCCUPIED'))
    return 'ဒီဖုန်းနံပါတ်နဲ့ အကောင့် မရှိသေးဘူး။ Telegram app မှာ အရင် အကောင့်ဖွင့်ပါ။'
  if (t.includes('PHONE_NUMBER_INVALID')) return 'ဖုန်းနံပါတ် ပုံစံမှားနေတယ်။ နိုင်ငံကုဒ်နဲ့တကွ ထည့်ပါ (ဥပမာ +959xxxxxxxxx)။'
  if (t.includes('PHONE_NUMBER_BANNED')) return 'ဒီဖုန်းနံပါတ်ကို ပိတ်ထားတယ်။'
  if (t.includes('SIGN_IN_FAILED')) return 'ဝင်လို့ မရသေးဘူး။ ခဏနေမှ ထပ်စမ်းပါ (သို့) QR နဲ့ ဝင်ပါ။'
  if (/NETWORK_MIGRATE|PHONE_MIGRATE|USER_MIGRATE|AUTH_RESTART|INTERDC/.test(t))
    return 'ချိတ်ဆက်မှု ပြန်စီနေတယ်။ တစ်ခါ ထပ်နှိပ်ပါ။'
  if (flood) {
    const sec = flood[1] ? Number(flood[1]) : 0
    return sec > 90
      ? `ခဏစောင့်ရမယ်။ ${Math.ceil(sec / 60)} မိနစ်လောက် စောင့်ပြီးမှ ထပ်စမ်းပါ။`
      : sec > 0
        ? `ခဏစောင့်ရမယ်။ ${sec} စက္ကန့် စောင့်ပြီးမှ ထပ်စမ်းပါ။`
        : 'ကြိုးစားတာ များသွားလို့ ခဏစောင့်ရမယ်။ မိနစ်အနည်းငယ် စောင့်ပြီးမှ ထပ်စမ်းပါ။'
  }
  return null
}

/** How long a QR login may go without a fresh URL before it is
 * declared stalled: 30s for the first QR to appear, then until 20s
 * past the current QR's expiry (the library refreshes before expiry,
 * so silence past that means the refresh is stuck, not slow). Without
 * this the screen sat on "QR ထုတ်နေတယ်…" forever with no retry. */
export function qrWatchdogMs(expiresAtMs: number | null, nowMs: number): number {
  if (!expiresAtMs || !Number.isFinite(expiresAtMs)) return 30000
  return Math.min(90000, Math.max(5000, expiresAtMs - nowMs + 20000))
}

/** Resolve with `fallback` if `p` has not settled within `ms`. The
 * underlying call keeps running (getMe takes no abort signal); its
 * late result is simply ignored by the caller. */
export function withDeadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((resolve) => { setTimeout(() => resolve(fallback), ms) }),
  ])
}
