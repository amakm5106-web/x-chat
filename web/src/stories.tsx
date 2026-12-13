import { useCallback, useEffect, useRef, useState } from 'react'
import { InputMedia, PrivacyRule } from '@mtcute/web'
import type { PeerStories, Story } from '@mtcute/web'
import { Avatar } from './avatar'
import { loadPowerPrefs } from './power'
import { useBackLayer } from './backnav'
import { errorToBurmese, type Peer, type TgClient, type User } from './telegram'
import { activeStoriesOnly, appendUniqueById, clampProgress, filterArchiveAfterViewer, lruGet, nextStoryRef, pickThumbIndex, resolveSentReaction, sanitizeVideoDims } from './storycore'
import { createPinRegistry, evictOverflow } from './mediacore'
import { formatDateLabel } from './datecore'

const PHOTO_SECONDS = 5
const REACTIONS = ['❤️', '👍', '🔥', '😂', '😮', '😢', '🙏']

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconClose = () => (<svg {...ip}><path d="M18 6 6 18M6 6l12 12" /></svg>)
const IconPlus = () => (<svg {...ip} width={16} height={16}><path d="M12 5v14M5 12h14" /></svg>)
const IconTrash = () => (<svg {...ip}><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></svg>)
const IconVolume = () => (<svg {...ip}><path d="M11 5 6 9H3v6h3l5 4Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></svg>)
const IconMute = () => (<svg {...ip}><path d="M11 5 6 9H3v6h3l5 4Z" /><path d="m16 9 5 6M21 9l-5 6" /></svg>)
const IconArchive = () => (<svg {...ip} width={24} height={24}><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v10a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V9" /><path d="M10 13.5h4" /></svg>)
const IconPin = ({ filled }: { filled?: boolean }) => (
  <svg {...ip} fill={filled ? 'currentColor' : 'none'}><path d="M9 4h6l-1 7 3.5 3.5a1 1 0 0 1-.7 1.5H7.2a1 1 0 0 1-.7-1.5L10 11Z" /><path d="M12 16v5" /></svg>
)
const IconPlay = () => (<svg {...ip} width={16} height={16}><path d="M7 4.5v15l13-7.5Z" /></svg>)
const IconRetry = () => (<svg {...ip} width={24} height={24}><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v4h-4" /></svg>)

function timeAgo(date: Date): string {
  const sec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (sec < 60) return 'အခုလေးတင်'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} မိနစ်က`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} နာရီက`
  return `${Math.floor(hr / 24)} ရက်က`
}

/* Story blob caches, keyed accountId:peerId:storyId — keyed by peer
   alone, an account switch could serve the previous account's cached
   story for the same peer/story ids. LRU-capped with revoke on evict:
   uncapped, every viewed/prefetched story leaked its blob URL (and
   the bytes behind it) for the whole session.
   In-flight downloads are shared so a prefetch and the viewer opening
   the same story never download it twice; progress listeners let the
   viewer show a real % instead of a bare spinner on black. */
/* Mounted consumers (archive thumbs, viewer media/placeholder) pin
   their blob URL: eviction skips pinned entries instead of revoking
   a URL still on screen. The archive grid mounts 30 cells per page
   with no bound, so later thumb downloads used to evict + revoke
   earlier still-mounted cells, which never refetched (broken imgs).
   One registry for both caches — blob URLs are unique across them. */
const storyPins = createPinRegistry()
function pinStoryUrl(url: string): () => void {
  storyPins.pin(url)
  return () => { if (storyPins.unpin(url)) URL.revokeObjectURL(url) }
}
function cacheStoryUrl(map: Map<string, string>, key: string, url: string, cap: number): void {
  const replaced = map.get(key)
  map.delete(key)
  map.set(key, url)
  if (replaced && replaced !== url && storyPins.retire(replaced)) {
    URL.revokeObjectURL(replaced)
  }
  for (const evicted of evictOverflow(map, cap, storyPins.isPinned)) {
    if (evicted !== url) URL.revokeObjectURL(evicted)
  }
}
/* Drop a cached blob that failed to decode, so the next open
   re-downloads instead of replaying the same broken blob forever. */
function dropStoryCache(map: Map<string, string>, key: string, url: string): void {
  if (map.get(key) === url) map.delete(key)
}
const storyMediaCache = new Map<string, string>()
const storyMediaInflight = new Map<string, {
  promise: Promise<string>
  listeners: Set<(pct: number | null) => void>
}>()
function storyMediaUrl(
  client: TgClient, accountId: number, peerId: number, story: Story,
  onProgress?: (pct: number | null) => void,
): Promise<string> {
  const key = `${accountId}:${peerId}:${story.id}`
  const hit = lruGet(storyMediaCache, key)
  if (hit) { onProgress?.(100); return Promise.resolve(hit) }
  let entry = storyMediaInflight.get(key)
  if (!entry) {
    const listeners = new Set<(pct: number | null) => void>()
    const promise = (async () => {
      const buf = await client.downloadAsBuffer(story.media as never, {
        progressCallback: (done, total) => {
          const pct = total > 0 && Number.isFinite(total) ? Math.round((done / total) * 100) : null
          listeners.forEach((fn) => fn(pct))
        },
      })
      const mime = story.media.type === 'photo' ? 'image/jpeg' : ((story.media as { mimeType?: string }).mimeType || 'video/mp4')
      const url = URL.createObjectURL(new Blob([buf as BlobPart], { type: mime }))
      cacheStoryUrl(storyMediaCache, key, url, 24)
      return url
    })()
    entry = { promise, listeners }
    storyMediaInflight.set(key, entry)
    promise.catch(() => {}).finally(() => storyMediaInflight.delete(key))
  }
  if (onProgress) entry.listeners.add(onProgress)
  return entry.promise
}

/* Still thumbnail near the target width (archive cell ~360, viewer
   placeholder ~720). Never the full media, never the 100px size. */
const storyThumbCache = new Map<string, string>()
const storyThumbInflight = new Map<string, Promise<string | null>>()
function storyThumbUrl(
  client: TgClient, accountId: number, peerId: number, story: Story, targetWidth = 360,
): Promise<string | null> {
  const key = `${accountId}:${peerId}:${story.id}:${targetWidth}`
  const hit = lruGet(storyThumbCache, key)
  if (hit) return Promise.resolve(hit)
  /* Prefetch + viewer + archive cell can all ask for the same thumb
     at once; without sharing, each downloaded it separately. */
  let pending = storyThumbInflight.get(key)
  if (!pending) {
    pending = (async () => {
      const thumbs = story.media.thumbnails
      const idx = pickThumbIndex(
        thumbs.map((t) => ({ width: t.width, height: t.height, type: t.type, isVideo: t.isVideo })),
        targetWidth,
      )
      if (idx === -1) return null
      const buf = await client.downloadAsBuffer(thumbs[idx] as never)
      const url = URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' }))
      cacheStoryUrl(storyThumbCache, key, url, 60)
      return url
    })()
    storyThumbInflight.set(key, pending)
    pending.catch(() => {}).finally(() => storyThumbInflight.delete(key))
  }
  return pending
}

function storyDateLabel(date: Date): string {
  return formatDateLabel(date, new Date(), true)
}

type PrivacyChoice = 'everyone' | 'contacts' | 'closeFriends'

export function StoriesRow(props: {
  client: TgClient
  me: User
  onError: (s: string | null) => void
  onNotice: (s: string | null) => void
}) {
  const { client, me } = props
  const [items, setItems] = useState<PeerStories[] | null>(null)
  /* First-load failure used to paint an empty row indistinguishable
     from "no stories", retrying only on focus/5-min. */
  const [loadFailed, setLoadFailed] = useState(false)
  /* Snapshot the peer list at open: the 5-min/focus reload replaces
     `items` (reorder, expiry removal), and feeding the live list to
     the viewer's peerIndex/storyIndex jumped it to a different
     peer/story mid-watch. */
  const [viewer, setViewer] = useState<{ peers: PeerStories[]; peerIndex: number; storyIndex: number } | null>(null)
  const [postOpen, setPostOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [postFile, setPostFile] = useState<File | null>(null)
  useBackLayer('stories:viewer', 70, !!viewer, () => setViewer(null))
  useBackLayer('stories:post', 65, postOpen, () => setPostOpen(false))
  useBackLayer('stories:archive', 65, archiveOpen, () => setArchiveOpen(false))
  const loadingRef = useRef(false)

  const load = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    try {
      const first = await client.getAllStories()
      const peerStoriesAll = [...first.peerStories]
      let page = first
      for (let i = 0; i < 4 && page.hasMore && page.next; i++) {
        page = await client.getAllStories({ offset: page.next })
        for (const ps of page.peerStories) {
          if (!peerStoriesAll.some((x) => x.peer.id === ps.peer.id)) peerStoriesAll.push(ps)
        }
      }
      const all = { peerStories: peerStoriesAll }
      /* Expired entries ride along with active ones — keeping them
         made rings/bars count dead stories and first-unread open
         on an expired story. Plain objects: PeerStories peer/
         maxReadId are prototype getters a spread would drop. */
      const list = activeStoriesOnly(all.peerStories) as unknown as PeerStories[]
      list.sort((a, b) => {
        const aMine = a.peer.id === me.id ? 0 : 1
        const bMine = b.peer.id === me.id ? 0 : 1
        if (aMine !== bMine) return aMine - bMine
        const aUnread = a.stories.some((s) => s.id > a.maxReadId) ? 0 : 1
        const bUnread = b.stories.some((s) => s.id > b.maxReadId) ? 0 : 1
        return aUnread - bUnread
      })
      setItems(list)
      setLoadFailed(false)
    } catch {
      setItems((prev) => prev ?? [])
      setLoadFailed(true)
    } finally {
      loadingRef.current = false
    }
  }, [client, me.id])

  useEffect(() => {
    const onPost = () => fileInputRef.current?.click()
    window.addEventListener('xchat-post-story', onPost)
    return () => window.removeEventListener('xchat-post-story', onPost)
  }, [])
  useEffect(() => {
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    const id = setInterval(() => void load(), 5 * 60 * 1000)
    return () => { window.removeEventListener('focus', onFocus); clearInterval(id) }
  }, [load])

  const own = items?.find((ps) => ps.peer.id === me.id)
  const others = (items ?? []).filter((ps) => ps.peer.id !== me.id)
  const viewable: PeerStories[] = [...(own ? [own] : []), ...others]

  const openViewer = (ps: PeerStories) => {
    const peerIndex = viewable.findIndex((v) => v.peer.id === ps.peer.id)
    if (peerIndex === -1) return
    const firstUnread = ps.stories.findIndex((s) => s.id > ps.maxReadId)
    setViewer({ peers: viewable, peerIndex, storyIndex: firstUnread === -1 ? 0 : firstUnread })
  }

  /* Warm the first story the viewer will open while the tap lands, so
     opening is not a black screen + spinner. */
  const prefetchFirst = (ps: PeerStories) => {
    const firstUnread = ps.stories.findIndex((st) => st.id > ps.maxReadId)
    const story = ps.stories[firstUnread === -1 ? 0 : firstUnread]
    if (!story) return
    void storyThumbUrl(client, me.id, ps.peer.id, story, 720).catch(() => {})
    void storyMediaUrl(client, me.id, ps.peer.id, story).catch(() => {})
  }

  return (
    <div className="stories-row" aria-label="Stories">
      <input ref={fileInputRef} type="file" accept="image/*,video/*" hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) { setPostFile(f); setPostOpen(true) }
          e.target.value = ''
        }} />
      <div className="story-item">
        {/* '+' is a sibling button, not a role=button span nested in
            the ring button (keyboard/SR could never reach it). */}
        <span className="story-own-wrap">
          <button type="button" className="story-ring-wrap" aria-label={own ? 'ကိုယ့် Story ကြည့်မယ်' : 'Story တင်မယ်'}
            onPointerDown={() => { if (own) prefetchFirst(own) }}
            onClick={() => (own ? openViewer(own) : fileInputRef.current?.click())}>
            <span className={`story-ring ${own ? 'seen' : 'none'}`}>
              <Avatar client={client} peer={me} size={54} />
            </span>
          </button>
          <button type="button" className="story-plus" aria-label="Story အသစ် တင်မယ်"
            onClick={() => fileInputRef.current?.click()}>
            <IconPlus />
          </button>
        </span>
        <span className="story-name">ကိုယ့်ဟာ</span>
      </div>
      {items === null && [0, 1, 2].map((i) => (
        <div key={i} className="story-item" aria-hidden="true">
          <span className="story-skeleton" />
          <span className="story-name-skeleton" />
        </div>
      ))}
      {others.map((ps) => {
        const unread = ps.stories.some((s) => s.id > ps.maxReadId)
        return (
          <div key={ps.peer.id} className="story-item">
            <button type="button" className="story-ring-wrap" onClick={() => openViewer(ps)}
              onPointerDown={() => prefetchFirst(ps)} onFocus={() => prefetchFirst(ps)}
              aria-label={`${ps.peer.displayName} ရဲ့ Story ကြည့်မယ်`}>
              <span className={`story-ring ${unread ? 'unread' : 'seen'}`}>
                <Avatar client={client} peer={ps.peer} size={54} />
              </span>
            </button>
            <span className="story-name" title={ps.peer.displayName}>{ps.peer.displayName.split(' ')[0]}</span>
          </div>
        )
      })}

      {loadFailed && items !== null && items.length === 0 && (
        <div className="story-item">
          <button type="button" className="story-archive-btn" aria-label="Story တွေ ထပ်ဖွင့်ကြည့်မယ်"
            onClick={() => void load()}>
            <IconRetry />
          </button>
          <span className="story-name">ထပ်စမ်းမယ်</span>
        </div>
      )}
      <div className="story-item">
        <button type="button" className="story-archive-btn" aria-label="သိမ်းထားတဲ့ Story များ ဖွင့်မယ်"
          onClick={() => setArchiveOpen(true)}>
          <IconArchive />
        </button>
        <span className="story-name">Story သိမ်း</span>
      </div>

      {archiveOpen && (
        <StoryArchiveSheet
          client={client}
          me={me}
          onClose={() => setArchiveOpen(false)}
          onError={props.onError}
          onNotice={props.onNotice}
        />
      )}
      {viewer && viewer.peers[viewer.peerIndex] && (
        <StoryViewer
          client={client}
          me={me}
          peers={viewer.peers}
          peerIndex={viewer.peerIndex}
          storyIndex={viewer.storyIndex}
          onClose={() => { setViewer(null); void load() }}
          onError={props.onError}
          onNotice={props.onNotice}
          onDeleted={() => void load()}
        />
      )}
      {postOpen && postFile && (
        <PostStorySheet
          client={client}
          file={postFile}
          onClose={() => { setPostOpen(false); setPostFile(null) }}
          onPosted={() => { setPostOpen(false); setPostFile(null); props.onNotice('Story တင်ပြီးပြီ။'); void load() }}
          onError={props.onError}
        />
      )}
    </div>
  )
}

