import type { Message, Peer } from './telegram'
import { parseFormatting } from './formatcore.ts'
import type { PollDraft, ContactDraft } from './attach'

export type ThemePref = 'auto' | 'light' | 'dark' | 'schedule'
export type AccentPref = 'slate' | 'graphite' | 'sage' | 'clay' | 'plum' | 'teal'
export type WallpaperPref = 'plain' | 'dots' | 'lines' | 'grid' | 'wash'
export type FontSizePref = 'small' | 'normal' | 'large'
export type BubblePref = 'round' | 'normal' | 'sharp'
export interface Appearance {
  accent: AccentPref; wallpaper: WallpaperPref; fontSize: FontSizePref; bubble: BubblePref
  nightStart: string; nightEnd: string
  /** True once the user picks an accent themselves (vs. the shipped default). */
  accentChosen?: boolean
}
export const DEFAULT_APPEARANCE: Appearance = {
  accent: 'graphite', wallpaper: 'plain', fontSize: 'normal', bubble: 'normal',
  nightStart: '19:00', nightEnd: '07:00',
}
/**
 * Merge stored appearance over defaults. The old shipped default accent was
 * slate (blue) and got persisted for everyone who opened the app, so a stored
 * slate with no explicit pick is the old default, not a choice: migrate it to
 * the neutral graphite default. An explicit slate pick (accentChosen) stays.
 */
const ACCENTS: AccentPref[] = ['slate', 'graphite', 'sage', 'clay', 'plum', 'teal']
const WALLPAPERS: WallpaperPref[] = ['plain', 'dots', 'lines', 'grid', 'wash']
const FONT_SIZES: FontSizePref[] = ['small', 'normal', 'large']
const BUBBLES: BubblePref[] = ['round', 'normal', 'sharp']
const THEME_PREFS: ThemePref[] = ['auto', 'light', 'dark', 'schedule']

/** Stored theme is untrusted (old builds / hand-edited storage): a junk
 *  value cast to ThemePref matched no segmented button and silently
 *  behaved as light forever. Only a real pref survives. */
export function sanitizeThemePref(raw: unknown): ThemePref {
  return THEME_PREFS.includes(raw as ThemePref) ? (raw as ThemePref) : 'auto'
}

function validNightTime(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback
  const m = /^(\d{2}):(\d{2})$/.exec(v)
  if (!m) return fallback
  const h = Number(m[1]); const min = Number(m[2])
  return h <= 23 && min <= 59 ? v : fallback
}

