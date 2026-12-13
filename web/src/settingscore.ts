/* Pure helpers for settings pages (bug #23): phone masking, device-label
   cleanup, profile dirty check, notification support gating. */

/** Mask all but the last 3 digits: "+95 9•• ••• 123" style, grouped loosely. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length <= 3) return '•••'
  // Country code length varies; only +95 is unambiguous for this app.
  const head = digits.startsWith('95') ? '+95 ' : '+'
  return `${head}••• ••• ${digits.slice(-3)}`
}

export interface ProfileFields { firstName: string; lastName: string; bio: string }

export function profileDirty(orig: ProfileFields, draft: ProfileFields): boolean {
  return orig.firstName.trim() !== draft.firstName.trim()
    || orig.lastName.trim() !== draft.lastName.trim()
    || orig.bio.trim() !== draft.bio.trim()
}

export interface NotifySupport {
  perm: string // granted | denied | default | unsupported
  vibrate: boolean
  audio: boolean
}

/** Which toggles must be disabled because the browser cannot honour them.
    Sound + tab-title badge work without Notification permission, so the
    master toggle stays usable; preview text only exists inside a browser
    notification, vibrate/sound depend on their own APIs. */
export function notifyDisabled(s: NotifySupport): { sound: boolean; vibrate: boolean; preview: boolean } {
  return {
    sound: !s.audio,
    vibrate: !s.vibrate,
    preview: s.perm === 'unsupported' || s.perm === 'denied',
  }
}