function StoryViewer(props: {
  client: TgClient
  me: User
  peers: PeerStories[]
  peerIndex: number
  storyIndex: number
  onClose: () => void
  onError: (s: string | null) => void
  onNotice: (s: string | null) => void
  onDeleted: () => void
  /* Archive grid behind the viewer needs the final pin state. */
  onPinToggled?: (storyId: number, pinned: boolean) => void
}) {
  const [peerIndex, setPeerIndex] = useState(props.peerIndex)
  const [storyIndex, setStoryIndex] = useState(props.storyIndex)
  const [url, setUrl] = useState<string | null>(null)
  const [thumbUrl, setThumbUrl] = useState<string | null>(null)
  const [mediaReady, setMediaReady] = useState(false)
  const [downloadPct, setDownloadPct] = useState<number | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [reply, setReply] = useState('')
  const [replyFocused, setReplyFocused] = useState(false)
  const [sendingReply, setSendingReply] = useState(false)
  const [docHidden, setDocHidden] = useState(() => document.hidden)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  const [reacting, setReacting] = useState(false)
  const reactingRef = useRef(false)
  const [sentReaction, setSentReaction] = useState<string | null>(null)
  /* While the delete request is in flight the confirm sheet stays up
     (busy label) and Back/backdrop must not dismiss it — closing it
     let the user tap to another story, then the success handler
     closed the viewer out from under them. */
  useBackLayer('stories:delete-confirm', 75, confirmDelete, () => {
    if (!deletingRef.current) setConfirmDelete(false)
  })
  const [pinned, setPinned] = useState<boolean | null>(null)
  const [pinning, setPinning] = useState(false)
  const pinningRef = useRef(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const wasPlayingRef = useRef(false)
  const readMarkedRef = useRef<string | null>(null)
  const sendingRef = useRef(false)
  /* Per-story reply drafts + sent reactions for this viewer session:
     navigating away used to wipe a typed reply, a failed send after
     advancing restored the text into the WRONG story's reply box
     (sending it there would reply to that story), and a sent
     reaction's highlight vanished on navigate-back because the
     Story snapshot never updates. */
  const replyDraftsRef = useRef(new Map<string, string>())
  const sentReactionsRef = useRef(new Map<string, string>())
  const pressAtRef = useRef(0)
  const pressPointerRef = useRef<number | null>(null)
  const mediaRetriedRef = useRef<string | null>(null)
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const peerStories = props.peers[peerIndex]
  const peer: Peer | undefined = peerStories?.peer
  const story: Story | undefined = peerStories?.stories[storyIndex]
  const isMine = peer?.id === props.me.id
  const isVideo = story?.media.type === 'video'
  /* Hold-pause is only one reason to stop: typing a reply must not be
     cut off by the 5s timer (it auto-advanced and wiped the draft),
     and a hidden tab/screen-lock must not burn through stories —
     the Date.now timer jumped straight to the next on return. */
  const effPaused = paused || replyFocused || reply.trim() !== '' || docHidden || confirmDelete
  /* Async actions (reaction/reply/pin) capture this key; if the user
     advanced before the request landed, its result must not paint
     onto the next story. */
  const storyKey = peer && story ? `${peer.id}:${story.id}` : ''
  const storyKeyRef = useRef(storyKey)
  storyKeyRef.current = storyKey

  /* Pin what's on screen so cache eviction can't revoke it mid-view. */
  useEffect(() => (url ? pinStoryUrl(url) : undefined), [url])
  useEffect(() => (thumbUrl ? pinStoryUrl(thumbUrl) : undefined), [thumbUrl])

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const next = useCallback(() => {
    if (!peerStories) return
    if (storyIndex + 1 < peerStories.stories.length) setStoryIndex(storyIndex + 1)
    else if (peerIndex + 1 < props.peers.length) { setPeerIndex(peerIndex + 1); setStoryIndex(0) }
    else props.onClose()
  }, [peerStories, storyIndex, peerIndex, props])

  const prev = useCallback(() => {
    if (storyIndex > 0) setStoryIndex(storyIndex - 1)
    else if (peerIndex > 0) {
      const prevPeer = props.peers[peerIndex - 1]
      setPeerIndex(peerIndex - 1)
      setStoryIndex(Math.max(0, prevPeer.stories.length - 1))
    }
  }, [storyIndex, peerIndex, props.peers])

  /* load media + mark read */
  useEffect(() => {
    if (!peer || !story) return
    let cancelled = false
    setUrl(null); setThumbUrl(null); setMediaReady(false); setDownloadPct(null)
    setLoadFailed(false); setProgress(0); setPinned(null)
    const key = `${peer.id}:${story.id}`
    setSentReaction(resolveSentReaction(sentReactionsRef.current.get(key), story.sentReactionEmoji))
    setReply(replyDraftsRef.current.get(key) ?? '')
    setConfirmDelete(false); wasPlayingRef.current = false
    /* An autoplay-fallback mute (or a manual mute) belonged to the
       previous story — it used to stick to every later video. */
    setMuted(false)
    /* Sharp still placeholder first — no more black + bare spinner,
       and the caption waits for the real media (see render). */
    storyThumbUrl(props.client, props.me.id, peer.id, story, 720)
      .then((u) => { if (!cancelled && u) setThumbUrl(u) })
      .catch(() => {})
    storyMediaUrl(props.client, props.me.id, peer.id, story, (pct) => { if (!cancelled) setDownloadPct(pct) })
      .then((u) => { if (!cancelled) setUrl(u) })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer?.id, story?.id])

  /* photo timer */
  useEffect(() => {
    if (!url || !mediaReady || isVideo || effPaused || loadFailed) return
    const started = Date.now() - progress * PHOTO_SECONDS * 1000
    const id = setInterval(() => {
      const p = (Date.now() - started) / (PHOTO_SECONDS * 1000)
      if (p >= 1) { clearInterval(id); next() } else setProgress(p)
    }, 50)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, mediaReady, isVideo, effPaused, loadFailed, peerIndex, storyIndex])

  /* Only mark read once the media is actually on screen, then warm the
     next story so advancing is instant instead of another spinner. */
  useEffect(() => {
    if (!mediaReady || !peer || !story) return
    const key = `${peer.id}:${story.id}`
    if (!isMine && readMarkedRef.current !== key) {
      readMarkedRef.current = key
      props.client.readStories(peer, story.id).catch(() => {})
    }
    const ref = nextStoryRef(props.peers.map((ps) => ps.stories.length), peerIndex, storyIndex)
    if (ref) {
      const np = props.peers[ref.peerIndex]
      const ns = np?.stories[ref.storyIndex]
      if (np && ns) {
        void storyThumbUrl(props.client, props.me.id, np.peer.id, ns, 720).catch(() => {})
        void storyMediaUrl(props.client, props.me.id, np.peer.id, ns).catch(() => {})
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaReady, peerIndex, storyIndex])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !isVideo) return
    if (effPaused) {
      wasPlayingRef.current = !v.paused && !v.ended
      v.pause()
    } else if (!loadPowerPrefs().noAutoplay || wasPlayingRef.current) {
      /* noAutoplay: only resume a video the user actually started —
         this effect used to play() unconditionally, defeating the
         setting (and its native controls) on every video story. */
      void v.play().catch(() => { v.muted = true; setMuted(true); void v.play().catch(() => {}) })
    }
  }, [effPaused, isVideo, url])

  /* Desktop keyboard: arrows move, Escape closes — but never while
     typing a reply (arrows edit text there), and while the delete
     confirm is open Escape closes only the confirm and arrows must
     not navigate away behind it. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (confirmDelete) {
        if (e.key === 'Escape' && !deletingRef.current) setConfirmDelete(false)
        return
      }
      if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') prev()
      else if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, prev, confirmDelete])

  if (!peer || !story) return null

  /* Pointer ownership: a second finger used to overwrite the press
     origin, so the first finger's release navigated (or unpaused)
     from the wrong press. Only the owning pointer drives the stage. */
  const onPointerDown = (e: React.PointerEvent) => {
    if (pressPointerRef.current !== null) return
    pressPointerRef.current = e.pointerId
    pressAtRef.current = Date.now()
    holdTimerRef.current = setTimeout(() => setPaused(true), 220)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (pressPointerRef.current !== e.pointerId) return
    pressPointerRef.current = null
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
    const held = Date.now() - pressAtRef.current
    if (paused) { setPaused(false); return }
    if (held < 250) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const x = (e.clientX - rect.left) / rect.width
      if (x < 0.32) prev()
      else next()
    }
  }
  /* Sliding off / OS interrupting a hold used to leave the story
     paused forever (no pointerup ever arrived on the stage). */
  const onPointerCancel = (e: React.PointerEvent) => {
    if (pressPointerRef.current !== null && pressPointerRef.current !== e.pointerId) return
    pressPointerRef.current = null
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
    setPaused(false)
  }

  const react = async (emoji: string) => {
    /* Double-tap sent duplicates — sentReaction only lands after the
       await, so guard the in-flight window itself. Tapping the
       already-sent reaction again also resent it (the highlight
       never showed, so users tapped to check). */
    if (reactingRef.current || sentReaction === emoji) return
    reactingRef.current = true
    setReacting(true)
    const key = storyKey
    try {
      await props.client.sendStoryReaction({ peerId: peer, storyId: story.id, reaction: emoji, addToRecent: true })
      sentReactionsRef.current.set(key, emoji)
      if (storyKeyRef.current === key) setSentReaction(emoji)
    } catch (e) { props.onError(errorToBurmese(e)) } finally {
      reactingRef.current = false
      setReacting(false)
    }
  }
  const sendReply = async () => {
    const text = reply.trim()
    /* Ref latch: state-only guard let Enter+tap same-tick send twice. */
    if (!text || sendingRef.current) return
    sendingRef.current = true
    /* Draft clears only on success — clearing before the await lost
       the text on any send failure. The draft lives under its own
       story's key: restoring a failed send into the reply box of
       whatever story is now on screen would send it as a reply to
       the wrong story. */
    const key = storyKey
    const rawReply = reply
    setSendingReply(true)
    try {
      await props.client.sendText(peer, text, { replyToStory: story.id })
      /* Only clear what was sent — text typed while the send was in
         flight is a new draft, not part of this message. */
      if (replyDraftsRef.current.get(key) === rawReply) replyDraftsRef.current.delete(key)
      if (storyKeyRef.current === key) setReply((cur) => (cur === rawReply ? '' : cur))
      props.onNotice('Story ကို ပြန်ဖြေပို့ပြီးပြီ။')
    } catch (e) {
      if (!replyDraftsRef.current.get(key)) replyDraftsRef.current.set(key, text)
      if (storyKeyRef.current === key) setReply((cur) => cur || text)
      props.onError(errorToBurmese(e))
    } finally { sendingRef.current = false; setSendingReply(false) }
  }
  const isPinned = pinned ?? story.isPinned
  const togglePin = async () => {
    /* No in-flight guard: a double-tap read the optimistic state,
       computed the opposite target, and raced two requests whose
       landing order could leave server and UI disagreeing. */
    if (pinningRef.current) return
    pinningRef.current = true
    setPinning(true)
    const target = !isPinned
    const key = storyKey
    setPinned(target)
    try {
      await props.client.toggleStoriesPinned({ ids: story.id, pinned: target })
      props.onPinToggled?.(story.id, target)
      props.onNotice(target ? 'Profile မှာ Highlight အဖြစ် ချိတ်ပြီးပြီ။' : 'Highlight ကနေ ဖြုတ်ပြီးပြီ။')
    } catch (e) {
      if (storyKeyRef.current === key) setPinned(!target)
      props.onError(errorToBurmese(e))
    } finally {
      pinningRef.current = false
      setPinning(false)
    }
  }
  const deleteOwn = async () => {
    if (deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    const key = storyKey
    try {
      await props.client.deleteStories({ ids: story.id })
      props.onNotice('Story ဖျက်ပြီးပြီ။')
      props.onDeleted()
      /* Only close if the viewer is still on the deleted story. */
      if (storyKeyRef.current === key) props.onClose()
      else setConfirmDelete(false)
    } catch (e) {
      setConfirmDelete(false)
      props.onError(errorToBurmese(e))
    } finally {
      deletingRef.current = false
      setDeleting(false)
    }
  }

  /* A cached blob that fails to decode used to fail on every reopen
     (cache hit, same broken bytes). Drop it and re-download once;
     only a second failure shows the load-failed screen. */
  const onMediaError = () => {
    if (!url) { setLoadFailed(true); return }
    const key = storyKey
    dropStoryCache(storyMediaCache, `${props.me.id}:${peer.id}:${story.id}`, url)
    if (mediaRetriedRef.current === key) { setLoadFailed(true); return }
    mediaRetriedRef.current = key
    setUrl(null); setMediaReady(false); setDownloadPct(null); setProgress(0)
    storyMediaUrl(props.client, props.me.id, peer.id, story, (pct) => {
      if (storyKeyRef.current === key) setDownloadPct(pct)
    })
      .then((u) => { if (storyKeyRef.current === key) setUrl(u) })
      .catch(() => { if (storyKeyRef.current === key) setLoadFailed(true) })
  }

  return (
    /* Stop click bubbling: opened from the archive sheet, the viewer
       sits inside its .sheet-backdrop, so every tap-to-next/prev (and
       delete-confirm backdrop tap) also fired the backdrop onClose
       and closed the whole archive after one tap. */
    <div className="story-viewer" role="dialog" aria-label="Story" onClick={(e) => e.stopPropagation()}>
      <div className="story-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel} onPointerLeave={onPointerCancel}>
        {thumbUrl && !mediaReady && (
          <img className="story-media story-thumb-placeholder" src={thumbUrl} alt="" draggable={false}
            onError={() => {
              /* Broken placeholder blob: drop it instead of showing a
                 broken-image glyph over black for the whole story. */
              dropStoryCache(storyThumbCache, `${props.me.id}:${peer.id}:${story.id}:720`, thumbUrl)
              setThumbUrl(null)
            }} />
        )}
        {url && !isVideo && (
          <img className="story-media story-media-in" src={url} alt="Story" draggable={false}
            onLoad={() => setMediaReady(true)} onError={onMediaError} />
        )}
        {url && isVideo && (
          <video ref={videoRef} className="story-media story-media-in" src={url} poster={thumbUrl ?? undefined}
            preload="auto" playsInline autoPlay={!loadPowerPrefs().noAutoplay} controls={loadPowerPrefs().noAutoplay} muted={muted}
            /* noAutoplay native controls live in the bottom strip —
               taps there used to bubble to the stage and next()/prev()
               instead of play/seek/mute. Keep stage tap-nav elsewhere. */
            onPointerDown={(e) => {
              if (!loadPowerPrefs().noAutoplay) return
              const r = e.currentTarget.getBoundingClientRect()
              if (e.clientY > r.bottom - 76) e.stopPropagation()
            }}
            onPointerUp={(e) => {
              if (!loadPowerPrefs().noAutoplay) return
              const r = e.currentTarget.getBoundingClientRect()
              if (e.clientY > r.bottom - 76) e.stopPropagation()
            }}
            onCanPlay={() => setMediaReady(true)}
            onError={onMediaError}
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (v.duration > 0) setProgress(clampProgress(v.currentTime / v.duration))
            }}
            onEnded={next} />
        )}
        {!mediaReady && !loadFailed && (
          <div className="story-loading story-loading-pill" role="status" aria-label="Story ဖွင့်နေတယ်">
            <div className="spinner" />
            {downloadPct !== null && downloadPct < 100 && <span>{downloadPct}%</span>}
          </div>
        )}
        {loadFailed && (
          <div className="story-loading">
            <p>Story ဖွင့်လို့မရဘူး။ သက်တမ်းကုန်သွားတာ ဖြစ်နိုင်တယ်။</p>
            {/* Stop pointer bubbling: the stage tap handler also called
                next(), so one tap skipped two stories. */}
            <button type="button" className="btn-secondary"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={next}>နောက်တစ်ခု</button>
          </div>
        )}
        <div className="story-top">
          <div className="story-bars">
            {peerStories.stories.map((s, i) => (
              <span key={s.id} className="story-bar">
                <span style={{ width: `${i < storyIndex ? 100 : i === storyIndex ? clampProgress(progress) * 100 : 0}%` }} />
              </span>
            ))}
          </div>
          <div className="story-head">
            <Avatar client={props.client} peer={peer} size={36} />
            <span className="story-head-main">
              <strong title={peer.displayName}>{isMine ? 'ကိုယ့် Story' : peer.displayName}</strong>
              <span>{timeAgo(story.date)}</span>
            </span>
            {isVideo && url && (
              <button type="button" className="viewer-close story-head-btn" aria-label={muted ? 'အသံဖွင့်မယ်' : 'အသံပိတ်မယ်'}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={() => {
                  const v = videoRef.current
                  if (v) { v.muted = !v.muted; setMuted(v.muted) }
                }}>
                {muted ? <IconMute /> : <IconVolume />}
              </button>
            )}
            {isMine && (
              <button type="button" className="viewer-close story-head-btn" aria-pressed={isPinned} disabled={pinning}
                aria-label={isPinned ? 'Highlight ကနေ ဖြုတ်မယ်' : 'Highlight အဖြစ် ချိတ်မယ်'}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={() => void togglePin()}>
                <IconPin filled={isPinned} />
              </button>
            )}
            {isMine && (
              <button type="button" className="viewer-close story-head-btn" aria-label="Story ဖျက်မယ်"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={() => setConfirmDelete(true)}>
                <IconTrash />
              </button>
            )}
            <button type="button" className="viewer-close story-head-btn" aria-label="ပိတ်မယ်"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={props.onClose}>
              <IconClose />
            </button>
          </div>
        </div>
        {story.caption && mediaReady && <div className="story-caption">{story.caption}</div>}
        {paused && <div className="story-paused">ခဏရပ်ထားတယ်</div>}
      </div>
      {!isMine && (
        <div className="story-actions">
          {/* Aiming at a reaction must not let the photo timer advance
              the story mid-tap — hold pauses like holding the stage. */}
          <div className="story-reactions"
            onPointerDown={() => setPaused(true)}
            onPointerUp={() => setPaused(false)}
            onPointerLeave={() => setPaused(false)}
            onPointerCancel={() => setPaused(false)}>
            {REACTIONS.map((e) => (
              <button key={e} type="button" className={sentReaction === e ? 'sent' : ''}
                disabled={reacting} aria-pressed={sentReaction === e}
                aria-label={`Reaction ${e}`} onClick={() => void react(e)}>{e}</button>
            ))}
          </div>
          <div className="story-reply">
            <input value={reply} maxLength={4096}
              onChange={(e) => {
                setReply(e.target.value)
                if (e.target.value) replyDraftsRef.current.set(storyKey, e.target.value)
                else replyDraftsRef.current.delete(storyKey)
              }}
              onFocus={() => setReplyFocused(true)} onBlur={() => setReplyFocused(false)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) void sendReply() }}
              placeholder="ပြန်ဖြေရေးပါ…" aria-label="Story ကို ပြန်ဖြေမယ်" />
            <button type="button" className="btn-secondary story-reply-btn" disabled={!reply.trim() || sendingReply}
              onClick={() => void sendReply()}>{sendingReply ? 'ပို့နေတယ်…' : 'ပို့မယ်'}</button>
          </div>
        </div>
      )}
      {confirmDelete && (
        <div className="sheet-backdrop" onClick={() => { if (!deleting) setConfirmDelete(false) }}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}
            role="alertdialog" aria-modal="true" aria-label="ဒီ Story ကို ဖျက်မှာ သေချာလား">
            <p className="confirm-text">ဒီ Story ကို ဖျက်မှာ သေချာလား။ ပြန်ယူလို့ မရတော့ဘူး။</p>
            <button type="button" className="btn-primary btn-danger" disabled={deleting}
              onClick={() => void deleteOwn()}>{deleting ? 'ဖျက်နေတယ်…' : 'ဖျက်မယ်'}</button>
            <button type="button" className="btn-ghost" autoFocus disabled={deleting}
              onClick={() => setConfirmDelete(false)}>မဖျက်တော့ဘူး</button>
          </div>
        </div>
      )}
    </div>
  )
}