export function migrateAppearance(stored: unknown): Appearance {
  // Stored JSON is untrusted: spreading it raw let junk enum values reach
  // dataset.accent/wallpaper (no CSS rule matched, no picker button lit)
  // and junk night times break the schedule theme. Keep only valid fields.
  const s = (stored && typeof stored === 'object' && !Array.isArray(stored))
    ? stored as Partial<Record<keyof Appearance, unknown>> : {}
  const pick = <T extends string>(v: unknown, allowed: T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback
  const merged: Appearance = {
    accent: pick(s.accent, ACCENTS, DEFAULT_APPEARANCE.accent),
    wallpaper: pick(s.wallpaper, WALLPAPERS, DEFAULT_APPEARANCE.wallpaper),
    fontSize: pick(s.fontSize, FONT_SIZES, DEFAULT_APPEARANCE.fontSize),
    bubble: pick(s.bubble, BUBBLES, DEFAULT_APPEARANCE.bubble),
    nightStart: validNightTime(s.nightStart, DEFAULT_APPEARANCE.nightStart),
    nightEnd: validNightTime(s.nightEnd, DEFAULT_APPEARANCE.nightEnd),
  }
  if (s.accentChosen === true) merged.accentChosen = true
  if (merged.accent === 'slate' && !merged.accentChosen) merged.accent = 'graphite'
  return merged
}

import { isSameDay } from './datecore.ts'

export { dateSeparatorLabel, formatYangon, isSameDay } from './datecore.ts'

export type Phase = 'setup' | 'checking' | 'phone' | 'qr' | 'code' | 'password' | 'entering' | 'main'
export type Folder = 'all' | 'personal' | 'groups' | 'channels' | 'unread' | 'archived' | `custom:${number}`

export interface DialogItem {
  peer: Peer
  peerId: number
  name: string
  username: string | null
  unread: number
  pinned: boolean
  muted: boolean
  /** per-chat mute setting; null = follows the account default for its kind */
  muteExplicit: boolean | null
  archived: boolean
  manuallyUnread: boolean
  mentions: number
  kind: 'personal' | 'group' | 'channel'
  lastReadOut: number
  lastReadIn: number
  lastMessage: Message | null
}

/**
 * Personal tab = real people only (Telegram's own definition): bots and
 * the 777000 service chat are user peers too, so kind alone mixes them in.
 * Saved Messages (self, not a bot) stays.
 */
export function isPersonalDialog(
  d: Pick<DialogItem, 'kind' | 'peerId' | 'peer'>,
): boolean {
  if (d.kind !== 'personal' || d.peerId === 777000) return false
  return !(d.peer.type === 'user' && d.peer.isBot)
}

export interface UiMsg {
  key: string
  msg: Message | null
  text: string
  date: Date
  status?: 'sending' | 'failed'
  replyToId?: number
  replyText?: string
  replyName?: string
  mediaName?: string
  mediaUrl?: string
  mediaKind?: 'photo' | 'video' | 'file' | 'voice' | 'videonote'
  file?: File
  error?: string
  /** waiting for the connection; auto-retried when it comes back */
  queued?: boolean
  autoRetries?: number
  /** chat this optimistic message belongs to (for auto-retry) */
  peerId?: number
  progress?: number
  duration?: number
  waveform?: number[]
  isVoice?: boolean
  isMp4?: boolean
  thumbFile?: File
  width?: number
  height?: number
  rawText?: string
  noLinkPreview?: boolean
  effectId?: Message['effectId']
  effectEmoji?: string
  mediaSpoiler?: boolean
  mediaTtl?: number
  special?: { kind: 'poll'; draft: PollDraft }
    | { kind: 'contact'; draft: ContactDraft }
    | { kind: 'geo'; lat: number; lng: number; accuracy?: number; liveMinutes: number }
}


/** Display name+text for a reply quote block.
 *  Same-chat replies carry NO quoteText/sender in mtcute (only explicit
 *  quotes and cross-chat replies do), so the original message must be
 *  resolved from the loaded history / a fetch — otherwise every reply
 *  showed the generic placeholder (bug #11). */
export function quoteDisplay(args: {
  quoteText?: string | null
  senderName?: string | null
  originalName?: string | null
  originalText?: string | null
  originalMissing?: boolean
  fallbackName?: string | null
}): { name: string; text: string } {
  const name = [args.senderName, args.originalName, args.fallbackName].find((n) => n?.trim())?.trim() ?? ''
  const quoted = (args.quoteText || '').trim()
  if (quoted) return { name, text: quoted }
  const original = (args.originalText || '').trim()
  if (original) return { name, text: original }
  if (args.originalMissing) return { name, text: 'ဖျက်ထားတဲ့ မက်ဆေ့ချ်' }
  return { name, text: 'ပြန်ဖြေထားတဲ့ မက်ဆေ့ချ်' }
}

/** True when cur visually continues prev's bubble group (same sender, close in time). */
export function groupedWithPrev(prev: UiMsg | undefined, cur: UiMsg): boolean {
  if (!prev || prev.msg?.isService || cur.msg?.isService) return false
  if (prev.status === 'failed') return false
  const prevOut = prev.msg ? prev.msg.isOutgoing : true
  const curOut = cur.msg ? cur.msg.isOutgoing : true
  if (prevOut !== curOut) return false
  if (!prevOut && prev.msg && cur.msg && prev.msg.sender.id !== cur.msg.sender.id) return false
  const gap = cur.date.getTime() - prev.date.getTime()
  return gap >= 0 && gap <= 5 * 60 * 1000 && isSameDay(prev.date, cur.date)
}

export const toUi = (msg: Message): UiMsg => ({
  key: `m${msg.chat.id}:${msg.id}`,
  msg,
  text: msg.text ?? '',
  date: msg.date,
})

export class AuthTimeoutError extends Error {
  constructor() {
    super('AUTH_TIMEOUT')
    this.name = 'AuthTimeoutError'
  }
}
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))


