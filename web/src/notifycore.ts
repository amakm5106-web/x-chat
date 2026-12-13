// Pure notification-eligibility rules, kept apart from notify.tsx so
// they can be unit-tested without a browser.

export type AlertMode = 'none' | 'silent' | 'full'

/** Whether an incoming message may alert, and how.
 * - muted chat: never (mentions included, as before)
 * - archived chat: mentions/replies only, like Telegram — an archived
 *   chat alerting for every message defeats archiving
 * - silent message: notification may show, but no chime/vibration —
 *   that is what the sender asked for
 * - unknown dialog (first message, not in either loaded list): the
 *   account default mute for its kind decides, not "alert anyway" */
export function alertMode(args: {
  isSilent?: boolean
  isMention?: boolean
  /** Resolved mute of the known dialog row; null when not in any list. */
  dialogMuted: boolean | null
  archived: boolean
  /** Account default mute for this chat kind (unknown dialogs). */
  defaultMuted: boolean
}): AlertMode {
  const muted = args.dialogMuted ?? args.defaultMuted
  if (muted) return 'none'
  if (args.archived && !args.isMention) return 'none'
  return args.isSilent ? 'silent' : 'full'
}

/** Chime/vibration throttle: a burst or reconnect catch-up must not
 * ring once per message. The OS notification still updates via its
 * tag; only the noise is rate-limited. */
export const CHIME_MIN_GAP_MS = 3000
export function chimeAllowed(lastChimeAt: number, now: number): boolean {
  return now - lastChimeAt >= CHIME_MIN_GAP_MS
}

/** Per-chat notify prefs are per account: the same peer id in two
 * accounts must not share a custom sound/preview choice. Legacy
 * unscoped key is only read when the account is unknown, and is
 * removed by cache-clear / account removal paths. */
export function chatNotifyKey(accountId: number | null | undefined): string {
  return accountId ? `xchat-chat-notify:${accountId}` : 'xchat-chat-notify'
}

/** Keys the "clear cache" action must actually remove for its notice
 * (drafts + search history cleared, login/settings/passcode kept) to
 * be true: per-account variants included, not just legacy keys. */
export function clearableLocalKeys(keys: string[]): string[] {
  return keys.filter((k) =>
    k === 'xchat-drafts' || k.startsWith('xchat-drafts-')
    || k === 'xchat-recent-searches' || k.startsWith('xchat-recent-searches:')
    || k.startsWith('xchat-dialog-cache-v1:')
    || k === 'xchat-chat-notify' || k.startsWith('xchat-chat-notify:'))
}

/** Stored notify prefs are untrusted JSON: a string "false" is truthy
 * and would keep alerts/sound on while the toggle looks off (and vice
 * versa). Only real booleans override the defaults. */
export function sanitizeNotifyPrefs<T extends object>(raw: unknown, defaults: T): T {
  const out = { ...defaults } as T
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    const v = (raw as Record<string, unknown>)[k as string]
    if (typeof v === 'boolean') (out as Record<string, unknown>)[k as string] = v
  }
  return out
}

export const CHAT_SOUNDS = ['default', 'soft', 'bright', 'none'] as const
export type ChatSoundName = typeof CHAT_SOUNDS[number]

/** Per-chat prefs from storage: unknown sound names fall back to
 * default, preview is only true/false/null (a junk string used to
 * force previews on). */
export function sanitizeChatNotify(raw: unknown): { sound: ChatSoundName; preview: boolean | null } {
  const c = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {}
  return {
    sound: (CHAT_SOUNDS as readonly unknown[]).includes(c.sound)
      ? c.sound as ChatSoundName : 'default',
    preview: typeof c.preview === 'boolean' ? c.preview : null,
  }
}

/** The per-chat prefs store itself is untrusted JSON too: a corrupt
 * container (null, array, string) made every save throw — or, for an
 * array, silently drop the entry while reporting success — so the
 * toggle could never be saved again. Recover to an empty store. */
export function chatNotifyStore(raw: unknown): Record<string, unknown> {
  return (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown> : {}
}

/** Telegram's "forever" muteUntil. The old now+365d silently
 * unmuted every "အမြဲတမ်း" chat a year later. */
export const FOREVER_MUTE_UNTIL = 2147483647

/** muteUntil for a duration in seconds; null = unmute, a non-finite
 * duration = forever. Finite results are clamped to the forever
 * value so a huge duration cannot overflow the int32 field. */
export function muteUntilValue(seconds: number | null, nowSec: number): number {
  if (seconds === null) return 0
  if (!Number.isFinite(seconds)) return FOREVER_MUTE_UNTIL
  return Math.min(FOREVER_MUTE_UNTIL, Math.floor(nowSec) + Math.max(0, Math.floor(seconds)))
}

/** Does a delete update cover the message a tray notification is
 * showing? Channel/supergroup message ids are only unique inside
 * that channel (the update carries channelId); other chats share
 * the account-wide id sequence (channelId null). Matching on the
 * bare id either way could close another chat's notification. */
export function notificationMatchesDelete(
  shown: { chatId?: number; msgId?: number; isChannel?: boolean },
  deletedIds: ReadonlySet<number>,
  channelId: number | null,
): boolean {
  if (shown.msgId === undefined || !deletedIds.has(shown.msgId)) return false
  return channelId !== null
    ? shown.isChannel === true && shown.chatId === channelId
    : shown.isChannel !== true
}

/** Reconnect catch-up can re-deliver a message that already alerted;
 * the same chat+message must not chime / renotify twice. */
export const ALERT_DEDUPE_MS = 10 * 60 * 1000
export function alertIsDuplicate(
  alerted: ReadonlyMap<string, number>, key: string, now: number,
): boolean {
  const at = alerted.get(key)
  return at !== undefined && now - at < ALERT_DEDUPE_MS
}

/** Whether this alert will actually make noise — the chime throttle
 * must only be consumed then, or a sound-none chat (or sound+vibrate
 * both off) blocks the next chat's chime for the whole window. */
export function alertMakesNoise(args: {
  quiet?: boolean; sound: boolean; vibrate: boolean; chatSound?: string
}): boolean {
  if (args.quiet) return false
  return (args.sound && args.chatSound !== 'none') || args.vibrate
}