function StoryThumb(props: { client: TgClient; me: User; story: Story }) {
  const cacheKey = `${props.me.id}:${props.me.id}:${props.story.id}:360`
  const [url, setUrl] = useState<string | null>(
    () => lruGet(storyThumbCache, cacheKey) ?? null,
  )
  const [retry, setRetry] = useState(0)
  /* Pin while mounted: the grid grows unbounded (30/page) past the
     60-entry cache, and eviction used to revoke mounted cells. */
  useEffect(() => (url ? pinStoryUrl(url) : undefined), [url])
  useEffect(() => {
    if (url) return
    let cancelled = false
    storyThumbUrl(props.client, props.me.id, props.me.id, props.story)
      .then((u) => { if (!cancelled && u) setUrl(u) })
      .catch(() => { /* placeholder stays */ })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.story.id, retry])
  if (!url) return <span className="story-thumb-empty" aria-hidden="true" />
  return (
    <img className="story-thumb-img" src={url} alt="" draggable={false} loading="lazy"
      onError={() => {
        /* A dead blob (revoked before the pin landed) used to stay
           broken for the life of the mount — drop it from the cache
           and refetch once. */
        if (retry >= 1) return
        if (storyThumbCache.get(cacheKey) === url) storyThumbCache.delete(cacheKey)
        setUrl(null)
        setRetry(retry + 1)
      }} />
  )
}