export async function callWithTimeout<T>(
  controller: AbortController,
  ms: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, ms)
  try {
    return await fn(controller.signal)
  } catch (e) {
    if (timedOut) throw new AuthTimeoutError()
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Contacts list: drop duplicate ids, sort by name (Burmese-aware). */
export function prepareContacts<T extends { id: number; displayName: string }>(list: T[]): T[] {
  const seen = new Set<number>()
  return list
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'my'))
}

/** Window a long list so only `count` rows render at once (900-contact fix). */
export function windowList<T>(list: T[], count: number): { visible: T[]; hasMore: boolean; remaining: number } {
  const n = Math.max(0, Math.min(count, list.length))
  return { visible: list.slice(0, n), hasMore: n < list.length, remaining: list.length - n }
}
export const CONTACT_PAGE = 60

/** Member count for peer info/header: FullChat.membersCount is 0 for basic
 * groups (chatFull has no participantsCount), so never let a 0/empty full
 * value overwrite a real count from the peer itself. */
export function resolveMemberCount(full: number | null | undefined, peer: number | null | undefined): number | null {
  if (full != null && full > 0) return full
  if (peer != null && peer > 0) return peer
  return null
}

/** Who may change a chat's auto-delete timer: private chats and basic
 * groups any participant; supergroups/channels admins/creator only. */
export function canChangeAutoDelete(peer: { type: string; chatType?: string; isAdmin?: boolean; isCreator?: boolean }): boolean {
  if (peer.type === 'user') return true
  if (peer.chatType === 'group') return true
  return !!(peer.isAdmin || peer.isCreator)
}

/** Burmese text for a getUserMedia failure, by DOMException name. Every
 * failure used to say "Allow the microphone in browser settings", which is
 * wrong advice when there is no mic or another app holds it. */
export function mediaPermissionError(kind: 'mic' | 'camera-mic', name: string | null | undefined): string {
  const device = kind === 'mic' ? 'မိုက်ခရိုဖုန်း' : 'ကင်မရာ/မိုက်ခရိုဖုန်း'
  const setting = kind === 'mic' ? 'Microphone' : 'Camera နဲ့ Microphone'
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return `${device} သုံးခွင့် မရဘူး။ ဖုန်း Settings > Apps > X Chat > Permissions မှာ ${setting} ကို Allow လုပ်ပြီး ပြန်နှိပ်ပါ။`
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return `${device} ရှာမတွေ့ဘူး။ ${kind === 'mic' ? 'မိုက်' : 'ကင်မရာနဲ့ မိုက်'}ရှိတဲ့ စက်နဲ့ စမ်းကြည့်ပါ။`
  if (name === 'NotReadableError' || name === 'AbortError')
    return `${device}ကို တခြား app က သုံးနေပုံရတယ်။ အဲဒီ app ပိတ်ပြီး ပြန်စမ်းပါ။`
  return kind === 'mic'
    ? 'အသံဖမ်းလို့ မရဘူး။ ခဏနေမှ ပြန်စမ်းကြည့်ပါ။'
    : 'ဗီဒီယို ဖမ်းလို့ မရဘူး။ ခဏနေမှ ပြန်စမ်းကြည့်ပါ။'
}

/**
 * mtcute connection states: 'offline' | 'connecting' | 'updating' |
 * 'connected'. 'updating' (catching up on missed updates) is a healthy,
 * usable connection — treating it as "connecting" made the pill and the
 * header status flap on every reconnect catch-up, and blocked the
 * offline-queue flush. Only offline/connecting count as down.
 */
export function isConnDown(state: string): boolean {
  return state === 'offline' || state === 'connecting'
}