const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//i, 'Edge'],
  [/OPR\/|Opera/i, 'Opera'],
  [/Firefox\/|FxiOS\//i, 'Firefox'],
  [/SamsungBrowser\//i, 'Samsung Internet'],
  [/CriOS\/|Chrome\//i, 'Chrome'],
  [/Safari\//i, 'Safari'],
]
const OSES: [RegExp, string][] = [
  [/Android/i, 'Android'],
  [/iPhone|iPad|iPod|iOS/i, 'iOS'],
  [/Windows/i, 'Windows'],
  [/Macintosh|Mac OS/i, 'macOS'],
  [/CrOS/i, 'ChromeOS'],
  [/Linux/i, 'Linux'],
]

/** Strip replacement/control chars and UA boilerplate from a label. */
export function cleanLabel(raw: string): string {
  return raw
    .replace(/[�\u0000-\u001f\u007f]/g, ' ')
    .replace(/Mozilla\/[\d.]+/gi, ' ')
    .replace(/AppleWebKit\/[\d.]+/gi, ' ')
    .replace(/\(KHTML,? like Gecko\)/gi, ' ')
    .replace(/\bVersion\/[\d.]+/gi, ' ')
    .replace(/[()[\];]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function looksLikeUa(s: string): boolean {
  return /Mozilla\/|AppleWebKit|like Gecko|;\s*(Android|Windows|Macintosh|Linux|iPhone)/i.test(s)
}

export interface DeviceLabel { title: string; sub: string }

/** Turn raw authorization fields (sometimes a full UA string, sometimes
    mojibake) into a short human title + sub line, deduped. */
export function prettyDevice(device: string, app: string, platform: string): DeviceLabel {
  const rawAll = `${device} ${app} ${platform}`
  let title = cleanLabel(device)
  if (!title || looksLikeUa(device) || title.length > 42) {
    const browser = BROWSERS.find(([re]) => re.test(rawAll))?.[1]
    const os = OSES.find(([re]) => re.test(rawAll))?.[1]
    title = browser && os ? `${browser} · ${os}` : browser ?? os ?? 'စက်ပစ္စည်း'
  }
  const parts: string[] = []
  for (const raw of [app, platform]) {
    const cleaned = looksLikeUa(raw)
      ? [BROWSERS.find(([re]) => re.test(raw))?.[1], OSES.find(([re]) => re.test(raw))?.[1]]
        .filter(Boolean).join(' · ')
      : cleanLabel(raw)
    if (!cleaned) continue
    // Drop parts already contained in the title or an earlier part.
    const low = cleaned.toLowerCase()
    if (title.toLowerCase().includes(low)) continue
    if (parts.some((p) => p.toLowerCase().includes(low) || low.includes(p.toLowerCase()))) continue
    parts.push(cleaned.length > 48 ? `${cleaned.slice(0, 47)}…` : cleaned)
  }
  return { title, sub: parts.join(' · ') }
}

/** Settings search: every whitespace-separated term must appear in the
    row's title/sub/keywords (was whole-phrase includes, so
    "အမှောင် theme" found nothing). Empty query matches nothing —
    caller shows the full list instead of results. */
export function settingsSearchMatch(haystack: string, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return false
  const hay = haystack.toLowerCase()
  return terms.every((t) => hay.includes(t))
}

/** Inline validation for a public username being set on a chat/channel.
 * Empty is allowed (clears the username -> private). Otherwise Telegram
 * requires 5-32 chars, starting with a letter, letters/digits/underscore
 * only, and not ending with an underscore. Returns a Burmese message or
 * null when valid — previously anything passed to the server and came
 * back as a generic error. */
export function usernameError(name: string): string | null {
  const n = name.trim().replace(/^@/, '')
  if (!n) return null
  if (n.length < 5) return 'Username က အနည်းဆုံး စာလုံး ၅ လုံး ရှိရမယ်။'
  if (n.length > 32) return 'Username က စာလုံး ၃၂ လုံးထက် မကျော်ရဘူး။'
  if (!/^[a-zA-Z]/.test(n)) return 'Username က အင်္ဂလိပ်စာလုံးနဲ့ စရမယ်။'
  if (!/^[a-zA-Z0-9_]+$/.test(n)) return 'Username မှာ အင်္ဂလိပ်စာလုံး၊ ဂဏန်း၊ _ ပဲ သုံးလို့ရမယ်။'
  if (n.endsWith('_')) return 'Username က _ နဲ့ မဆုံးရဘူး။'
  return null
}

/** Stored translate-default language: anything not in the known list
    (corrupt/foreign storage) falls back to Burmese — a junk code left
    no chip lit in Settings, showed raw in the row subtitle, and was
    sent to the server as the translation target. */
export function sanitizeTranslateLang(raw: string | null, codes: string[]): string {
  return raw && codes.includes(raw) ? raw : 'my'
}

export type PrivacyVisibility = 'everyone' | 'contacts' | 'nobody'

/** Base visibility from raw privacy rule names. DisallowContacts alone
    means "everyone except contacts" (was mapped to 'contacts', the exact
    inverse); exception-only lists (e.g. close friends) mean nobody else.
    Empty = unknown, keep the historical contacts default. */
export function privacyBaseVisibility(ruleNames: string[]): PrivacyVisibility {
  for (const n of ruleNames) {
    if (n === 'privacyValueAllowAll') return 'everyone'
    if (n === 'privacyValueAllowContacts') return 'contacts'
    if (n === 'privacyValueDisallowAll') return 'nobody'
    if (n === 'privacyValueDisallowContacts') return 'everyone'
  }
  return ruleNames.length ? 'nobody' : 'contacts'
}

/** Boolean prefs from stored JSON: only a real boolean counts. A stored
    string "false" or other junk is truthy, so spreading raw JSON made
    toggles lie (shown on, behaviour on, user never chose it); anything
    non-boolean falls back to that key's default. Unknown keys dropped. */
export function boolPrefs<T extends object>(raw: unknown, defaults: T): T {
  const out = { ...defaults } as T
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    const v = (raw as Record<string, unknown>)[k as string]
    if (typeof v === 'boolean') (out as Record<string, unknown>)[k as string] = v
  }
  return out
}

/** Privacy rules are evaluated in order, first match wins, so exception
    rules must precede the base rule — base-first silently nullified
    every per-user exception when the base was changed here. */
export function orderPrivacyRules<T>(exceptions: T[], base: T): T[] {
  return [...exceptions, base]
}

/** Per-user privacy exceptions that cannot be sent back because the
    server did not return a usable access hash for them. Changing the
    base rule would silently delete those exceptions, so the caller
    must refuse the change instead of dropping them. */
export function unpreservedPrivacyExceptionUsers(
  groups: number[][],
  resolvable: ReadonlySet<number>,
): number {
  const lost = new Set<number>()
  for (const g of groups) for (const id of g) if (!resolvable.has(id)) lost.add(id)
  return lost.size
}

/** Blocked-list paging offset is in server rows, not displayed rows:
    non-user peers are filtered out of the UI, and unblocking shifts
    the server list up by one. Clamp so it never goes negative. */
export function adjustBlockedOffset(offset: number, delta: number): number {
  return Math.max(0, offset + delta)
}