function StoryArchiveSheet(props: {
  client: TgClient
  me: User
  onClose: () => void
  onError: (s: string | null) => void
  onNotice: (s: string | null) => void
}) {
  const [tab, setTab] = useState<'pinned' | 'archived'>('archived')
  const [list, setList] = useState<Story[] | null>(null)
  const [nextOffset, setNextOffset] = useState<number | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const busyRef = useRef(false)
  /* Final pin state per story from toggles inside the viewer,
     applied to the grid when the viewer closes. */
  const pinChangesRef = useRef(new Map<number, boolean>())
  useBackLayer('stories:archive-viewer', 70, viewIndex !== null, () => setViewIndex(null))

  /* Sequence guard: a slow previous-tab response used to overwrite
     the new tab's list (and its nextOffset) when it finally landed. */
  const loadSeqRef = useRef(0)
  const load = useCallback(async (kind: 'pinned' | 'archived', offsetId?: number) => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    try {
      const page = await props.client.getProfileStories(props.me, { kind, limit: 30, offsetId })
      if (seq !== loadSeqRef.current) return
      setList((prev) => (offsetId === undefined ? [...page] : appendUniqueById(prev ?? [], [...page])))
      setNextOffset(page.next)
      setFailed(false)
    } catch {
      if (seq !== loadSeqRef.current) return
      if (offsetId === undefined) { setList([]); setFailed(true) }
      else props.onError('နောက်ထပ် Story တွေ ဖွင့်လို့မရဘူး။ ထပ်ကြိုးစားကြည့်ပါ။')
    } finally {
      if (seq === loadSeqRef.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.client, props.me])

  useEffect(() => { setList(null); setNextOffset(undefined); void load(tab) }, [tab, load])

  const togglePin = async (story: Story) => {
    /* Ref, not busyId state: two same-tick taps on different rows
       both saw busyId === null. Other rows' buttons are disabled
       while busy instead of silently no-oping. */
    if (busyRef.current) return
    busyRef.current = true
    const target = tab === 'archived'
    setBusyId(story.id)
    try {
      await props.client.toggleStoriesPinned({ ids: story.id, pinned: target })
      /* A load-more page fetched before the toggle could re-append
         the removed story; invalidate it (button stays for retry). */
      loadSeqRef.current += 1
      setLoading(false)
      setList((prev) => (prev ?? []).filter((s) => s.id !== story.id))
      props.onNotice(target ? 'Profile မှာ Highlight အဖြစ် ချိတ်ပြီးပြီ။' : 'Highlight ကနေ ဖြုတ်ပြီးပြီ။ Archive ထဲ ပြန်ရောက်သွားမယ်။')
    } catch (e) {
      props.onError(errorToBurmese(e))
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  const fakePeers = list && list.length
    ? [{ peer: props.me, stories: list, maxReadId: Number.MAX_SAFE_INTEGER } as unknown as PeerStories]
    : []

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet story-archive-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>ကိုယ့် Story များ</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <div className="segmented" role="group" aria-label="Story အမျိုးအစား">
          <button type="button" aria-pressed={tab === 'archived'} className={tab === 'archived' ? 'active' : ''}
            onClick={() => setTab('archived')}>သိမ်းထားတဲ့ Story</button>
          <button type="button" aria-pressed={tab === 'pinned'} className={tab === 'pinned' ? 'active' : ''}
            onClick={() => setTab('pinned')}>ချိတ်ထားတဲ့ Story</button>
        </div>
        <p className="sheet-hint">
          {tab === 'archived'
            ? 'သက်တမ်းကုန်သွားတဲ့ ကိုယ့် Story တွေ ဒီမှာ သိမ်းထားတယ်။ Pin ချိတ်ရင် Profile မှာ Highlight အဖြစ် လူတိုင်း မြင်ရမယ်။'
            : 'Profile မှာ ချိတ်ထားတဲ့ Highlight Story တွေပါ။ ဖြုတ်လိုက်ရင် သိမ်းထားတဲ့ထဲ ပြန်ရောက်သွားမယ်။'}
        </p>
        {list === null && <div className="story-archive-loading"><div className="spinner" /></div>}
        {failed && (
          <div className="story-archive-empty">
            <p>Story တွေ ဖွင့်လို့မရဘူး။</p>
            <button type="button" className="btn-secondary" onClick={() => void load(tab)}>ထပ်ကြိုးစားမယ်</button>
          </div>
        )}
        {list !== null && !failed && list.length === 0 && (
          <p className="story-archive-empty">
            {tab === 'archived' ? 'သိမ်းထားတဲ့ Story မရှိသေးဘူး။ Story တင်ပြီး သက်တမ်းကုန်ရင် ဒီမှာ ပေါ်လာမယ်။' : 'Highlight မချိတ်ရသေးဘူး။ သိမ်းထားတဲ့ထဲက Story ကို Pin ချိတ်ကြည့်ပါ။'}
          </p>
        )}
        {list !== null && list.length > 0 && (
          <div className="story-archive-grid">
            {list.map((story, i) => (
              <div key={story.id} className="story-archive-cell">
                <button type="button" className="story-archive-thumb" onClick={() => setViewIndex(i)}
                  aria-label={`${storyDateLabel(story.date)} Story ကြည့်မယ်`}>
                  <StoryThumb client={props.client} me={props.me} story={story} />
                  {story.media.type === 'video' && <span className="story-archive-play"><IconPlay /></span>}
                  {story.isActive && <span className="story-archive-live">အခု ပြနေတယ်</span>}
                </button>
                <span className="story-archive-date">{storyDateLabel(story.date)}</span>
                <button type="button" className="story-archive-pin" disabled={busyId !== null}
                  aria-label={tab === 'archived' ? 'Highlight အဖြစ် ချိတ်မယ်' : 'Highlight ကနေ ဖြုတ်မယ်'}
                  onClick={() => void togglePin(story)}>
                  <IconPin filled={tab === 'pinned'} />
                  {busyId === story.id ? '…' : tab === 'archived' ? 'ချိတ်မယ်' : 'ဖြုတ်မယ်'}
                </button>
              </div>
            ))}
          </div>
        )}
        {nextOffset !== undefined && (
          <button type="button" className="btn-secondary" disabled={loading}
            onClick={() => void load(tab, nextOffset)}>
            {loading ? 'ဖွင့်နေတယ်…' : 'နောက်ထပ် ကြည့်မယ်'}
          </button>
        )}
      </div>
      {viewIndex !== null && fakePeers.length > 0 && (
        <StoryViewer
          client={props.client}
          me={props.me}
          peers={fakePeers}
          peerIndex={0}
          storyIndex={Math.min(viewIndex, (list?.length ?? 1) - 1)}
          onClose={() => {
            setViewIndex(null)
            /* Viewer pin/unpin must show in the grid behind it. */
            const changes = pinChangesRef.current
            pinChangesRef.current = new Map()
            if (changes.size) setList((prev) => (prev ? filterArchiveAfterViewer(prev, tab, changes) : prev))
          }}
          onError={props.onError}
          onNotice={props.onNotice}
          onPinToggled={(id, pinned) => { pinChangesRef.current.set(id, pinned) }}
          onDeleted={() => { pinChangesRef.current = new Map(); setViewIndex(null); void load(tab) }}
        />
      )}
    </div>
  )
}

function PostStorySheet(props: {
  client: TgClient
  file: File
  onClose: () => void
  onPosted: () => void
  onError: (s: string | null) => void
}) {
  const [caption, setCaption] = useState('')
  const [privacy, setPrivacy] = useState<PrivacyChoice>('contacts')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [uploadPct, setUploadPct] = useState<number | null>(null)
  /* useState initializer, not useRef(createObjectURL(...)): the ref
     argument re-ran every render, leaking a blob URL per caption
     keystroke that was never revoked. */
  const [previewUrl] = useState(() => URL.createObjectURL(props.file))
  const isVideo = props.file.type.startsWith('video/')
  /* Back during upload hits this no-op layer (66 > post sheet 65)
     instead of closing the sheet mid-post. */
  useBackLayer('stories:post-busy', 66, busy, () => {})

  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl])

  const post = async () => {
    /* Ref latch + snapshot: state-only busy let a same-tick double
       tap upload and post the story twice. */
    if (busyRef.current) return
    busyRef.current = true
    const file = props.file
    const captionText = caption.trim()
    const privacyChoice = privacy
    setBusy(true); setUploadPct(0)
    try {
      const can = await props.client.canSendStory('me').catch(() => true as const)
      if (can !== true) {
        props.onError('ဒီအကောင့်နဲ့ Story တင်လို့မရသေးဘူး။')
        return
      }
      let media = isVideo
        ? InputMedia.video(file, { supportsStreaming: true })
        : InputMedia.photo(file)
      if (isVideo) {
        const dims = await new Promise<{ w: number; h: number; d: number }>((resolve) => {
          const v = document.createElement('video')
          v.preload = 'metadata'
          /* Some codecs never fire loadedmetadata/error — without a
             timeout the post hung on တင်နေတယ်… forever. */
          const timer = setTimeout(() => resolve({ w: 0, h: 0, d: 0 }), 3000)
          const done = (r: { w: number; h: number; d: number }) => { clearTimeout(timer); resolve(r) }
          v.onloadedmetadata = () => done({ w: v.videoWidth, h: v.videoHeight, d: Math.round(v.duration) })
          v.onerror = () => done({ w: 0, h: 0, d: 0 })
          v.src = previewUrl
        })
        media = InputMedia.video(file, {
          supportsStreaming: true,
          ...sanitizeVideoDims(dims.w, dims.h, dims.d),
        })
      }
      const uploaded = await props.client.uploadMedia(media, {
        progressCallback: (done, total) => setUploadPct(total ? Math.round((done / total) * 100) : null),
      })
      const rules = privacyChoice === 'everyone'
        ? [PrivacyRule.allow.all]
        : privacyChoice === 'contacts'
          ? [PrivacyRule.allow.contacts]
          : [PrivacyRule.allow.closeFriends]
      await props.client.sendStory({
        media: uploaded.inputMedia,
        caption: captionText || undefined,
        privacyRules: rules,
      })
      props.onPosted()
    } catch (e) {
      const text = String((e as { text?: string })?.text ?? e)
      if (/PREMIUM|STORIES_TOO_MUCH|BOOST/i.test(text)) {
        props.onError('Story တင်တာ ကန့်သတ်ချက်ထိသွားတယ်။ Premium လိုတာ ဒါမှမဟုတ် ဒီနေ့ တင်ထားတာ များသွားတာ ဖြစ်နိုင်တယ်။')
      } else {
        props.onError(errorToBurmese(e))
      }
    } finally {
      busyRef.current = false
      setBusy(false); setUploadPct(null)
    }
  }

  return (
    /* No close while uploading: the upload kept going behind the
       closed sheet and posted anyway, looking like a cancel that
       didn't cancel. Inputs lock too — caption/privacy are read
       after the upload await, so mid-upload edits changed the post. */
    <div className="sheet-backdrop" onClick={() => { if (!busy) props.onClose() }}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>Story တင်မယ်</strong>
          <button type="button" className="clear-btn" disabled={busy} onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {isVideo
          ? <video className="preview-media story-preview" src={previewUrl} controls playsInline />
          : <img className="preview-media story-preview" src={previewUrl} alt="" />}
        <input className="sheet-input" value={caption} disabled={busy} onChange={(e) => setCaption(e.target.value)}
          placeholder="စာသား ထည့်ချင်ရင် ရေးပါ" aria-label="Story စာသား" maxLength={2048} />
        <p className="sheet-section">ဘယ်သူတွေ မြင်ရမလဲ</p>
        <div className="segmented" role="group" aria-label="ဘယ်သူတွေ မြင်ရမလဲ">
          {([['everyone', 'လူတိုင်း'], ['contacts', 'အဆက်အသွယ်'], ['closeFriends', 'ရင်းနှီးသူ']] as [PrivacyChoice, string][]).map(([v, label]) => (
            <button key={v} type="button" className={privacy === v ? 'active' : ''} disabled={busy}
              aria-pressed={privacy === v} onClick={() => setPrivacy(v)}>{label}</button>
          ))}
        </div>
        {busy && uploadPct !== null && (
          <div className="upload-progress" role="progressbar" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${uploadPct}%` }} />
          </div>
        )}
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void post()}>
          {busy ? (uploadPct !== null && uploadPct < 100 ? `တင်နေတယ်… ${uploadPct}%` : 'တင်နေတယ်…') : 'Story တင်မယ်'}
        </button>
      </div>
    </div>
  )
}