/** Burmese pill text for a down state; null when the pill stays hidden. */
export function connPillLabel(state: string): string | null {
  if (state === 'offline') return 'အင်တာနက် မရှိဘူး — ပြန်ချိတ်ဖို့ စောင့်နေတယ်'
  if (state === 'connecting') return 'ချိတ်ဆက်နေတယ်…'
  return null
}

/**
 * What a failed session check on reload should do. A transient failure
 * (slow network, timeout) must NOT dump a signed-in user on the phone
 * login form: retry a few times, then stay on the splash with a manual
 * retry. Only a truly dead session goes to phone login.
 */
export function sessionCheckAction(
  kind: 'password' | 'unauthorized' | 'transient',
  failures: number,
): 'password' | 'phone' | 'retry' | 'wait-retry' {
  if (kind === 'password') return 'password'
  if (kind === 'unauthorized') return 'phone'
  return failures < 3 ? 'retry' : 'wait-retry'
}

/** Chat toast lifetime: errors carry instructions (e.g. mic permission),
 * so they stay readable longer than a plain notice. */
export function toastDismissMs(isError: boolean): number {
  return isError ? 6000 : 5000
}

/** Keyboard seek target for the voice waveform slider, clamped to the clip. */
export function seekTime(current: number, delta: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return Math.min(duration, Math.max(0, (Number.isFinite(current) ? current : 0) + delta))
}

/** Burmese chat-list/header label for a typing status. Cancel/seen/draft-stop
 * clear the indicator (null) instead of showing "typing" for 6 more seconds;
 * recording/uploading actions name themselves instead of "စာရိုက်နေတယ်".
 * In a group the typist's name leads; in a private chat it is the peer. */
export function typingLabel(status: string, name?: string | null, isGroup?: boolean): string | null {
  const action = status === 'typing' ? 'စာရိုက်နေတယ်…'
    : status === 'record_voice' ? 'အသံ သွင်းနေတယ်…'
    : status === 'upload_voice' ? 'အသံ ပို့နေတယ်…'
    : status === 'record_video' || status === 'record_round' ? 'ဗီဒီယို ရိုက်နေတယ်…'
    : status === 'upload_video' || status === 'upload_round' ? 'ဗီဒီယို ပို့နေတယ်…'
    : status === 'upload_photo' ? 'ဓာတ်ပုံ ပို့နေတယ်…'
    : status === 'upload_document' ? 'ဖိုင် ပို့နေတယ်…'
    : status === 'sticker' ? 'စတစ်ကာ ရွေးနေတယ်…'
    : status === 'geo' ? 'တည်နေရာ ပို့နေတယ်…'
    : status === 'contact' ? 'အဆက်အသွယ် ပို့နေတယ်…'
    : status === 'game' ? 'ဂိမ်း ကစားနေတယ်…'
    : null
  if (!action) return null
  const who = isGroup ? name?.trim() : ''
  return who ? `${who} ${action}` : action
}

/** Sender prefix for a chat-list preview: own messages "ကိုယ်:", group
 * messages name the sender (otherwise every group preview is anonymous),
 * private/channel previews need none. */
export function previewSenderPrefix(args: {
  kind: 'personal' | 'group' | 'channel'
  isOutgoing?: boolean
  senderName?: string | null
  senderId?: number | null
  peerId: number
}): string {
  if (args.isOutgoing) return 'ကိုယ်: '
  if (args.kind !== 'group') return ''
  const name = args.senderName?.trim()
  if (!name || args.senderId == null || args.senderId === args.peerId) return ''
  return `${name}: `
}

/** Draft shown in the chat list, or null when it is only whitespace (a
 * blank draft used to hide the real last message behind "မပို့ရသေး: "). */
export function draftPreview(draft: string | undefined | null): string | null {
  if (!draft) return null
  const flat = draft.replace(/\s+/g, ' ').trim()
  return flat || null
}

/** Drafts persist per account SLOT, but a slot can change hands
 * (logout, or session expiry, then a different user signs in without a
 * page reload). The stored blob therefore carries its owner's id and
 * is only handed back to that same account; anyone else starts empty
 * instead of seeing the previous user's draft previews/composer text
 * on chats that happen to share a peer id. Legacy blobs (a bare
 * peerId->text record, written before owners were recorded) are
 * adopted by the first account that reads them. */
