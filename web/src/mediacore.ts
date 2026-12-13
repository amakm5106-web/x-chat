/* Pure helpers for message-media caching (kept mtcute-free so they can
   be unit-tested without the client). */

/**
 * Cache key for a downloaded message-media blob. The account id is part
 * of the key: chat/message ids repeat across accounts, so without it an
 * account switch could serve the previous account's photo/video/voice
 * for the same chat+message id (the cache is module-level and survives
 * the switch). `variant` distinguishes the full file ('low' for the
 * reduced-quality photo) from the placeholder thumbnail ('thumb').
 */
export function mediaCacheKey(
  accountId: number | null,
  chatId: number,
  msgId: number,
  identity?: string,
  variant?: 'low' | 'thumb',
): string {
  /* The file identity is part of the key too: editing a message can
     replace its photo/video/document in place (same chat+message id),
     and a download of the old file finishing after the edit used to
     cache the old bytes under the message key, so every remount
     served the replaced media. */
  const base = `${accountId ?? 'none'}:${chatId}:${msgId}:${identity ?? 'none'}`
  return variant ? `${base}:${variant}` : base
}

/** Stable identity of the file behind a message's media, for cache
    keys and React keys. Reads mtcute's uniqueFileId/fileId/id
    defensively (getters can throw for odd file locations); webpage
    previews identify by their preview photo, else the preview URL.
    Media with no file (location/contact/poll) identifies by type. */
export function mediaIdentity(media: unknown): string {
  if (!media || typeof media !== 'object') return 'none'
  const m = media as Record<string, unknown>
  const type = typeof m.type === 'string' ? m.type : 'media'
  try {
    for (const field of ['uniqueFileId', 'fileId', 'id']) {
      const v = m[field]
      if (typeof v === 'string' && v) return `${type}:${v}`
      if (typeof v === 'number' && Number.isFinite(v)) return `${type}:${v}`
      if (typeof v === 'bigint') return `${type}:${v}`
      if (v && typeof v === 'object' && typeof (v as { toString?: unknown }).toString === 'function') {
        const text = String(v)
        if (text && text !== '[object Object]') return `${type}:${text}`
      }
    }
    const preview = m.preview as Record<string, unknown> | undefined
    if (preview && typeof preview === 'object') {
      if (preview.photo) return `${type}:${mediaIdentity(preview.photo)}`
      if (typeof preview.url === 'string' && preview.url) return `${type}:${preview.url}`
    }
  } catch { /* fall through to type-only */ }
  return type
}

/** Which cache variant a download of this media lands in. The bubble's
 *  initial cache lookup must use the same variant as the download:
 *  it used to look up the full-file key while low-quality photos were
 *  stored under ':low', so every remount missed the cache and
 *  re-downloaded the photo. */
export function mediaDownloadVariant(
  mediaType: string | undefined,
  lowImageQuality: boolean,
): 'low' | undefined {
  return mediaType === 'photo' && lowImageQuality ? 'low' : undefined
}

/* Single-playback arbiter: starting a voice note / music file / video
   pauses whichever other media was playing (they used to all play at
   once, overlapping). Muted GIF animations never claim playback. */
export interface PlaybackArbiter {
  claim: (token: object, pause: () => void) => void
  release: (token: object) => void
}
export function createPlaybackArbiter(): PlaybackArbiter {
  let current: { token: object; pause: () => void } | null = null
  return {
    claim(token, pause) {
      if (current && current.token !== token) {
        try { current.pause() } catch { /* element already gone */ }
      }
      current = { token, pause }
    },
    release(token) {
      if (current?.token === token) current = null
    },
  }
}
export const playbackArbiter = createPlaybackArbiter()

/* Pin registry for cached blob URLs. LRU eviction used to revoke URLs
   still mounted in bubbles (auto-download scrolling a long media chat
   evicted earlier bubbles: broken images, playing voice/video died,
   the open photo viewer's URL could be revoked). Mounted consumers pin
   their URL; eviction skips pinned entries and the cache may exceed
   its cap while many are on screen rather than breaking them.
   `retire` marks a replaced URL: revoke now if unpinned, else when the
   last pin is released (unpin then returns true = revoke it). */
