import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { errorToBurmese, mediaLabel, type Message, type TgClient } from './telegram'
import { RoundVideoPlayer } from './videonote'
import { loadAutoDownload, loadPowerPrefs } from './power'
import { formatBytes, startTrackedDownload } from './downloads'
import { VoiceTranscript } from './transcribe'
import { formatDuration, mediaBox, seekTime } from './appcore'
import { effectiveDuration, barHeightPx, transcriptCacheKey } from './voicecore'
import { lruGet, pickThumbIndex } from './storycore'
import {
  createPinRegistry, evictOverflow, isTtlMedia, mediaCacheKey, mediaDownloadVariant, mediaIdentity,
  playbackArbiter, shouldAutoDownloadMedia, shouldAutoplayAnimation, shouldFetchPoster,
  ttlExpiryMs,
} from './mediacore'
import { linkPreviewModel, safeHttpUrl } from './bubblecore'
import { entityTree, splitAutolinks, type RichNode } from './richcore'
import { deepLinkPath, isTgLink, rewriteTgLinksInText, xMeDisplay } from './linkcore'

export { parseFormatting } from './formatcore'

/* ---------------- icons (thin line SVG) ---------------- */
const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconSearch = () => (<svg {...ip}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>)
export const IconBack = () => (<svg {...ip}><path d="m15 6-6 6 6 6" /></svg>)
export const IconSend = () => (<svg {...ip}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></svg>)
export const IconAttach = () => (<svg {...ip}><path d="m21.4 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>)
export const IconRefresh = () => (<svg {...ip}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>)
export const IconQr = () => (<svg {...ip}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3Z" /><path d="M21 14v.01" /><path d="M14 21v.01" /><path d="M18 18h3v3h-3Z" /></svg>)
export const IconLock = () => (<svg {...ip}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>)
export const IconPin = ({ size = 14 }: { size?: number }) => (<svg {...ip} width={size} height={size}><path d="M12 17v5" /><path d="M9 3h6l-1 7 3 3H7l3-3Z" /></svg>)
export const IconFile = () => (<svg {...ip}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /></svg>)
export const IconDownload = () => (<svg {...ip} width={16} height={16}><path d="M12 3v12" /><path d="m7 11 5 5 5-5" /><path d="M4 21h16" /></svg>)
export const IconPlus = () => (<svg {...ip}><path d="M12 5v14M5 12h14" /></svg>)
export const IconGear = () => (<svg {...ip}><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" /></svg>)
export const IconSmile = () => (<svg {...ip}><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" /><path d="M9 9.5v.01M15 9.5v.01" strokeWidth={2.4} /></svg>)
export const IconClose = () => (<svg {...ip}><path d="M18 6 6 18M6 6l12 12" /></svg>)
export const IconPlay = ({ size = 14 }: { size?: number }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5Z" /></svg>)
export const IconPause = ({ size = 14 }: { size?: number }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.2" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" /></svg>)
/* ❤️ often renders as a monochrome text glyph (no colour emoji font),
   so heart reactions use a filled red heart instead of the raw emoji. */
export const IconHeart = ({ size = 16 }: { size?: number }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="#e0245e" aria-hidden="true"><path d="M12 21s-7.5-4.9-10-9.3C.4 8.6 2.2 4.9 5.6 4.2c2-.4 4 .5 5.2 2.1l1.2 1.6 1.2-1.6c1.2-1.6 3.2-2.5 5.2-2.1 3.4.7 5.2 4.4 3.6 7.5C19.5 16.1 12 21 12 21Z" /></svg>)
export const isHeartEmoji = (e: string) => e === '❤️' || e === '❤' || e === '♥️' || e === '♥'
export const IconChevronDown = () => (<svg {...ip}><path d="m6 9 6 6 6-6" /></svg>)
export const IconBookmark = () => (<svg {...ip} width={20} height={20}><path d="M6 3h12v18l-6-4.5L6 21Z" /></svg>)
export const IconCheck = ({ double }: { double?: boolean }) => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {double ? <><path d="m2 13 4 4L14 9" /><path d="m10 17 1.5 1.5L20 10" /></> : <path d="m4 12.5 5 5L20 6.5" />}
  </svg>
)
export const IconClock = ({ size = 14 }: { size?: number }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>)
export const IconMute = ({ size = 14 }: { size?: number }) => (<svg {...ip} width={size} height={size}><path d="M11 5 6 9H3v6h3l5 4Z" /><path d="m16 9 5 6M21 9l-5 6" /></svg>)
export const IconEye = () => (<svg {...ip} width={14} height={14} aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>)
/* Context-menu row icons (bug #30): thin line, same ip style. */
export const IconReply = () => (<svg {...ip}><path d="m9 17-5-5 5-5" /><path d="M4 12h9a7 7 0 0 1 7 7v1" /></svg>)
export const IconCopy = () => (<svg {...ip}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>)
export const IconGlobe = () => (<svg {...ip}><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" /></svg>)
export const IconEdit = () => (<svg {...ip}><path d="M17 3a2.8 2.8 0 1 1 4 4L8 20l-5 1 1-5Z" /></svg>)
export const IconForward = ({ size = 20 }: { size?: number }) => (<svg {...ip} width={size} height={size}><path d="m15 17 5-5-5-5" /><path d="M20 12H11a7 7 0 0 0-7 7v1" /></svg>)
export const IconTrash = () => (<svg {...ip}><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></svg>)
export const IconArchive = () => (<svg {...ip}><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" /><path d="M10 13h4" /></svg>)
export const IconLeave = () => (<svg {...ip}><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>)
export const IconBell = () => (<svg {...ip}><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.3 21a2 2 0 0 0 3.4 0" /></svg>)
export const IconTag = () => (<svg {...ip}><path d="M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4Z" /><circle cx="7" cy="7" r="1" /></svg>)
export const Logo = () => (
  <svg width="60" height="60" viewBox="0 0 60 60" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="56" height="56" rx="16" fill="var(--logo-bg)" />
    <rect x="2.75" y="2.75" width="54.5" height="54.5" rx="15.25" stroke="var(--glass-border)" strokeWidth="1.5" />
    <path d="M19 17l22 26" stroke="var(--logo-fg)" strokeWidth="6.5" strokeLinecap="round" />
    <path d="M41 17L19 43" stroke="var(--logo-fg-soft)" strokeWidth="6.5" strokeLinecap="round" />
  </svg>
)

export const REACTION_EMOJIS = ['❤️', '👍', '👎', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬', '😢', '🎉', '🤩', '🙏', '👌', '💯', '🤣', '⚡', '🍌']
export const PICKER_EMOJIS = ['😀','😁','😂','🤣','😊','😍','🥰','😘','😎','🤔','😴','😢','😭','😡','🥳','🤯','😱','🙏','👍','👎','👏','🙌','💪','🔥','❤️','💔','💯','🎉','✨','⭐','🌙','☀️','🍀','🌸','🍔','🍕','☕','🍺','⚽','🎮','🎵','📷','✈️','🚗','🏠','💰','📱','💻','📚','✏️','✅','❌','⚠️','❓','❗','💤','👀','🫡','🤝','🙏🏻']

/* ---------------- media download cache ----------------
   Keyed by account (chat/message ids repeat across accounts — an
   account switch must never serve the previous account's media) and
   LRU-capped with blob-URL revocation: previously every photo, video
   and voice note opened in the session stayed in memory forever.
   Full files and placeholder thumbs cap separately so a long scroll
   of thumbs cannot evict the video being watched. */
const mediaCache = new Map<string, string>()
const thumbCache = new Map<string, string>()
const MEDIA_CACHE_CAP = 40
const THUMB_CACHE_CAP = 80
/* Mounted bubbles/viewer pin their blob URL: eviction skips pinned
   entries instead of revoking a URL still on screen (broken image,
   playing voice/video dying mid-play). One registry for both caches —
   blob URLs are unique across them. */
const mediaPins = createPinRegistry()
export function pinMediaUrl(url: string): () => void {
  mediaPins.pin(url)
  return () => { if (mediaPins.unpin(url)) URL.revokeObjectURL(url) }
}
/** Retire a blob URL that must not be served again (view-once media
    after leaving, a broken blob): revoked now if unpinned, else when
    the last mounted consumer (e.g. the photo viewer) releases it. */
export function retireMediaUrl(url: string): void {
  if (mediaPins.retire(url)) URL.revokeObjectURL(url)
}
/** Drop every cache entry pointing at `url` and retire it, so a retry
    re-downloads instead of re-serving the same broken blob. */
function dropCachedMediaUrl(url: string): void {
  for (const map of [mediaCache, thumbCache]) {
    for (const [k, v] of map) if (v === url) map.delete(k)
  }
  retireMediaUrl(url)
}
function cacheMediaUrl(map: Map<string, string>, key: string, url: string, cap: number): void {
  const replaced = map.get(key)
  map.delete(key)
  map.set(key, url)
  if (replaced && replaced !== url && mediaPins.retire(replaced)) {
    URL.revokeObjectURL(replaced)
  }
  for (const evicted of evictOverflow(map, cap, mediaPins.isPinned)) {
    if (evicted !== url) URL.revokeObjectURL(evicted)
  }
}
/* Poster-thumb downloads share one transfer per message and always
   land in the cache — scrolling away mid-download used to discard the
   finished thumb, so scrolling back downloaded it again. */
const thumbInflight = new Map<string, Promise<string>>()
function fetchPosterUrl(
  client: TgClient, thumb: unknown, thumbKey: string,
): Promise<string> {
  const hit = lruGet(thumbCache, thumbKey)
  if (hit) return Promise.resolve(hit)
  const pending = thumbInflight.get(thumbKey)
  if (pending) return pending
  const run = (async () => {
    const buf = await client.downloadAsBuffer(thumb as never)
    const u = URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' }))
    cacheMediaUrl(thumbCache, thumbKey, u, THUMB_CACHE_CAP)
    return u
  })()
  thumbInflight.set(thumbKey, run)
  void run.catch(() => { /* caller handles */ }).finally(() => {
    if (thumbInflight.get(thumbKey) === run) thumbInflight.delete(thumbKey)
  })
  return run
}
/* Concurrent plain downloads of the same message (bubble + poster
   prefetch, remount during download) share one transfer instead of
   downloading the file twice. Tracked downloads (progress/cancel)
   never share — one caller's abort must not kill another's. */
const mediaInflight = new Map<string, Promise<string>>()
async function downloadMediaUrl(
  client: TgClient, msg: Message, accountId: number | null,
  opts?: { signal?: AbortSignal; onProgress?: (downloaded: number, total: number) => void },
): Promise<string> {
  const media = msg.media!
  const variant = mediaDownloadVariant(media.type, loadPowerPrefs().lowImageQuality)
  const lowQ = variant === 'low'
  const key = mediaCacheKey(accountId, msg.chat.id, msg.id, mediaIdentity(media), variant)
  /* Self-destructing media never enters the shared cache (and never
     shares an in-flight transfer): a cached view-once photo came
     back on remount with no tap, defeating view-once. */
  const ttlMedia = isTtlMedia(
    media.type,
    media.type === 'photo' || media.type === 'video' ? media.ttlSeconds : null,
  )
  if (!ttlMedia) {
    const hit = lruGet(mediaCache, key)
    if (hit) return hit
    if (!opts) {
      const pending = mediaInflight.get(key)
      if (pending) return pending
    }
  }
  const run = (async () => {
    const thumbs = media.type === 'photo' ? media.thumbnails : []
    /* Low quality picks a real still near bubble width — thumbs[1]
       could be a stripped/outline/video thumb. No usable still =
       download the full photo rather than a broken preview. */
    const lowIdx = lowQ
      ? pickThumbIndex(
        thumbs.map((t) => ({ width: t.width, height: t.height, type: t.type, isVideo: t.isVideo })),
        320,
      )
      : -1
    const target = lowIdx >= 0 ? thumbs[lowIdx] : media
    const buf = opts
      ? await client.downloadAsBuffer(target as never, {
        abortSignal: opts.signal,
        progressCallback: opts.onProgress,
        /* Progress total must be the target's size: the full file's
           size made a thumb download crawl to a few percent. */
        fileSize: (target as { fileSize?: number }).fileSize,
      })
      : await client.downloadAsBuffer(target as never)
    const mime = (media as { mimeType?: string }).mimeType || (media.type === 'photo' ? 'image/jpeg' : media.type === 'video' ? 'video/mp4' : media.type === 'voice' ? 'audio/ogg' : 'application/octet-stream')
    const url = URL.createObjectURL(new Blob([buf as BlobPart], { type: mime }))
    if (!ttlMedia) cacheMediaUrl(mediaCache, key, url, MEDIA_CACHE_CAP)
    return url
  })()
  if (!opts && !ttlMedia) {
    mediaInflight.set(key, run)
    void run.catch(() => { /* caller handles */ }).finally(() => {
      if (mediaInflight.get(key) === run) mediaInflight.delete(key)
    })
  }
  return run
}

const VIEW_ONCE_TTL = 2147483647

export const fmtDur = formatDuration

/* Voice message as one row: round play/pause button, waveform with
   played-progress colouring (tap to seek), duration under the wave.
   Replaces the old stacked waveform + separate play pill + native
   audio controls, which read as three unrelated pieces. */
export function VoicePlayer({ bars, duration, url, loading, failed, onLoad, onError }: {
  bars: number[]
  duration: number
  url: string | null
  loading?: boolean
  failed?: boolean
  onLoad?: () => void
  onError?: () => void
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const playToken = useRef<object>({})
  const wantPlay = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const total = duration || 0
  useEffect(() => {
    if (url && wantPlay.current) {
      wantPlay.current = false
      void audioRef.current?.play().catch(() => { /* tap again to play */ })
    }
  }, [url])
  // A failed load must not leave wantPlay armed: the file arriving
  // later (auto-download, another mount's cache) would autoplay
  // without a tap.
  useEffect(() => { if (failed) wantPlay.current = false }, [failed])
  useEffect(() => { setProgress(0); setElapsed(0); setPlaying(false) }, [url])
  const toggle = () => {
    if (!url) { wantPlay.current = true; onLoad?.(); return }
    const a = audioRef.current
    if (!a) return
    if (a.paused) void a.play().catch(() => { /* ignore */ })
    else a.pause()
  }
  // Ogg blob URLs report duration=Infinity in Chrome; the declared
  // message duration keeps seek/progress working (voicecore).
  const seekBy = (delta: number) => {
    const a = audioRef.current
    const dur = a ? effectiveDuration(a.duration, total) : 0
    if (!url || !a || dur <= 0) return
    a.currentTime = seekTime(a.currentTime, delta, dur)
    setProgress(a.currentTime / dur)
    setElapsed(a.currentTime)
  }
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => {
    const a = audioRef.current
    const dur = a ? effectiveDuration(a.duration, total) : 0
    if (!url || !a || dur <= 0) return
    const r = e.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    a.currentTime = ratio * dur
    setProgress(ratio)
    setElapsed(a.currentTime)
  }
  const shownBars = bars.length ? bars : Array.from({ length: 36 }, () => 4)
  return (
    <div className="voice-row">
      <button type="button" className="voice-toggle" onClick={toggle} disabled={loading}
        aria-label={loading ? 'အသံ တင်နေတယ်' : failed ? 'အသံ ထပ်တင်မယ်' : playing ? 'အသံ ရပ်မယ်' : 'အသံ ဖွင့်မယ်'}>
        {loading ? <span className="voice-spinner" aria-hidden="true" />
          : playing ? <IconPause size={17} /> : <IconPlay size={17} />}
      </button>
      <span className="voice-main">
        <span className="voice-wave" onClick={seek}
          {...(url ? {
            role: 'slider' as const, tabIndex: 0,
            'aria-label': 'အသံ နေရာ ရွေးမယ်',
            'aria-valuemin': 0, 'aria-valuemax': 100,
            'aria-valuenow': Math.round(progress * 100),
            'aria-valuetext': `${fmtDur(elapsed)} / ${fmtDur(total)}`,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); seekBy(5) }
              else if (e.key === 'ArrowLeft') { e.preventDefault(); seekBy(-5) }
              else if (e.key === 'Home') { e.preventDefault(); seekBy(-Number.MAX_SAFE_INTEGER) }
              else if (e.key === 'End') { e.preventDefault(); seekBy(Number.MAX_SAFE_INTEGER) }
            },
          } : { 'aria-hidden': true })}>
          {shownBars.map((v, i) => (
            <span key={i} className={progress > 0 && i / shownBars.length <= progress ? 'played' : ''}
              style={{ height: `${barHeightPx(v)}px` }} />
          ))}
        </span>
        <span className="voice-dur">
          {failed ? 'ဖွင့်လို့မရဘူး — ထပ်နှိပ်ပါ'
            : loading ? 'တင်နေတယ်…'
            : progress > 0 || playing ? `${fmtDur(elapsed)} / ${fmtDur(total)}`
            : fmtDur(total)}
        </span>
      </span>
      {url && (
        <audio ref={audioRef} src={url} preload="metadata"
          onError={() => {
            /* Broken blob/codec: without this the row sat on a dead
               play button forever with no retry. */
            playbackArbiter.release(playToken.current)
            wantPlay.current = false
            setPlaying(false)
            onError?.()
          }}
          onPlay={() => { playbackArbiter.claim(playToken.current, () => audioRef.current?.pause()); setPlaying(true) }}
          onPause={() => { playbackArbiter.release(playToken.current); setPlaying(false) }}
          onEnded={() => { playbackArbiter.release(playToken.current); setPlaying(false); setProgress(0); setElapsed(0) }}
          onTimeUpdate={(e) => {
            const a = e.currentTarget
            setElapsed(a.currentTime)
            const dur = effectiveDuration(a.duration, total)
            if (dur > 0) setProgress(Math.min(1, a.currentTime / dur))
          }} />
      )}
    </div>
  )
}

export function MediaView({ client, msg, accountId, onPhoto, onTgLink }: {
  client: TgClient; msg: Message; accountId: number | null; onPhoto: (url: string) => void
  onTgLink?: (url: string) => void
  onBotCommand?: (cmd: string) => void
}) {
  const media = msg.media
  const identity = mediaIdentity(media)
  const key = mediaCacheKey(accountId, msg.chat.id, msg.id, identity)
  const thumbKey = mediaCacheKey(accountId, msg.chat.id, msg.id, identity, 'thumb')
  const [revealed, setRevealed] = useState(false)
  const playToken = useRef<object>({})
  const ttlSeconds = media?.type === 'photo' || media?.type === 'video'
    ? media.ttlSeconds : null
  const ttlMedia = isTtlMedia(media?.type, ttlSeconds)
  /* Look up the variant the download actually stored (':low' for
     low-quality photos), falling back to the other variant so toggling
     the quality setting does not force a re-download. Self-destructing
     media starts hidden every mount — it is never cached, and a
     leftover entry from before must not resurrect it without a tap. */
  const [url, setUrl] = useState<string | null>(() => {
    if (ttlMedia) return null
    const variant = mediaDownloadVariant(media?.type, loadPowerPrefs().lowImageQuality)
    return lruGet(mediaCache, mediaCacheKey(accountId, msg.chat.id, msg.id, identity, variant))
      ?? lruGet(mediaCache, mediaCacheKey(accountId, msg.chat.id, msg.id, identity, variant ? undefined : 'low'))
      ?? null
  })
  const [poster, setPoster] = useState<string | null>(() => lruGet(thumbCache, thumbKey) ?? null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const [expired, setExpired] = useState(false)
  /* A media element that fails to decode (broken/revoked blob,
     unsupported codec) used to sit broken forever: drop the cached
     blob and fall back to the retry placeholder. */
  const mediaError = useCallback(() => {
    setUrl((prev) => { if (prev) dropCachedMediaUrl(prev); return null })
    setState('failed')
  }, [])
  const posterFailed = useRef(false)
  const posterError = useCallback(() => {
    /* Mark failed so the poster effect does not immediately refetch
       the same undecodable thumb in a loop; focus/visibility retry
       (below) is the way back. */
    posterFailed.current = true
    setPoster((prev) => { if (prev) dropCachedMediaUrl(prev); return null })
  }, [])
  /* Timed media disappears ttlSeconds after it is shown; view-once
     ends when this bubble unmounts (chat switch / scroll far away),
     retiring the blob so it cannot be served again. */
  const urlRef = useRef<string | null>(null)
  urlRef.current = url
  useEffect(() => {
    const ms = ttlExpiryMs(media?.type, ttlSeconds)
    if (!url || ms === null) return
    const t = window.setTimeout(() => {
      setExpired(true)
      setUrl((prev) => { if (prev) retireMediaUrl(prev); return null })
    }, ms)
    return () => window.clearTimeout(t)
  }, [url, media?.type, ttlSeconds])
  useEffect(() => () => {
    if (ttlMedia && urlRef.current) retireMediaUrl(urlRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /* Pin what's on screen so LRU eviction cannot revoke it under us. */
  useEffect(() => (url ? pinMediaUrl(url) : undefined), [url])
  useEffect(() => (poster ? pinMediaUrl(poster) : undefined), [poster])
  /* Music files autoplay only when the user tapped to load them in
     this mount — a cached file used to start playing by itself when
     the chat was reopened or scrolled back into view. */
  const wantAudioPlay = useRef(false)
  useEffect(() => { if (state === 'failed') wantAudioPlay.current = false }, [state])
  const loadRef = useRef(false)
  const load = useCallback(async () => {
    if (url || loadRef.current) return
    loadRef.current = true
    setState('loading')
    try { setUrl(await downloadMediaUrl(client, msg, accountId)); setState('idle') }
    catch { setState('failed') }
    finally { loadRef.current = false }
  }, [client, msg, accountId, url])

  /* Auto-download is attempted once per message. Without this guard
     a failed download recreated `load`, re-ran this effect, and
     retried forever in a tight loop hammering the network; after a
     failure only the user's tap retries. */
  const autoTried = useRef<string | null>(null)
  useEffect(() => {
    /* Never auto-download self-destructing media: fetching it can
       start/burn the view before the user taps. */
    if (autoTried.current === key) return
    /* Group/channel media does not auto-download by default
       (shouldAutoDownloadMedia): placeholder + tap to download.
       Private chats keep the photo/video prefs. */
    if (media && shouldAutoDownloadMedia({
      chatPeerType: msg.chat.type,
      mediaType: media.type,
      ttlSeconds: media.type === 'photo' || media.type === 'video' ? media.ttlSeconds : null,
      isRound: media.type === 'video' ? media.isRound : false,
      prefs: loadAutoDownload(),
    })) {
      autoTried.current = key
      void load()
    }
  }, [media, load, key, msg.chat.type])

  /* Photo/video placeholder poster: fetch a still thumbnail so the
     bubble shows the actual image (blurred for spoilers) instead of
     a blank grey box while/if the full file downloads. Never for
     self-destructing media — fetching could burn the view. The
     download is shared + always cached (fetchPosterUrl); a failure
     retries when the app regains focus/visibility instead of leaving
     a blank placeholder for the life of the mount. */
  const [posterTry, setPosterTry] = useState(0)
  useEffect(() => {
    const retry = () => {
      if (posterFailed.current && document.visibilityState === 'visible') {
        posterFailed.current = false
        setPosterTry((n) => n + 1)
      }
    }
    document.addEventListener('visibilitychange', retry)
    window.addEventListener('focus', retry)
    return () => {
      document.removeEventListener('visibilitychange', retry)
      window.removeEventListener('focus', retry)
    }
  }, [])
  useEffect(() => {
    if (!media || poster || url || posterFailed.current) return
    /* Poster fetch is a download too — group/channel with
       auto-download off keeps a blank placeholder until tap. */
    if (!shouldFetchPoster({
      chatPeerType: msg.chat.type, mediaType: media.type, prefs: loadAutoDownload(),
    })) return
    const thumbs = media.type === 'webpage'
      ? (media.preview.photo?.thumbnails ?? [])
      : (media.type === 'photo' || media.type === 'video') && !media.ttlSeconds
        ? media.thumbnails
        : []
    if (!thumbs.length) return
    const idx = pickThumbIndex(
      thumbs.map((t) => ({ width: t.width, height: t.height, type: t.type, isVideo: t.isVideo })),
      320,
    )
    if (idx === -1) return
    let cancelled = false
    fetchPosterUrl(client, thumbs[idx], thumbKey)
      .then((u) => { if (!cancelled) setPoster(u) })
      .catch(() => { posterFailed.current = true /* poster is optional */ })
    return () => { cancelled = true }
  }, [client, media, poster, url, thumbKey, posterTry, msg.chat.type])

  if (!media) return null
  const spoiler = (media.type === 'photo' || media.type === 'video') && media.hasSpoiler && !revealed
  const ttl = media.type === 'photo' || media.type === 'video' ? media.ttlSeconds : null
  const flags = (spoiler || ttl) ? (
    <div className="media-flags">
      {spoiler && <span>ဖုံးကွယ်ထားတယ် — ကြည့်ဖို့ နှိပ်ပါ</span>}
      {ttl === VIEW_ONCE_TTL && <span>တစ်ခါကြည့်ပဲ</span>}
      {ttl && ttl !== VIEW_ONCE_TTL && <span>{ttl} စက္ကန့်အကြာ ပျောက်မယ်</span>}
    </div>
  ) : null
  if (media.type === 'sticker') {
    /* Stickers are not photos: no bubble card, no photo-viewer button.
       Animated (.tgs lottie) stickers cannot render in img/video, so
       they show their emoji large instead of a broken image; video
       stickers play muted/looped like in Telegram. */
    if (media.sourceType === 'animated') {
      return <div className="msg-sticker-emoji" role="img" aria-label={`Sticker ${media.emoji}`}>{media.emoji || '🙂'}</div>
    }
    if (state === 'failed') return <button type="button" className="sticker-retry" onClick={() => { setState('idle'); void load() }}>Sticker ဖွင့်လို့မရဘူး — ထပ်နှိပ်ပါ</button>
    if (!url) return (
      <button type="button" className="msg-sticker-emoji sticker-loading" onClick={() => void load()}
        disabled={state === 'loading'} aria-label="Sticker တင်မယ်">
        {media.emoji || '🙂'}
      </button>
    )
    const autoplay = shouldAutoplayAnimation(loadPowerPrefs())
    return media.sourceType === 'video'
      ? <video className="msg-sticker" src={url} autoPlay={autoplay} loop muted playsInline
          aria-label={`Sticker ${media.emoji}`} onError={mediaError}
          onClick={(e) => {
            const el = e.currentTarget
            if (el.paused) void el.play().catch(() => { /* ignore */ })
            else el.pause()
          }} />
      : <img className="msg-sticker" src={url} alt={`Sticker ${media.emoji}`} loading="lazy" onError={mediaError} />
  }
  /* Placeholder and loaded media share one aspect box so the bubble
     keeps its size when the file arrives (no scroll jump). */
  const box = (media.type === 'photo' || (media.type === 'video' && !media.isRound))
    ? mediaBox(media.width, media.height) : null
  const boxStyle = box ? { width: box.width, height: box.height } : undefined
  const thumbImg = poster && !ttl ? (
    <img className={spoiler ? 'media-spoiler-blur' : ''} src={poster} alt="" aria-hidden="true" onError={posterError} />
  ) : null
  if (media.type === 'photo') {
    if (state === 'failed') return (
      <>
        <button type="button" className={`media-placeholder${thumbImg ? ' media-thumb' : ''}`} style={boxStyle}
          onClick={() => { setState('idle'); void load() }}>
          {thumbImg}<span className="media-ph-label">ဖွင့်လို့မရဘူး — ထပ်နှိပ်ပါ</span>
        </button>
        {flags}
      </>
    )
    if (!url) return (
      <>
        <button type="button" className={`media-placeholder${thumbImg ? ' media-thumb' : ''}`} style={boxStyle}
          onClick={() => { if (expired) return; if (spoiler) setRevealed(true); void load() }}
          disabled={state === 'loading' || expired}>
          {thumbImg}
          <span className="media-ph-label">
            {expired ? 'ပျောက်သွားပြီ'
              : state === 'loading' ? 'ဓာတ်ပုံ တင်နေတယ်…'
              : ttl ? 'တစ်ခါကြည့် ဓာတ်ပုံ — ကြည့်ဖို့ နှိပ်ပါ'
              : 'ဓာတ်ပုံ — တင်ဖို့ နှိပ်ပါ'}
          </span>
        </button>
        {flags}
      </>
    )
    return (
      <>
        <button type="button" className="media-btn" aria-label={spoiler ? 'ဖုံးကွယ်ထားတဲ့ ဓာတ်ပုံ — ကြည့်ဖို့ နှိပ်ပါ' : 'ဓာတ်ပုံ'}
          onClick={() => { if (spoiler) setRevealed(true); else onPhoto(url) }}>
          <img className={`msg-photo${spoiler ? ' media-spoiler-blur' : ''}`} style={boxStyle}
            src={url} alt="ဓာတ်ပုံ" loading="lazy" onError={mediaError} />
        </button>
        {flags}
      </>
    )
  }
  if (media.type === 'video') {
    if (media.isRound) {
      return (
        <RoundVideoPlayer
          url={url}
          duration={media.duration}
          poster={poster}
          loading={state === 'loading'}
          failed={state === 'failed'}
          onLoad={() => { setState('idle'); void load() }}
        />
      )
    }
    if (!url) return (
      <>
        <button type="button" className={`media-placeholder media-play${thumbImg ? ' media-thumb' : ''}`} style={boxStyle}
          onClick={() => { if (expired) return; if (spoiler) setRevealed(true); void load() }}
          disabled={state === 'loading' || expired}
          aria-label={`ဗီဒီယို ${fmtDur(media.duration)}`}>
          {thumbImg}
          <span className="media-ph-label">
            {expired ? 'ပျောက်သွားပြီ'
              : state === 'loading' ? 'ဗီဒီယို တင်နေတယ်…'
              : state === 'failed' ? 'ဖွင့်လို့မရဘူး — ထပ်နှိပ်ပါ'
              : <><IconPlay /> {fmtDur(media.duration)}{media.fileSize ? ` · ${formatBytes(media.fileSize)}` : ''}</>}
          </span>
        </button>
        {flags}
      </>
    )
    return (
      <>
        <video className={`msg-video${spoiler ? ' media-spoiler-blur' : ''}`} src={url} style={boxStyle}
          poster={!ttl && poster ? poster : undefined}
          controls={!spoiler} playsInline preload="metadata" onError={mediaError}
          autoPlay={media.isAnimation && !spoiler && shouldAutoplayAnimation(loadPowerPrefs())} loop={media.isAnimation} muted={media.isAnimation}
          onPlay={(e) => { const el = e.currentTarget; if (!media.isAnimation) playbackArbiter.claim(playToken.current, () => el.pause()) }}
          onPause={() => playbackArbiter.release(playToken.current)}
          onEnded={() => playbackArbiter.release(playToken.current)}
          {...(spoiler ? {
            role: 'button' as const, tabIndex: 0,
            'aria-label': 'ဖုံးကွယ်ထားတဲ့ ဗီဒီယို — ကြည့်ဖို့ နှိပ်ပါ',
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRevealed(true) }
            },
          } : {})}
          onClick={() => { if (spoiler) setRevealed(true) }} />
        {flags}
      </>
    )
  }
  if (media.type === 'voice' || media.type === 'audio') {
    const waveform = media.type === 'voice' ? media.waveform : []
    const bars = waveform.length
      ? Array.from({ length: 36 }, (_, i) => waveform[Math.floor((i / 36) * waveform.length)] ?? 4)
      : []
    if (media.type === 'audio') {
      return !url ? (
        <button type="button" className="voice-play"
          onClick={() => { wantAudioPlay.current = true; void load() }} disabled={state === 'loading'}>
          {state === 'loading' ? 'တင်နေတယ်…' : state === 'failed' ? 'ထပ်နှိပ်ပါ' : <><IconPlay /> {fmtDur(media.duration)}</>}
        </button>
      ) : (
        <audio className="msg-audio" src={url} controls preload="metadata" autoPlay={wantAudioPlay.current}
          onError={() => { wantAudioPlay.current = false; mediaError() }}
          onPlay={(e) => { wantAudioPlay.current = false; const el = e.currentTarget; playbackArbiter.claim(playToken.current, () => el.pause()) }}
          onPause={() => playbackArbiter.release(playToken.current)}
          onEnded={() => playbackArbiter.release(playToken.current)} />
      )
    }
    return (
      <div className="voice-bubble">
        <VoicePlayer bars={bars} duration={media.duration} url={url}
          loading={state === 'loading'} failed={state === 'failed'}
          onError={mediaError}
          onLoad={() => { setState('idle'); void load() }} />
        <VoiceTranscript key={transcriptCacheKey(accountId, msg.chat.id, msg.id)} client={client} msg={msg} accountId={accountId} />
      </div>
    )
  }
  if (media.type === 'poll') return null // rendered by PollView
  if (media.type === 'location' || media.type === 'live_location') {
    return <a className="media-label linklike" href={`https://www.google.com/maps?q=${media.latitude},${media.longitude}`} target="_blank" rel="noreferrer">တည်နေရာ ကြည့်မယ်</a>
  }
  if (media.type === 'contact') {
    return <div className="media-label">{media.firstName} {media.lastName ?? ''}<br /><span className="muted">{media.phoneNumber}</span></div>
  }
  if (media.type === 'webpage') {
    /* Link preview card (was a bare 'လင့်ခ်' label): site, title,
       description and the preview image when Telegram has one.
       Large previews put the image on top, small ones beside text. */
    const model = linkPreviewModel(media.preview)
    if (!model) return null
    const large = media.displaySize === 'large' && !!poster
    const tg = isTgLink(model.url)
    const inner = (<>
        {poster && <img className="link-preview-img" src={poster} alt="" loading="lazy" onError={posterError} />}
        <span className="link-preview-main">
          <span className="link-preview-site">{rewriteTgLinksInText(model.site, 'display')}</span>
          {model.title && <span className="link-preview-title">{rewriteTgLinksInText(model.title, 'display')}</span>}
          {model.description && <span className="link-preview-desc">{rewriteTgLinksInText(model.description, 'display')}</span>}
        </span>
      </>)
    return tg ? (
      <a className={`link-preview${large ? ' link-preview-large' : ''}`}
        href={deepLinkPath(model.url)}
        onClick={(e) => { e.preventDefault(); onTgLink?.(model.url) }}>{inner}</a>
    ) : (
      <a className={`link-preview${large ? ' link-preview-large' : ''}`}
        href={model.url} target="_blank" rel="noreferrer">{inner}</a>
    )
  }
  if (media.type === 'document') return <DocumentView client={client} msg={msg} accountId={accountId} />
  return <div className="media-label">{mediaLabel(msg)}</div>
}

/* Document download state lives outside the component: busy/note as
   local state meant a remount mid-download (scroll away and back,
   chat switch) lost busy and allowed a duplicate tracked download,
   and the finally/note setState landed after unmount. */
interface DocDownloadState { busy: boolean; pct: number | null; note: string | null }
const docDownloads = new Map<string, DocDownloadState>()
const docListeners = new Set<() => void>()
const DOC_IDLE: DocDownloadState = { busy: false, pct: null, note: null }
function setDocDownload(key: string, next: DocDownloadState): void {
  docDownloads.set(key, next)
  /* Idle entries (incl. a stale cancelled/failed note) accumulated for
     every document ever shown; keep only the newest hundred. */
  if (docDownloads.size > 100) {
    for (const [k, v] of docDownloads) {
      if (docDownloads.size <= 100) break
      if (k !== key && !v.busy) docDownloads.delete(k)
    }
  }
  docListeners.forEach((fn) => fn())
}
function subscribeDocDownloads(fn: () => void): () => void {
  docListeners.add(fn)
  return () => { docListeners.delete(fn) }
}

function DocumentView({ client, msg, accountId }: { client: TgClient; msg: Message; accountId: number | null }) {
  const docKey = mediaCacheKey(accountId, msg.chat.id, msg.id, mediaIdentity(msg.media))
  const { busy, pct, note } = useSyncExternalStore(
    subscribeDocDownloads,
    () => docDownloads.get(docKey) ?? DOC_IDLE,
  )
  const media = msg.media
  if (!media || media.type !== 'document') return null
  const download = () => {
    if (docDownloads.get(docKey)?.busy) return
    setDocDownload(docKey, { busy: true, pct: null, note: null })
    /* User-initiated save: tracked in the download manager
       (Settings → ဒေါင်းလုဒ်များ) with real progress + cancel. */
    startTrackedDownload({
      name: media.fileName || 'ဖိုင်',
      chatName: msg.chat.displayName,
      size: media.fileSize,
      task: async (signal, onProgress) => {
        /* The download manager's retry re-runs this task directly:
           busy must be set here too, or the bubble button stayed
           enabled during a retry and a tap started a second copy. */
        setDocDownload(docKey, { busy: true, pct: null, note: null })
        try {
          const url = await downloadMediaUrl(client, msg, accountId, {
            signal,
            onProgress: (downloaded, total) => {
              onProgress(downloaded, total)
              if (Number.isFinite(total) && total > 0) {
                setDocDownload(docKey, {
                  busy: true,
                  pct: Math.min(100, Math.floor((downloaded / total) * 100)),
                  note: null,
                })
              }
            },
          })
          if (signal.aborted) throw new Error('cancelled')
          /* Pin while the browser picks the blob up: cache eviction
             from later downloads could revoke it mid-save. */
          const release = pinMediaUrl(url)
          window.setTimeout(release, 60_000)
          const a = document.createElement('a')
          a.href = url; a.download = media.fileName || 'file'; a.click()
          setDocDownload(docKey, { busy: false, pct: null, note: null })
        } catch (err) {
          setDocDownload(docKey, {
            busy: false, pct: null,
            note: signal.aborted ? 'ဒေါင်းလုဒ် ရပ်လိုက်ပြီ' : 'ဒေါင်းလုဒ် မရဘူး — ထပ်နှိပ်ပါ',
          })
          throw err
        }
      },
    })
  }
  return (
    <>
      <button type="button" className="doc-row" onClick={download} disabled={busy}
        aria-label={`${media.fileName || 'ဖိုင်'} ဒေါင်းလုဒ် လုပ်မယ်`}>
        <span className="doc-icon"><IconFile /></span>
        <span className="doc-main">
          <span className="doc-name">{media.fileName || 'ဖိုင်'}</span>
          {media.fileSize ? <span className="doc-size">{formatBytes(media.fileSize)}</span> : null}
        </span>
        <span className="doc-dl">{busy ? (pct !== null ? `${pct}%` : '…') : <IconDownload />}</span>
      </button>
      {note && <div className="doc-note">{note}</div>}
    </>
  )
}

export function PollView({ client, msg, onUpdate, onError }: {
  client: TgClient; msg: Message; onUpdate: (m: Message) => void; onError?: (s: string) => void
}) {
  const media = msg.media
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [picked, setPicked] = useState<number[]>([])
  const votedNow = media?.type === 'poll' && media.answers.some((a) => a.chosen)
  /* A vote cast on another device (realtime update) left the local
     multi-picks armed: retracting then showed stale pre-picked options
     the user never chose in this round. */
  useEffect(() => { if (votedNow) setPicked([]) }, [votedNow])
  if (!media || media.type !== 'poll') return null
  const voted = media.answers.some((a) => a.chosen)
  const showResults = voted || media.isClosed || media.hideResultsUntilClose === false && media.voters > 0 && !media.isQuiz
  const refresh = async () => {
    /* Vote landed but the re-read failed: UI still showed unvoted and
       the next tap errored. One retry covers the transient case. */
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await client.getMessages(msg.chat, [msg.id]).catch(() => null)
      const m = Array.isArray(fresh) ? fresh[0] : null
      if (m) { onUpdate(m); return }
    }
  }
  const vote = async (options: number[] | null) => {
    /* Synchronous latch: busy state alone let a same-tick double tap
       (Enter+tap) send the vote twice. Failures were silent too —
       the user tapped again on an already-voted poll with no reason. */
    if (busyRef.current || media.isClosed) return
    busyRef.current = true
    setBusy(true)
    try {
      await client.sendVote({ message: msg, options })
      setPicked([])
      await refresh()
    } catch (e) { onError?.(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }
  const tap = (idx: number) => {
    if (busyRef.current || media.isClosed) return
    if (media.isMultiple && !voted) {
      setPicked((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))
    } else if (!voted) {
      void vote([idx])
    }
  }
  const meta = [
    media.isQuiz ? 'မေးခွန်း (Quiz)' : media.isMultiple ? 'အဖြေအများကြီး ရွေးနိုင်တယ်' : 'စစ်တမ်း',
    media.isPublic ? 'မဲပေးသူ မြင်ရတယ်' : 'အမည်မဖော်ဘူး',
    `${media.voters} ယောက် မဲပေးထားတယ်`,
    media.isClosed ? 'ပိတ်ထားတယ်' : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="poll">
      <div className="poll-q">{media.question}</div>
      {media.answers.map((a, i) => {
        const pct = media.voters > 0 ? Math.round((a.voters / media.voters) * 100) : 0
        const state = a.chosen
          ? (media.isQuiz ? (a.correct ? ' correct' : ' wrong') : ' chosen')
          : (media.isQuiz && voted && a.correct ? ' correct' : '')
        return (
          <button key={i} type="button"
            className={`poll-opt${state}${picked.includes(i) ? ' picked' : ''}`}
            disabled={busy || media.isClosed || voted}
            aria-pressed={a.chosen || picked.includes(i)}
            onClick={() => tap(i)}>
            {showResults && <span className="poll-bar" style={{ width: `${pct}%` }} />}
            <span className="poll-opt-text">{a.chosen ? <IconCheck /> : null}{a.text}</span>
            {showResults && <span className="poll-opt-count">{pct}% · {a.voters}</span>}
          </button>
        )
      })}
      {media.isMultiple && !voted && !media.isClosed && (
        <button type="button" className="btn-primary poll-vote-btn" disabled={busy || !picked.length}
          onClick={() => void vote(picked)}>
          မဲပေးမယ်{picked.length ? ` (${picked.length} ခု ရွေးထားတယ်)` : ''}
        </button>
      )}
      {media.isQuiz && voted && media.solution && (
        <div className="poll-solution">{media.solution}</div>
      )}
      <div className="poll-meta">{meta}</div>
      {voted && !media.isQuiz && !media.isClosed && (
        <button type="button" className="poll-retract" disabled={busy} onClick={() => void vote(null)}>
          မဲ ပြန်ရုပ်သိမ်းမယ်
        </button>
      )}
    </div>
  )
}

/* Spoiler text: blurred until revealed. Must be keyboard-reachable too —
   it was a click-only span, so keyboard/SR users could never reveal it,
   and the blurred text was still read out in full. */
function SpoilerSpan({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false)
  if (revealed) return <span className="spoiler revealed">{children}</span>
  return (
    <span className="spoiler" role="button" tabIndex={0}
      aria-label="ဖုံးကွယ်ထားတဲ့ စာသား — ဖွင့်ဖို့ နှိပ်ပါ"
      onClick={() => setRevealed(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRevealed(true) }
      }}>
      <span aria-hidden="true">{children}</span>
    </span>
  )
}

/* Render message text with entities (bold/italic/code/links/mentions…).
   Entities nest (bold link, spoiler over mention): render the
   containment tree from richcore instead of skipping every entity
   that starts inside an earlier one. */
/* Premium/custom emoji: entity kind 'emoji' carries a document id;
   fetch the sticker once (batched per id, cached for the session) and
   render it inline over the fallback alt emoji. Animated .tgs cannot
   render in an img, so those keep the alt text. */
const customEmojiCache = new Map<string, string | null>()
const customEmojiPending = new Set<string>()
const customEmojiListeners = new Set<() => void>()
function loadCustomEmoji(client: TgClient, id: string): void {
  if (customEmojiCache.has(id) || customEmojiPending.has(id)) return
  customEmojiPending.add(id)
  client.getCustomEmojis([BigInt(id) as never])
    .then(async ([sticker]) => {
      if (!sticker || sticker.sourceType === 'animated') {
        customEmojiCache.set(id, null); return
      }
      const buf = await client.downloadAsBuffer(sticker)
      if (!buf?.length) { customEmojiCache.set(id, null); return }
      customEmojiCache.set(id, URL.createObjectURL(
        new Blob([buf as BlobPart], { type: sticker.mimeType || 'image/webp' })))
    })
    .catch(() => { customEmojiCache.set(id, null) })
    .finally(() => {
      customEmojiPending.delete(id)
      customEmojiListeners.forEach((fn) => fn())
    })
}
export function CustomEmoji({ client, id, alt }: { client?: TgClient | null; id: string; alt: string }) {
  const url = useSyncExternalStore(
    (fn) => { customEmojiListeners.add(fn); return () => { customEmojiListeners.delete(fn) } },
    () => customEmojiCache.get(id) ?? null,
  )
  useEffect(() => { if (client) loadCustomEmoji(client, id) }, [client, id])
  if (!url) return <span>{alt}</span>
  return <img className="custom-emoji" src={url} alt={alt} title={alt} loading="lazy"
    onError={() => { customEmojiCache.set(id, null); customEmojiListeners.forEach((fn) => fn()) }} />
}

export function RichText({ msg, client, onHashtag, onMention, onTgLink, onBotCommand }: {
  msg: Message
  client?: TgClient | null
  onHashtag?: (tag: string) => void
  onMention?: (username: string) => void
  onTgLink?: (url: string) => void
  onBotCommand?: (cmd: string) => void
}) {
  const linkEl = (key: number, url: string, inner: React.ReactNode, rawText?: string) => {
    if (isTgLink(url)) {
      const label = rawText && isTgLink(rawText) ? xMeDisplay(rawText) : inner
      return <a key={key} href={deepLinkPath(url)} className="msg-link"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onTgLink?.(url) }}>{label}</a>
    }
    /* text_link URLs come from the sender: a javascript:/data: href
       would run in our origin on tap. Only http(s) becomes a link;
       anything else renders as plain text. */
    const safe = safeHttpUrl(url)
    if (!safe) return <span key={key}>{inner}</span>
    return <a key={key} href={safe} target="_blank" rel="noreferrer" className="msg-link"
      onClick={(e) => e.stopPropagation()}>{inner}</a>
  }
  const text = msg.text ?? ''
  const entities = msg.entities ?? []
  if (!entities.length) {
    return <>{splitAutolinks(text).map((seg, i) => seg.kind === 'url'
      ? linkEl(i, seg.text.startsWith('http') ? seg.text : `https://${seg.text}`, seg.text, seg.text)
      : seg.kind === 'hashtag'
        ? <button key={i} type="button" className="msg-mention msg-tag-btn" onClick={() => onHashtag?.(seg.text)}>{seg.text}</button>
        : seg.kind === 'mention'
          ? <button key={i} type="button" className="msg-mention msg-tag-btn" onClick={() => onMention?.(seg.text)}>{seg.text}</button>
          : <span key={i}>{rewriteTgLinksInText(seg.text, 'display')}</span>)}</>
  }
  const tree = entityTree(entities.map((e) => ({
    offset: e.offset, length: e.length, kind: e.params.kind,
    url: e.params.kind === 'text_link' ? (e.params as { url: string }).url : undefined,
    emojiId: e.params.kind === 'emoji'
      ? String((e.params as { emojiId: unknown }).emojiId) : undefined,
  })), text.length)

  const renderRange = (start: number, end: number, children: RichNode[]): React.ReactNode[] => {
    const out: React.ReactNode[] = []
    let pos = start
    children.forEach((node, idx) => {
      if (node.start > pos) out.push(<span key={`t${idx}`}>{rewriteTgLinksInText(text.slice(pos, node.start), 'display')}</span>)
      out.push(renderNode(node, idx))
      pos = Math.max(pos, node.end)
    })
    if (pos < end) out.push(<span key="tail">{rewriteTgLinksInText(text.slice(pos, end), 'display')}</span>)
    return out
  }
  const renderNode = (node: RichNode, key: number): React.ReactNode => {
    const seg = text.slice(node.start, node.end)
    const inner = renderRange(node.start, node.end, node.children)
    switch (node.entity?.kind) {
      case 'bold': return <strong key={key}>{inner}</strong>
      case 'italic': return <em key={key}>{inner}</em>
      case 'underline': return <u key={key}>{inner}</u>
      case 'strikethrough': return <s key={key}>{inner}</s>
      case 'spoiler': return <SpoilerSpan key={key}>{inner}</SpoilerSpan>
      case 'code': return <code key={key} className="msg-code">{seg}</code>
      /* pre is a code BLOCK: inline rendering collapsed its lines
         into the paragraph and overflow-wrap broke the code */
      case 'pre': return <code key={key} className="msg-pre">{seg}</code>
      case 'blockquote': return <span key={key} className="msg-blockquote">{inner}</span>
      case 'text_link':
        return linkEl(key, node.entity.url ?? seg, inner, seg)
      case 'url':
        return linkEl(key, seg.startsWith('http') ? seg : `https://${seg}`, inner, seg)
      case 'email':
        return <a key={key} href={`mailto:${seg}`} className="msg-link">{inner}</a>
      case 'phone_number':
        return <a key={key} href={`tel:${seg.replace(/[^+\d]/g, '')}`} className="msg-link">{inner}</a>
      case 'hashtag': case 'cashtag':
        return <button key={key} type="button" className="msg-mention msg-tag-btn" onClick={() => onHashtag?.(seg)}>{inner}</button>
      case 'mention':
        return <button key={key} type="button" className="msg-mention msg-tag-btn" onClick={() => onMention?.(seg)}>{inner}</button>
      case 'emoji':
        return node.entity.emojiId
          ? <CustomEmoji key={key} client={client} id={node.entity.emojiId} alt={seg} />
          : <span key={key}>{seg}</span>
      case 'bot_command':
        return <button key={key} type="button" className="msg-mention msg-tag-btn" onClick={() => onBotCommand?.(seg)}>{inner}</button>
      case 'text_mention':
        return <span key={key} className="msg-mention">{inner}</span>
      default: return <span key={key}>{inner}</span>
    }
  }
  return <>{renderRange(0, text.length, tree)}</>
}

export function serviceText(msg: Message): string {
  const a = msg.action as unknown as { type?: string; kind?: string } | null
  const who = msg.sender?.displayName ?? ''
  const map: Record<string,string> = {
    users_added:`${who} အဖွဲ့ဝင်အသစ် ထည့်ထားတယ်`, user_joined_link:`${who} လင့်ခ်နဲ့ ဝင်လာတယ်`,
    user_joined_approved:`${who} ဝင်ခွင့်ရပြီး ဝင်လာတယ်`, user_left:`${who} ထွက်သွားတယ်`, user_removed:`${who} ကို ဖယ်ရှားထားတယ်`,
    message_pinned:`${who} မက်ဆေ့ချ် ပင်ထိုးထားတယ်`, title_changed:'အမည်ပြောင်းထားတယ်',
    photo_changed:'ဓာတ်ပုံ ပြောင်းထားတယ်', photo_deleted:'ဓာတ်ပုံ ဖျက်ထားတယ်',
    chat_created:'အုပ်စု ဖန်တီးထားတယ်', channel_created:'ချန်နယ် ဖန်တီးထားတယ်',
    call:`${who} ဖုန်းခေါ်ဆိုမှု`, screenshot_taken:`${who} screenshot ရိုက်ထားတယ်`,
    topic_created:'Topic အသစ် ဖန်တီးထားတယ်', topic_edited:'Topic ပြင်ထားတယ်',
    group_call_started:'Group voice chat စတင်ထားတယ်', group_call_ended:'Group voice chat ပြီးဆုံးသွားပြီ',
    group_call_scheduled:'Group voice chat အချိန်သတ်မှတ်ထားတယ်', group_call_invite:`${who} ကို voice chat ဖိတ်ထားတယ်`,
    premium_gifted:'Premium လက်ဆောင် ရထားတယ်', stars_gifted:'Stars လက်ဆောင် ရထားတယ်',
    gift_code:'လက်ဆောင်ကုဒ်', giveaway_started:'Giveaway စတင်ထားတယ်', giveaway_ended:'Giveaway ပြီးဆုံးသွားပြီ',
    boost_apply:'Boost လုပ်ထားတယ်', ttl_changed:'Auto-delete အချိန် ပြောင်းထားတယ်',
    theme_changed:'Theme ပြောင်းထားတယ်', wallpaper_changed:'Wallpaper ပြောင်းထားတယ်',
    history_cleared:'မှတ်တမ်း ရှင်းထားတယ်', contact_joined:`${who} Telegram ဝင်လာတယ်`,
    payment_sent:'ငွေပေးချေထားတယ်', payment_received:'ငွေ လက်ခံရရှိတယ်', payment_refunded:'ငွေ ပြန်အမ်းထားတယ်',
    game_score:`${who} game အမှတ် ရထားတယ်`, bot_allowed:'Bot ကို ခွင့်ပြုထားတယ်',
    chat_migrate_to:'Supergroup အဖြစ် ပြောင်းထားတယ်', channel_migrate_from:'အုပ်စုမှ ပြောင်းလာတယ်',
    // legacy kinds
    chat_add_user:`${who} ဝင်လာတယ်`, chat_joined_by_link:`${who} ဝင်လာတယ်`, chat_delete_user:`${who} ထွက်သွားတယ်`,
    pin_message:`${who} မက်ဆေ့ချ် ပင်ထိုးထားတယ်`, chat_edit_title:'အမည်ပြောင်းထားတယ်', chat_edit_photo:'ဓာတ်ပုံ ပြောင်းထားတယ်',
    chat_create:'အုပ်စု ဖန်တီးထားတယ်', channel_create:'ချန်နယ် ဖန်တီးထားတယ်',
  }
  return map[a?.type ?? a?.kind ?? ''] ?? 'စနစ်မက်ဆေ့ချ်'
}

export const IconExpand = ({ compress }: { compress?: boolean }) => (
  <svg {...ip}>
    {compress
      ? <><path d="M8 3v5H3" /><path d="M16 3v5h5" /><path d="M8 21v-5H3" /><path d="M16 21v-5h5" /></>
      : <><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M16 3h3a2 2 0 0 1 2 2v3" /><path d="M8 21H5a2 2 0 0 1-2-2v-3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></>}
  </svg>
)