export function parseStoredDrafts(raw: string | null, accountId: number): Record<number, string> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const obj = parsed as Record<string, unknown>
    if ('owner' in obj || 'drafts' in obj) {
      if (obj.owner !== accountId || !obj.drafts || typeof obj.drafts !== 'object') return {}
      return sanitizeDrafts(obj.drafts as Record<string, unknown>)
    }
    return sanitizeDrafts(obj)
  } catch { return {} }
}

function sanitizeDrafts(obj: Record<string, unknown>): Record<number, string> {
  const out: Record<number, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const id = Number(k)
    if (Number.isFinite(id) && typeof v === 'string' && v) out[id] = v
  }
  return out
}

export function serializeDrafts(drafts: Record<number, string>, accountId: number): string {
  return JSON.stringify({ owner: accountId, drafts })
}

/** Where a chat row goes after a realtime message bumps it. Unpinned
 * rows rise to the top of the unpinned section; pinned rows keep
 * their pinned-section position (pin order is the user's, a new
 * message used to yank the row above every other pinned chat). */
export function placeBumpedRow<T extends { peerId: number; pinned: boolean }>(
  list: T[], item: T, originalIdx: number,
): T[] {
  if (item.pinned) {
    const next = [...list]
    next[Math.min(originalIdx, next.length - 1)] = item
    return next
  }
  const rest = list.filter((d) => d.peerId !== item.peerId)
  const firstUnpinned = rest.findIndex((d) => !d.pinned)
  if (firstUnpinned === -1) return [...rest, item]
  return [...rest.slice(0, firstUnpinned), item, ...rest.slice(firstUnpinned)]
}

export const DIALOG_PAGE = 100

/** Append a fetched dialog page, dropping peers already listed (pinned
 * rows repeat across pages and realtime bumps reorder the head). */
export function mergeDialogPage<T extends { peerId: number }>(
  existing: T[], page: T[],
): { merged: T[]; added: number } {
  const seen = new Set(existing.map((d) => d.peerId))
  const fresh = page.filter((d) => !seen.has(d.peerId))
  return { merged: fresh.length ? [...existing, ...fresh] : existing, added: fresh.length }
}

/** Another page may exist only when this one came back full and actually
 * added rows — a page of pure duplicates would loop forever. */
export function dialogPageHasMore(pageLength: number, added: number, pageSize = DIALOG_PAGE): boolean {
  return pageLength >= pageSize && added > 0
}

type DialogRowLike = {
  peerId: number
  pinned: boolean
  lastMessage?: { id: number; date: Date } | null
}
const rowTime = (d: DialogRowLike) => d.lastMessage?.date.getTime() ?? 0

/** Insert a row into a dialog list in list order (pinned section first,
 * then last-message date), replacing any row for the same peer. Used
 * when a chat moves between main/archived locally: wiping the archived
 * list (or refetching the main first page) made other rows vanish and
 * shrank a scrolled, paged-in list back to 40. */
/** Swipe/menu toggle for a row: keyed on the ROW's archived state, not
 * the open folder. Unread/custom folders merge archived rows in, and
 * keying on the folder offered "archive" (a server no-op/error) for an
 * already-archived chat with no way to unarchive it from there. */
export function archiveToggleAction(archived: boolean): 'archive' | 'unarchive' {
  return archived ? 'unarchive' : 'archive'
}

/** Read/unread toggle: a manually-unread row (unread count 0) must
 * offer mark-read — the context menu keyed on the count alone and
 * offered mark-unread again, stranding the dot. */
export function readToggleAction(unread: number, manuallyUnread: boolean): 'read' | 'unread' {
  return unread > 0 || manuallyUnread ? 'read' : 'unread'
}