export interface PinRegistry {
  pin: (url: string) => void
  /** Returns true when the caller should revoke the URL now. */
  unpin: (url: string) => boolean
  isPinned: (url: string) => boolean
  /** Returns true when the caller should revoke the URL now. */
  retire: (url: string) => boolean
}
export function createPinRegistry(): PinRegistry {
  const counts = new Map<string, number>()
  const retired = new Set<string>()
  return {
    pin(url) { counts.set(url, (counts.get(url) ?? 0) + 1) },
    unpin(url) {
      const n = (counts.get(url) ?? 0) - 1
      if (n > 0) { counts.set(url, n); return false }
      counts.delete(url)
      if (retired.delete(url)) return true
      return false
    },
    isPinned(url) { return (counts.get(url) ?? 0) > 0 },
    retire(url) {
      if ((counts.get(url) ?? 0) > 0) { retired.add(url); return false }
      return true
    },
  }
}

/** Evict oldest unpinned entries until the map is within `cap`
 *  (pinned entries are skipped, so the map may stay over cap while
 *  they are on screen). Returns evicted values for revocation. */
export function evictOverflow<K>(
  map: Map<K, string>, cap: number, isPinned: (url: string) => boolean,
): string[] {
  const evicted: string[] = []
  for (const [key, value] of map) {
    if (map.size <= cap) break
    if (isPinned(value)) continue
    map.delete(key)
    evicted.push(value)
  }
  return evicted
}

/* Auto-download policy. Private chats keep the long-standing photo/
   video prefs; group/channel media defaults OFF (user order
   2026-12-13) so opening a busy group/channel does not pull every
   photo/video — tap to download. Separate group prefs let the user
   opt back in; stored prefs from before this split have no group
   fields, so boolPrefs fills the OFF defaults while preserving the
   existing private-chat choices. Stickers follow the photo pref
   scope (they auto-loaded everywhere before). Documents/voice/audio
   were always tap-to-download. Self-destructing (ttl) media and
   round videos never auto-download. */
export interface AutoDownloadPolicyPrefs {
  photo: boolean
  video: boolean
  groupPhoto: boolean
  groupVideo: boolean
}
export function shouldAutoDownloadMedia(args: {
  /** mtcute peer type of msg.chat: 'user' = private, 'chat' = group/channel */
  chatPeerType: string | undefined
  mediaType: string | undefined
  ttlSeconds?: number | null
  isRound?: boolean
  prefs: AutoDownloadPolicyPrefs
}): boolean {
  if (!args.mediaType || args.ttlSeconds) return false
  const group = args.chatPeerType === 'chat'
  if (args.mediaType === 'photo' || args.mediaType === 'sticker') {
    return group ? args.prefs.groupPhoto : args.prefs.photo
  }
  if (args.mediaType === 'video' && !args.isRound) {
    return group ? args.prefs.groupVideo : args.prefs.video
  }
  return false
}

/** Poster thumbnails are downloads too: in a group/channel with
    auto-download off, fetching the poster would defeat the setting,
    so the placeholder stays blank until the user taps. Webpage
    preview images follow the photo scope. */
export function shouldFetchPoster(args: {
  chatPeerType: string | undefined
  mediaType: string | undefined
  prefs: AutoDownloadPolicyPrefs
}): boolean {
  if (args.chatPeerType !== 'chat') return true
  if (args.mediaType === 'video') return args.prefs.groupVideo
  return args.prefs.groupPhoto
}

/* Self-destructing media (view-once / timed). It must never enter the
   shared blob cache: a cached view-once photo reappeared on remount
   (scroll away and back, reopen the chat) with no tap, defeating the
   sender's view-once, and could be opened in the viewer repeatedly.
   Timed media expires ttlSeconds after it is shown. */
export const VIEW_ONCE_TTL_SECONDS = 2147483647
export function isTtlMedia(
  mediaType: string | undefined, ttlSeconds?: number | null,
): boolean {
  return (mediaType === 'photo' || mediaType === 'video')
    && typeof ttlSeconds === 'number' && ttlSeconds > 0
}
/** Milliseconds until timed media must disappear, or null for
    view-once (ends when the viewer leaves) / non-ttl media. */
export function ttlExpiryMs(
  mediaType: string | undefined, ttlSeconds?: number | null,
): number | null {
  if (!isTtlMedia(mediaType, ttlSeconds)) return null
  if (ttlSeconds === VIEW_ONCE_TTL_SECONDS) return null
  return (ttlSeconds as number) * 1000
}

/** Animated media (GIFs, video stickers) honours both power prefs:
    video stickers used to autoplay-loop even with "no autoplay" /
    "reduce animations" on, and GIFs ignored reduce-animations. */
export function shouldAutoplayAnimation(prefs: {
  noAutoplay: boolean
  reduceAnimations: boolean
}): boolean {
  return !prefs.noAutoplay && !prefs.reduceAnimations
}