/** Order for a list merged from main + archived (unread/custom
 * folders): main pinned rows keep their pinned-section order first,
 * everything else by last-message date. Concatenating the two lists
 * dumped every archived row below all main rows however new it was.
 * Archived pinned rows pin only inside the archive, so they sort by
 * date here. Stable: equal dates keep incoming order. */
export function sortMergedDialogs<T extends DialogRowLike & { archived?: boolean }>(list: T[]): T[] {
  return list
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const pa = a.row.pinned && !a.row.archived ? 0 : 1
      const pb = b.row.pinned && !b.row.archived ? 0 : 1
      if (pa !== pb) return pa - pb
      if (pa === 0) return a.i - b.i
      return rowTime(b.row) - rowTime(a.row) || a.i - b.i
    })
    .map(({ row }) => row)
}

export function insertDialogRow<T extends DialogRowLike>(list: T[], row: T): T[] {
  const rest = list.filter((d) => d.peerId !== row.peerId)
  const t = rowTime(row)
  const at = rest.findIndex((d) => row.pinned
    ? !d.pinned
    : !d.pinned && rowTime(d) <= t)
  if (at === -1) return [...rest, row]
  return [...rest.slice(0, at), row, ...rest.slice(at)]
}

/** Merge a refreshed first page onto the list as it stands NOW.
 * Replacing wholesale lost two things: (1) realtime bumps that landed
 * while the fetch was in flight (the snapshot predates them, so unread
 * counts/previews reverted), and (2) every page scrolled in beyond the
 * first 40. Fresh rows win, except a local row whose last message is
 * newer than the fetched copy; local-only rows survive when they
 * arrived during the fetch or sit in the tail beyond a full first
 * page. A local-only row inside the fetched range is gone server-side
 * (archived/deleted elsewhere) and drops. */
export function mergeDialogRefresh<T extends DialogRowLike>(
  latest: T[], fresh: T[], fetchStartedAtMs: number, pageSize = 40,
): { merged: T[]; keptTail: boolean } {
  const local = new Map(latest.map((d) => [d.peerId, d]))
  const freshIds = new Set(fresh.map((d) => d.peerId))
  const bumped: T[] = []
  const head = fresh.flatMap((f) => {
    const l = local.get(f.peerId)
    if (!l) return [f]
    const newer = rowTime(l) > rowTime(f)
      || (rowTime(l) === rowTime(f) && (l.lastMessage?.id ?? 0) > (f.lastMessage?.id ?? 0))
    if (!newer) return [f]
    // A pinned row keeps its pinned-section slot; only content is newer.
    if (f.pinned) return [l]
    bumped.push(l)
    return []
  })
  const oldestFresh = fresh.length ? Math.min(...fresh.map(rowTime)) : 0
  const isTail = (d: T) => !d.pinned && fresh.length >= pageSize && rowTime(d) < oldestFresh
  const extras = latest.filter((d) => !freshIds.has(d.peerId)
    && (rowTime(d) >= fetchStartedAtMs || isTail(d)))
  // Server order stands for the fetched head (it accounts for drafts,
  // which last-message dates alone would misplace); rows that moved
  // during the fetch re-enter by date.
  let merged = [...head, ...extras.filter((d) => d.pinned)]
  for (const row of [...bumped, ...extras.filter((d) => !d.pinned)]) {
    merged = insertDialogRow(merged, row)
  }
  return { merged, keptTail: extras.some(isTail) }
}

/** Seconds until slow mode allows the next message (0 = can send now).
 * The old pill showed a static clock time and never counted down or
 * cleared, and the composer still let the send through to a server
 * SLOWMODE_WAIT failure. */
export function slowmodeRemainingSec(next: Date | null | undefined, nowMs: number): number {
  if (!next) return 0
  return Math.max(0, Math.ceil((next.getTime() - nowMs) / 1000))
}

/** Burmese slow-mode countdown, e.g. "နောက်တစ်ခု ပို့ဖို့ 1 မိနစ် 5 စက္ကန့်
 * စောင့်ရမယ်" (digits stay Latin, matching the app's other counters). */
export function slowmodeLabel(sec: number): string {
  if (sec <= 0) return ''
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const parts = [
    h ? `${h} နာရီ` : '',
    m ? `${m} မိနစ်` : '',
    s || (!h && !m) ? `${s} စက္ကန့်` : '',
  ].filter(Boolean).join(' ')
  return `နောက်တစ်ခု ပို့ဖို့ ${parts} စောင့်ရမယ်`
}

/** Length the send path actually checks: the trimmed text. The counter
 * used the raw draft, so padding spaces showed "over" for a message
 * that would send fine (and vice versa at the edge). */
export function messageLength(text: string): number {
  /* Formatting marks are not sent characters: a 4090-char message
     wrapped in **…** was rejected as over the 4096 limit. */
  return parseFormatting(text.trim()).text.length
}
export const MESSAGE_LIMIT = 4096

/** A typing action we sent should be cancelled when the draft is
 * cleared, becomes a bot command, or the message is sent — otherwise
 * the other side sees "စာရိုက်နေတယ်…" for seconds after we stopped. */
export function shouldCancelTyping(args: {
  sentPeerId: number
  peerId: number
  text: string
}): boolean {
  if (args.sentPeerId !== args.peerId || args.sentPeerId === 0) return false
  const t = args.text.trim()
  return !t || t.startsWith('/')
}

/** Display box for photo/video media, fitted into maxW x maxH keeping
 * aspect. Placeholder and loaded media share this box so the bubble
 * does not resize (and history does not jump) when the file arrives.
 * Extreme panoramas/tall shots are clamped (min height/width) and
 * cropped with object-fit: cover instead of becoming slivers.
 * Null on missing/invalid dimensions — caller falls back to CSS. */
export function mediaBox(
  w: number | null | undefined,
  h: number | null | undefined,
  maxW = 320,
  maxH = 420,
): { width: number; height: number } | null {
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null
  const scale = Math.min(maxW / w, maxH / h, 1)
  const width = Math.max(110, Math.round(w * scale))
  const height = Math.max(90, Math.round(h * scale))
  return { width: Math.min(width, maxW), height: Math.min(height, maxH) }
}

/** m:ss, or h:mm:ss past an hour (long videos/voice showed "90:00"). */
export function formatDuration(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}


/** Reorder after pin/unpin. Pinning only flipped the flag, so a chat
 * pinned from deep in the list stayed buried until reload (and an
 * unpinned chat kept sitting at the top). New pin goes to the top of
 * the pinned section; unpin drops back among unpinned rows by
 * last-message date. */
export function reorderAfterPin<T extends { peerId: number; pinned: boolean; lastMessage?: { date: Date } | null }>(
  list: T[], peerId: number, pinned: boolean,
): T[] {
  const idx = list.findIndex((d) => d.peerId === peerId)
  if (idx === -1) return list
  const item = { ...list[idx], pinned }
  const rest = [...list.slice(0, idx), ...list.slice(idx + 1)]
  if (pinned) return [item, ...rest]
  const t = item.lastMessage?.date.getTime() ?? 0
  const at = rest.findIndex((d) => !d.pinned && (d.lastMessage?.date.getTime() ?? 0) <= t)
  if (at === -1) return [...rest, item]
  return [...rest.slice(0, at), item, ...rest.slice(at)]
}

/** Where a swipe settles. Velocity alone used to open the opposite
 * side: flicking right to close trailing actions (dx still negative)
 * jumped to the leading actions instead of closing. A flick only
 * opens a side when the row is already displaced toward it. */
export function swipeSettle(
  v: number, velocity: number, leadW: number, trailW: number, rowWidth: number,
): 'full-leading' | 'full-trailing' | 'leading' | 'trailing' | 'closed' {
  const width = rowWidth > 0 ? rowWidth : 320
  if (v < -width * 0.55) return 'full-trailing'
  if (v > width * 0.55) return 'full-leading'
  if (trailW && (v < -trailW * 0.45 || (v < -12 && velocity < -0.55))) return 'trailing'
  if (leadW && (v > leadW * 0.45 || (v > 12 && velocity > 0.55))) return 'leading'
  return 'closed'
}
