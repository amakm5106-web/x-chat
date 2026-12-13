import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Avatar } from './avatar'
import type { DialogItem } from './appcore'
import { parsePeer } from '@mtcute/web'
import {
  collapseNewsAlbums, discoveryQueries, formatNewsViews, mergeNewsPosts,
  newsChannelColor, newsPullShouldRefresh, newsRelativeTime,
  newsSearchMatches, newsTextNeedsShowMore, parseNewsAdded,
  rankDiscoveryChannels, rankForYouPosts, selectNewsChannels,
  serializeNewsAdded, toggleNewsAdded,
  type NewsAddedChannel,
} from './newscore'
import { CommentBar, CommentsSheet } from './comments'
import { pickThumbIndex } from './storycore'
import {
  errorToBurmese, mediaLabel,
  type Message, type Peer, type TgClient,
} from './telegram'
import { IconClose, IconExpand, IconEye, IconPlay, IconPlus, IconSearch, RichText } from './ui'
import { XsiteVerifiedBadge, isXsiteUsername } from './xsiterow'
import { useBackLayer } from './backnav'

/* News tab, official-Telegram layout: filter icon left, a centred
   For you | Added segmented pill, expand/compact icon right, a
   Search pill under it, then flat posts (avatar + coloured channel
   name, eye views + relative time on the right, clamped text with
   Show more/less, media below the text, hairline divider).
   For you = subscribed channels + recommended ones (mtcute
   getSimilarChannels from the freshest subscriptions, plus
   @xsitemm preview as before — never a silent join). Added = only
   the channels the user added to News, persisted per account in
   localStorage; default is every subscribed channel. Tapping a
   post opens the channel at that post. */

const CHANNEL_CAP = 30
const RECOMMENDED_CAP = 16
const SIMILAR_SEEDS = 5
const PAGE_PER_CHANNEL = 5
const PAGE_PER_RECOMMENDED = 3
const FETCH_CONCURRENCY = 6
const XSITE_USERNAME = 'xsitemm'

type NewsTab = 'foryou' | 'added'

interface ChannelSource {
  peer: Peer
  peerId: number
  kind: 'channel'
  username: string | null
  lastTime: number
  /** Subscribed, recommended (similar/preview), or added-only. */
  origin: 'subscribed' | 'recommended' | 'added'
  pageSize: number
  /** Subscriber count when known; ranks discovery candidates. */
  members?: number | null
}

function isBroadcast(peer: Peer): boolean {
  return peer.type === 'chat'
    && (peer.chatType === 'channel' || peer.chatType === 'gigagroup')
}

function membersOf(peer: Peer): number | null {
  if (peer.type !== 'chat') return null
  const raw = peer.raw as { participantsCount?: number }
  return typeof raw.participantsCount === 'number'
    ? raw.participantsCount
    : peer.membersCount
}

function sourceFromDialog(d: DialogItem): ChannelSource | null {
  if (d.kind !== 'channel' || !isBroadcast(d.peer)) return null
  return {
    peer: d.peer, peerId: d.peerId, kind: 'channel',
    username: d.username, lastTime: d.lastMessage?.date.getTime() ?? 0,
    origin: 'subscribed', pageSize: PAGE_PER_CHANNEL,
  }
}

const addedKey = (accountId: number) => `xchat-news-added-v1:${accountId}`
const EXPANDED_KEY = 'xchat-news-expanded'

function loadAdded(accountId: number): NewsAddedChannel[] | null {
  try {
    return parseNewsAdded(localStorage.getItem(addedKey(accountId)))
  } catch {
    return null
  }
}

/* Run channel history fetches a few at a time: 40 parallel requests
   would invite flood waits, one-by-one would take forever. */
async function inBatches<T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.allSettled(items.slice(i, i + size).map(fn)))
  }
  return out
}

const IconNewsEmpty = () => (
  <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v13.5a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 17.5Z" />
    <path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H19" />
    <path d="M8 8h7M8 11.5h5" />
  </svg>
)

/* Sliders/filter glyph, same thin-line style as ui.tsx icons. */
const IconNewsFilter = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2.2" />
    <circle cx="9" cy="17" r="2.2" />
  </svg>
)

/* Small thumbnail only (never the full photo), fetched lazily when
   the post nears the viewport. Spoiler / self-destructing media is
   never fetched. */
function NewsPhoto(props: { client: TgClient; msg: Message; albumCount: number }) {
  const { client, msg } = props
  const media = msg.media
  const [url, setUrl] = useState<string | null>(null)
  const [near, setNear] = useState(false)
  const boxRef = useRef<HTMLSpanElement>(null)

  const visual = media && (media.type === 'photo' || media.type === 'video')
    && !media.ttlSeconds && !media.hasSpoiler
    ? media
    : media?.type === 'webpage' && media.preview.photo
      ? media.preview.photo
      : null
  const label = mediaLabel(msg)

  useEffect(() => {
    const el = boxRef.current
    if (!el || near) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true)
    }, { rootMargin: '500px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near])

  useEffect(() => {
    if (!near || !visual) return
    let cancelled = false
    let objectUrl: string | null = null
    const thumbs = visual.thumbnails ?? []
    const idx = pickThumbIndex(
      thumbs.map((t) => ({ width: t.width, height: t.height, type: t.type, isVideo: t.isVideo })),
      480,
    )
    /* No usable still: photos fall back to the file itself, a video
       never downloads whole just to paint a feed post. */
    const target = idx >= 0 ? thumbs[idx]
      : visual.type === 'photo' ? visual : null
    if (!target) return
    client.downloadAsBuffer(target as never)
      .then((buf) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' }))
        setUrl(objectUrl)
      })
      .catch(() => { /* placeholder stays */ })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, msg.chat.id, msg.id, near])

  if (!media || media.type === 'webpage' && !visual && !msg.text?.trim()) {
    return label && !msg.text?.trim()
      ? <span className="news-media-label">{label}</span>
      : null
  }
  if (!visual) {
    return label ? <span className="news-media-label">{label}</span> : null
  }
  const w = 'width' in visual ? visual.width : 0
  const h = 'height' in visual ? visual.height : 0
  const ratio = w > 0 && h > 0
    ? Math.min(1.9, Math.max(0.62, w / h))
    : 4 / 3
  return (
    <span ref={boxRef} className="news-photo" style={{ aspectRatio: String(ratio) }}>
      {url
        ? <img src={url} alt="" loading="lazy" onError={() => setUrl(null)} />
        : <span className="news-photo-ph" aria-hidden="true">{label}</span>}
      {media.type === 'video' && (
        <span className="news-photo-badge"><IconPlay size={13} />ဗီဒီယို</span>
      )}
      {props.albumCount > 1 && (
        <span className="news-photo-badge news-album-badge">
          ဓာတ်ပုံ {props.albumCount} ပုံ
        </span>
      )}
    </span>
  )
}

export function NewsFeed(props: {
  client: TgClient
  accountId: number
  dialogs: DialogItem[]
  archivedDialogs: DialogItem[] | null
  resetSignal?: number
  onClose: () => void
  onOpenMessage: (msg: Message) => void
  onTgLink?: (url: string) => void
}) {
  const { client, accountId } = props
  const [tab, setTab] = useState<NewsTab>('foryou')
  const [query, setQuery] = useState('')
  const [expandedDisplay, setExpandedDisplay] = useState(() => {
    try { return localStorage.getItem(EXPANDED_KEY) === 'on' } catch { return false }
  })
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterQuery, setFilterQuery] = useState('')
  const [posts, setPosts] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [partial, setPartial] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [pullPx, setPullPx] = useState(0)
  const [subscribed, setSubscribed] = useState<ChannelSource[]>([])
  const [recommendedCount, setRecommendedCount] = useState<number | null>(null)
  const [addedStored, setAddedStored] = useState<NewsAddedChannel[] | null>(
    () => loadAdded(accountId),
  )
  const [expandedPosts, setExpandedPosts] = useState<ReadonlySet<string>>(new Set())
  const [commentMsg, setCommentMsg] = useState<Message | null>(null)
  useBackLayer('news:filter', 65, filterOpen, () => setFilterOpen(false))
  useBackLayer('news:comments', 66, !!commentMsg, () => setCommentMsg(null))
  const [commentNotice, setCommentNotice] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const runRef = useRef(0)
  const busyRef = useRef(false)
  const channelsRef = useRef<ChannelSource[]>([])
  const peerByIdRef = useRef(new Map<number, ChannelSource>())
  const cursorsRef = useRef(new Map<number, { id: number; date: Date }>())
  const exhaustedRef = useRef(new Set<number>())
  const dialogsRef = useRef(props.dialogs)
  dialogsRef.current = props.dialogs
  const archivedRef = useRef(props.archivedDialogs)
  archivedRef.current = props.archivedDialogs
  const addedStoredRef = useRef(addedStored)
  addedStoredRef.current = addedStored
  const subscribedRef = useRef(subscribed)
  subscribedRef.current = subscribed
  const tabRef = useRef(tab)
  tabRef.current = tab

  const subscribedIds = useMemo(
    () => new Set(subscribed.map((c) => c.peerId)),
    [subscribed],
  )
  /* Default Added = every subscribed channel, until the user
     customises it (then the stored list is the truth). */
  const addedIds = useMemo(
    () => addedStored
      ? new Set(addedStored.map((c) => c.id))
      : subscribedIds,
    [addedStored, subscribedIds],
  )
  const addedIdsRef = useRef(addedIds)
  addedIdsRef.current = addedIds

  const saveAdded = useCallback((list: NewsAddedChannel[]) => {
    setAddedStored(list)
    addedStoredRef.current = list
    try {
      localStorage.setItem(addedKey(accountId), serializeNewsAdded(list))
    } catch { /* storage blocked: choice still applies this session */ }
  }, [accountId])

  const computeHasMore = useCallback((forTab: NewsTab) => channelsRef.current.some(
    (c) => (forTab === 'foryou' || addedIdsRef.current.has(c.peerId))
      && !exhaustedRef.current.has(c.peerId)
      && cursorsRef.current.has(c.peerId),
  ), [])

  /* Subscribed channels: the loaded dialog rows plus a wider dialog
     sweep (channels beyond the chat list's first page still count).
     Recommended: similar channels to the freshest subscriptions
     (mtcute getSimilarChannels — only channels not subscribed to),
     plus @xsitemm resolved directly so it appears joined or not.
     Added-only channels (added from recommendations earlier) are
     re-resolved by username/id so Added keeps working. */
  const resolveChannels = useCallback(async (): Promise<{
    subscribedAll: ChannelSource[]
    fetchList: ChannelSource[]
    recommended: number
    sweepFailed: boolean
  }> => {
    const sources: ChannelSource[] = []
    for (const d of [...dialogsRef.current, ...(archivedRef.current ?? [])]) {
      const s = sourceFromDialog(d)
      if (s) sources.push(s)
    }
    const sweep = async (archived: 'exclude' | 'only') => {
      for await (const d of client.iterDialogs({ limit: 100, archived })) {
        if (!isBroadcast(d.peer)) continue
        sources.push({
          peer: d.peer, peerId: d.peer.id, kind: 'channel',
          username: d.peer.username,
          lastTime: d.lastMessage?.date.getTime() ?? 0,
          origin: 'subscribed', pageSize: PAGE_PER_CHANNEL,
        })
      }
    }
    const settled = await Promise.allSettled([sweep('exclude'), sweep('only')])
    const sweepFailed = settled.some((r) => r.status === 'rejected')
    const subscribedAll = selectNewsChannels(sources, 1000)
    const subIds = new Set(subscribedAll.map((c) => c.peerId))
    const subscribedFetch = selectNewsChannels(sources, CHANNEL_CAP, XSITE_USERNAME)
      .filter((c) => subIds.has(c.peerId))

    const recommendedPool: ChannelSource[] = []
    if (!subscribedAll.some(
      (c) => c.username?.toLowerCase() === XSITE_USERNAME,
    )) {
      try {
        const peer = await client.getPeer(XSITE_USERNAME)
        if (isBroadcast(peer) && !subIds.has(peer.id)) {
          recommendedPool.push({
            peer, peerId: peer.id, kind: 'channel',
            username: peer.username, lastTime: 0,
            origin: 'recommended', pageSize: PAGE_PER_RECOMMENDED,
            members: membersOf(peer),
          })
        }
      } catch { /* preview unavailable: similar channels may still load */ }
    }
    const seeds = subscribedFetch.slice(0, SIMILAR_SEEDS)
    const similar = await Promise.allSettled(
      seeds.map((s) => client.getSimilarChannels(s.peer)),
    )
    for (const r of similar) {
      if (r.status !== 'fulfilled') continue
      for (const peer of r.value) {
        if (!isBroadcast(peer)) continue
        recommendedPool.push({
          peer, peerId: peer.id, kind: 'channel',
          username: peer.username, lastTime: 0,
          origin: 'recommended', pageSize: PAGE_PER_RECOMMENDED,
        })
      }
    }
    /* Public-search discovery beyond similar channels: contacts.search
       (broadcasts only) for Myanmar terms + words from joined channel
       titles. This is the only public route MTProto exposes; there is
       no server For-you feed for third-party clients. */
    const queries = discoveryQueries(
      subscribedFetch.map((c) => ({ name: c.peer.displayName, username: c.username })),
    )
    const searched = await Promise.allSettled(queries.map((q) =>
      client.call({ _: 'contacts.search', q, limit: 20, broadcasts: true })))
    for (const r of searched) {
      if (r.status !== 'fulfilled') continue
      const found = r.value as unknown as { chats?: unknown[] }
      for (const raw of found.chats ?? []) {
        try {
          const peer = parsePeer(raw as never)
          if (!isBroadcast(peer)) continue
          recommendedPool.push({
            peer, peerId: peer.id, kind: 'channel',
            username: peer.username, lastTime: 0,
            origin: 'recommended', pageSize: PAGE_PER_RECOMMENDED,
            members: membersOf(peer),
          })
        } catch { /* unparsable peer: skip */ }
      }
    }
    const recommended = rankDiscoveryChannels(
      recommendedPool, subIds, RECOMMENDED_CAP,
    )

    const known = new Map<number, ChannelSource>()
    for (const c of [...subscribedFetch, ...recommended]) known.set(c.peerId, c)
    const addedExtra: ChannelSource[] = []
    for (const a of (addedStoredRef.current ?? []).slice(0, 40)) {
      if (known.has(a.id)) continue
      const sub = subscribedAll.find((c) => c.peerId === a.id)
      if (sub) { addedExtra.push(sub); known.set(a.id, sub); continue }
      try {
        const peer = a.username
          ? await client.getPeer(a.username)
          : await client.getPeer(a.id as never)
        if (isBroadcast(peer)) {
          const src: ChannelSource = {
            peer, peerId: peer.id, kind: 'channel',
            username: peer.username, lastTime: 0,
            origin: 'added', pageSize: PAGE_PER_CHANNEL,
          }
          addedExtra.push(src)
          known.set(a.id, src)
        }
      } catch { /* channel gone/private now: row stays in the filter sheet */ }
    }

    return {
      subscribedAll,
      fetchList: [...subscribedFetch, ...recommended, ...addedExtra],
      recommended: recommended.length,
      sweepFailed,
    }
  }, [client])

  const fetchPage = useCallback(async (
    channels: ChannelSource[],
    older: boolean,
  ): Promise<{ posts: Message[]; failures: number }> => {
    const targets = older
      ? channels.filter((c) => !exhaustedRef.current.has(c.peerId)
        && cursorsRef.current.has(c.peerId))
      : channels
    const results = await inBatches(targets, FETCH_CONCURRENCY, async (c) => {
      const cursor = older ? cursorsRef.current.get(c.peerId) : undefined
      const history = await client.getHistory(c.peer, cursor
        ? {
          limit: c.pageSize,
          offset: { id: cursor.id, date: Math.floor(cursor.date.getTime() / 1000) },
        }
        : { limit: c.pageSize })
      const raw = cursor ? history.filter((m) => m.id < cursor.id) : [...history]
      const oldest = raw[raw.length - 1]
      if (oldest) {
        cursorsRef.current.set(c.peerId, { id: oldest.id, date: oldest.date })
      }
      if (raw.length < c.pageSize) exhaustedRef.current.add(c.peerId)
      return raw.filter((m) => !m.isService && (m.text?.trim() || m.media))
    })
    const fresh: Message[] = []
    let failures = 0
    for (const r of results) {
      if (r.status === 'fulfilled') fresh.push(...r.value)
      else failures += 1
    }
    return { posts: fresh, failures }
  }, [client])

  const load = useCallback(async (refresh: boolean) => {
    if (busyRef.current) return
    busyRef.current = true
    const run = ++runRef.current
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const {
        subscribedAll, fetchList, recommended, sweepFailed,
      } = await resolveChannels()
      if (runRef.current !== run) return
      setSubscribed(subscribedAll)
      subscribedRef.current = subscribedAll
      setRecommendedCount(recommended)
      channelsRef.current = fetchList
      peerByIdRef.current = new Map(
        [...subscribedAll, ...fetchList].map((c) => [c.peerId, c]),
      )
      cursorsRef.current = new Map()
      exhaustedRef.current = new Set()
      if (fetchList.length === 0) {
        setPosts([])
        setHasMore(false)
        setPartial(false)
        if (sweepFailed) {
          setError('Channel စာရင်း တင်လို့မရဘူး။ အင်တာနက် စစ်ပြီး ပြန်စမ်းပါ။')
        }
        return
      }
      const { posts: fresh, failures } = await fetchPage(fetchList, false)
      if (runRef.current !== run) return
      if (fresh.length === 0 && failures === fetchList.length) {
        setError('News တင်လို့မရဘူး။ အင်တာနက် စစ်ပြီး ပြန်စမ်းပါ။')
        return
      }
      setPosts(mergeNewsPosts([], fresh))
      setPartial(failures > 0 || sweepFailed)
      /* addedIdsRef may still hold the pre-load default; recompute
         against the just-resolved subscriptions when uncustomised. */
      if (!addedStoredRef.current) {
        addedIdsRef.current = new Set(subscribedAll.map((c) => c.peerId))
      }
      setHasMore(computeHasMore(tabRef.current))
    } catch (e) {
      if (runRef.current === run) setError(errorToBurmese(e))
    } finally {
      busyRef.current = false
      if (runRef.current === run) {
        setLoading(false)
        setRefreshing(false)
        setPullPx(0)
      }
    }
  }, [resolveChannels, fetchPage, computeHasMore])

  const loadMore = useCallback(async () => {
    if (busyRef.current || loadingMore) return
    busyRef.current = true
    setLoadingMore(true)
    const run = runRef.current
    try {
      const targets = channelsRef.current.filter(
        (c) => tabRef.current === 'foryou' || addedIdsRef.current.has(c.peerId),
      )
      const { posts: fresh, failures } = await fetchPage(targets, true)
      if (runRef.current !== run) return
      if (fresh.length) setPosts((prev) => mergeNewsPosts(prev, fresh))
      setPartial(failures > 0)
      setHasMore(computeHasMore(tabRef.current))
    } catch {
      if (runRef.current === run) setPartial(true)
    } finally {
      busyRef.current = false
      setLoadingMore(false)
    }
  }, [fetchPage, loadingMore, computeHasMore])

  useEffect(() => {
    void load(false)
    return () => { runRef.current += 1; busyRef.current = false }
    // Account switch remounts via key in App; dialogs arriving later
    // must not refetch the whole feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, accountId])

  const firstResetRef = useRef(true)
  useEffect(() => {
    if (firstResetRef.current) { firstResetRef.current = false; return }
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [props.resetSignal])

  useEffect(() => {
    setHasMore(computeHasMore(tab))
  }, [tab, addedIds, computeHasMore])

  /* Toggle one channel in/out of Added. First toggle materialises
     the default (all subscribed) into the stored list. Turning a
     channel on that was never fetched (beyond the feed cap) pulls
     its first page straight away so Added is not empty for it. */
  const toggleAdded = useCallback((channel: NewsAddedChannel, on: boolean) => {
    const base = addedStoredRef.current
      ?? subscribedRef.current.map((c) => ({ id: c.peerId, username: c.username }))
    saveAdded(toggleNewsAdded(base, channel, on))
    if (!on) return
    if (channelsRef.current.some((c) => c.peerId === channel.id)) return
    const src = peerByIdRef.current.get(channel.id)
    if (!src || busyRef.current) return
    channelsRef.current = [...channelsRef.current, src]
    const run = runRef.current
    void fetchPage([src], false).then(({ posts: fresh }) => {
      if (runRef.current !== run || !fresh.length) return
      setPosts((prev) => mergeNewsPosts(prev, fresh))
      setHasMore(computeHasMore(tabRef.current))
    }).catch(() => { /* partial feed stays; refresh retries */ })
  }, [saveAdded, fetchPage, computeHasMore])

  const items = useMemo(() => {
    const visible = tab === 'added'
      ? posts.filter((p) => addedIds.has(p.chat.id))
      : rankForYouPosts(posts)
    return collapseNewsAlbums(visible, tab === 'foryou').filter(({ msg }) => newsSearchMatches(query, {
      name: msg.chat.displayName,
      username: msg.chat.username,
      text: msg.text,
    }))
  }, [posts, tab, addedIds, query])

  const pullStartRef = useRef<number | null>(null)
  const busy = loading || refreshing || loadingMore
  const searching = query.trim().length > 0

  const filterRows = useMemo(() => {
    const match = (name: string, username: string | null) => newsSearchMatches(
      filterQuery, { name, username },
    )
    const sub = subscribed.filter(
      (c) => match(c.peer.displayName, c.username),
    )
    const extra = (addedStored ?? [])
      .filter((a) => !subscribedIds.has(a.id))
      .map((a) => ({ added: a, src: peerByIdRef.current.get(a.id) ?? null }))
      .filter(({ added, src }) => match(
        src?.peer.displayName ?? added.username ?? String(added.id),
        added.username,
      ))
    return { sub, extra }
  }, [subscribed, subscribedIds, addedStored, filterQuery])

  const channelRow = (
    peer: Peer | null,
    id: number,
    username: string | null,
    fallbackName: string,
  ) => (
    <label key={id} className="news-filter-row">
      {peer
        ? <Avatar client={client} peer={peer} size={40} />
        : <span className="news-filter-avatar-ph" aria-hidden="true" />}
      <span className="news-filter-who">
        <span
          className="news-filter-name"
          style={{ color: `color-mix(in srgb, ${newsChannelColor(id)} 72%, var(--text))` }}
        >
          <span>{peer?.displayName ?? fallbackName}</span>
          {isXsiteUsername(username) && <XsiteVerifiedBadge />}
        </span>
        <span className="news-filter-meta">
          {username ? `@${username}` : 'Channel'}
        </span>
      </span>
      <input
        type="checkbox"
        className="toggle-input"
        checked={addedIds.has(id)}
        onChange={(e) => toggleAdded({ id, username }, e.target.checked)}
        aria-label={`${peer?.displayName ?? fallbackName} ကို News ထဲ ${addedIds.has(id) ? 'ဖြုတ်မယ်' : 'ထည့်မယ်'}`}
      />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
  )

  return (
    <div className="news-root tab-sheet">
      <div className={`news-sheet${expandedDisplay ? ' news-sheet-expanded' : ''}`}
        ref={scrollRef}
        role="dialog" aria-label="News"
        onTouchStart={(e) => {
          pullStartRef.current = scrollRef.current && scrollRef.current.scrollTop <= 0
            ? e.touches[0].clientY
            : null
        }}
        onTouchMove={(e) => {
          if (pullStartRef.current === null || busy) return
          const dy = e.touches[0].clientY - pullStartRef.current
          if (dy > 0) setPullPx(Math.min(64, dy * 0.45))
        }}
        onTouchEnd={(e) => {
          const start = pullStartRef.current
          pullStartRef.current = null
          if (start === null) { setPullPx(0); return }
          const dy = e.changedTouches[0].clientY - start
          if (!busy && newsPullShouldRefresh(scrollRef.current?.scrollTop ?? 0, dy)) {
            void load(true)
          } else setPullPx(0)
        }}
        onTouchCancel={() => { pullStartRef.current = null; setPullPx(0) }}>
        <div className="news-top">
          <div className="news-head">
            <button type="button" className="icon-btn news-head-btn"
              onClick={() => setFilterOpen(true)}
              aria-label="News ထဲ ပါမယ့် Channel များ စီမံမယ်"
              title="Channel များ စီမံမယ်">
              <IconNewsFilter />
            </button>
            <div className="segmented news-segmented" role="tablist" aria-label="News">
              <button type="button" role="tab" aria-selected={tab === 'foryou'}
                className={tab === 'foryou' ? 'active' : undefined}
                onClick={() => setTab('foryou')}>
                For you
              </button>
              <button type="button" role="tab" aria-selected={tab === 'added'}
                className={tab === 'added' ? 'active' : undefined}
                onClick={() => setTab('added')}>
                Added
              </button>
            </div>
            <button type="button" className="icon-btn news-head-btn"
              aria-pressed={expandedDisplay}
              onClick={() => {
                const next = !expandedDisplay
                setExpandedDisplay(next)
                try {
                  localStorage.setItem(EXPANDED_KEY, next ? 'on' : 'off')
                } catch { /* pref only */ }
              }}
              aria-label={expandedDisplay
                ? 'Post တွေ ချုံ့ပြီး ပြမယ်'
                : 'Post တွေ အကျယ်ချဲ့ပြီး ပြမယ်'}
              title={expandedDisplay ? 'ချုံ့ပြမယ်' : 'အကျယ်ချဲ့ပြမယ်'}>
              <IconExpand compress={expandedDisplay} />
            </button>
          </div>
          <label className="search-box news-search">
            <IconSearch />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Post / Channel ရှာမယ်"
              aria-label="News post နဲ့ Channel ရှာမယ်"
              autoComplete="off"
            />
            {query && (
              <button type="button" className="clear-btn"
                onClick={() => setQuery('')}
                aria-label="ရှာထားတာ ရှင်းမယ်">
                <IconClose />
              </button>
            )}
          </label>
        </div>

        {(pullPx > 0 || refreshing) && (
          <p className="news-pull" role="status"
            style={{ height: refreshing ? 34 : pullPx }}>
            {refreshing ? 'News အသစ် တင်နေတယ်…'
              : pullPx >= 34 ? 'လွှတ်လိုက်ရင် ပြန်တင်မယ်' : 'ဆွဲချပြီး ပြန်တင်မယ်'}
          </p>
        )}

        {loading && items.length === 0 && (
          <div className="news-skeletons" role="status" aria-label="News တင်နေတယ်">
            {[0, 1, 2].map((i) => (
              <div key={i} className="news-skeleton" aria-hidden="true">
                <span className="skeleton-avatar" />
                <span className="skeleton-lines">
                  <span className="skeleton-line skeleton-line-name" />
                  <span className="skeleton-line skeleton-line-preview" />
                  <span className="skeleton-line news-skeleton-photo" />
                </span>
              </div>
            ))}
            <p className="list-status">Channel post တွေ တင်နေတယ်…</p>
          </div>
        )}

        {error && items.length === 0 && !loading && (
          <div className="news-empty" role="alert">
            <IconNewsEmpty />
            <strong>News တင်လို့မရဘူး</strong>
            <p>{error}</p>
            <button type="button" className="btn-secondary" disabled={busy}
              onClick={() => void load(true)}>ပြန်စမ်းမယ်</button>
          </div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="news-empty">
            <IconNewsEmpty />
            {searching ? (
              <>
                <strong>ရှာမတွေ့ဘူး</strong>
                <p>“{query.trim()}” နဲ့ ကိုက်တဲ့ post / Channel မရှိဘူး။</p>
                <button type="button" className="btn-secondary"
                  onClick={() => setQuery('')}>ရှာထားတာ ရှင်းမယ်</button>
              </>
            ) : tab === 'added' && addedIds.size === 0 ? (
              <>
                <strong>Added ထဲ Channel မရှိသေးဘူး</strong>
                <p>အပေါ်ဘယ်ဘက်က filter ခလုတ်ကနေ Channel တွေ ရွေးထည့်ပါ၊
                  ဒါမှမဟုတ် For you က post တွေမှာ “News ထဲ ထည့်မယ်” နှိပ်ပါ။</p>
                <button type="button" className="btn-secondary"
                  onClick={() => setFilterOpen(true)}>Channel ရွေးမယ်</button>
              </>
            ) : (
              <>
                <strong>{subscribed.length === 0 && tab === 'foryou'
                  ? 'ဝင်ထားတဲ့ Channel မရှိသေးဘူး'
                  : 'Post မရှိသေးဘူး'}</strong>
                <p>{subscribed.length === 0 && tab === 'foryou'
                  ? 'Channel တစ်ခုခုကို ဝင်ထားရင် သူ့ရဲ့ post တွေနဲ့ အကြံပြုထားတဲ့ Channel post တွေကို ဒီမှာ ပြပေးမယ်။'
                  : 'ပြစရာ post မရှိသေးဘူး။ နောက်မှ ပြန်ကြည့်ပါ။'}</p>
                <button type="button" className="btn-secondary" disabled={busy}
                  onClick={() => void load(true)}>ပြန်တင်မယ်</button>
              </>
            )}
          </div>
        )}

        {partial && items.length > 0 && (
          <p className="news-partial" role="status">
            Channel တချို့ရဲ့ post တင်လို့မရခဲ့ဘူး။
            <button type="button" disabled={busy} onClick={() => void load(true)}>
              ပြန်စမ်းမယ်
            </button>
          </p>
        )}

        {tab === 'foryou' && !loading && recommendedCount === 0
          && subscribed.length > 0 && items.length > 0 && (
          <p className="news-note" role="status">
            အကြံပြုထားတဲ့ Channel အသစ် မရသေးလို့ ဝင်ထားတဲ့ Channel တွေရဲ့ post ပဲ ပြထားတယ်။
          </p>
        )}

        {tab === 'foryou' && !loading && items.length > 0 && (
          <p className="news-note" role="status">
            For you မှာ ဝင်ထားတဲ့ Channel တွေအပြင် အကြံပြုထားတဲ့ Channel နဲ့
            အများသုံးရှာဖွေမှုက ရတဲ့ Channel တွေရဲ့ လူကြိုက်များတဲ့ post တွေပါ ပါတယ်။
            Official app ရဲ့ server အကြံပြုစနစ်ကိုတော့ ဒီ app က သုံးလို့မရဘူး။
          </p>
        )}
        {commentNotice && (
          <p className="news-note" role="status">{commentNotice}</p>
        )}

        <div className={`news-list${expandedDisplay ? ' news-list-expanded' : ''}`}>
          {items.map(({ msg, albumCount, date }) => {
            const channel = msg.chat
            const text = msg.text?.trim()
            const key = `${channel.id}:${msg.id}`
            const postExpanded = expandedPosts.has(key)
            const needsMore = text
              ? newsTextNeedsShowMore(text, expandedDisplay)
              : false
            const views = typeof msg.views === 'number'
              ? formatNewsViews(msg.views)
              : ''
            const isAdded = addedIds.has(channel.id)
            const isRecommended = peerByIdRef.current.get(channel.id)?.origin === 'recommended'
            return (
              <article key={key} className="news-post"
                role="button" tabIndex={0}
                onClick={() => props.onOpenMessage(msg)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    props.onOpenMessage(msg)
                  }
                }}
                aria-label={`${channel.displayName} ရဲ့ post ဖွင့်မယ်`}>
                <span className="news-post-head">
                  <Avatar client={client} peer={channel}
                    size={expandedDisplay ? 44 : 38} />
                  <span className="news-channel-name"
                    style={{
                      color: `color-mix(in srgb, ${newsChannelColor(channel.id)} 72%, var(--text))`,
                    }}>
                    <span>{channel.displayName}</span>
                    {isXsiteUsername(channel.username) && <XsiteVerifiedBadge />}
                  </span>
                  <span className="news-post-meta">
                    {views && (
                      <span className="news-views">
                        <IconEye />{views}
                      </span>
                    )}
                    <span>{newsRelativeTime(date)}</span>
                  </span>
                </span>
                {text && (
                  <span className={`news-text${postExpanded ? ' news-text-open' : ''}`}>
                    <RichText msg={msg} client={client} onTgLink={props.onTgLink} />
                  </span>
                )}
                {needsMore && (
                  <button type="button" className="news-show-more"
                    aria-expanded={postExpanded}
                    onClick={(e) => {
                      e.stopPropagation()
                      setExpandedPosts((prev) => {
                        const next = new Set(prev)
                        if (next.has(key)) next.delete(key)
                        else next.add(key)
                        return next
                      })
                    }}>
                    {postExpanded ? 'ချုံ့ပြမယ်' : 'အပြည့်ပြမယ်'}
                  </button>
                )}
                <NewsPhoto client={client} msg={msg} albumCount={albumCount} />
                {!text && !msg.media && (
                  <span className="news-media-label">Post</span>
                )}
                <CommentBar msg={msg} onOpen={setCommentMsg} />
                {(isRecommended || (tab === 'foryou' && !isAdded)) && (
                  <span className="news-post-foot">
                    {isRecommended && (
                      <span className="news-recommended">အကြံပြုထားတဲ့ Channel</span>
                    )}
                    {tab === 'foryou' && !isAdded && (
                      <button type="button" className="news-add-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleAdded(
                            { id: channel.id, username: channel.username },
                            true,
                          )
                        }}
                        aria-label={`${channel.displayName} ကို News ထဲ ထည့်မယ်`}>
                        <IconPlus />News ထဲ ထည့်မယ်
                      </button>
                    )}
                  </span>
                )}
              </article>
            )
          })}
        </div>

        {items.length > 0 && (
          hasMore ? (
            <button type="button" className="btn-secondary news-more"
              disabled={busy} onClick={() => void loadMore()}>
              {loadingMore ? 'Post အဟောင်းတွေ တင်နေတယ်…' : 'နောက်ထပ် post များ ပြမယ်'}
            </button>
          ) : (
            <p className="news-end">Post တွေ အကုန် ပြပြီးပြီ</p>
          )
        )}
      </div>

      {commentMsg && (
        <CommentsSheet client={client} msg={commentMsg}
          onClose={() => setCommentMsg(null)}
          setError={(e) => setCommentNotice(e)}
          setNotice={(n) => setCommentNotice(n)} />
      )}

      {filterOpen && (
        <div className="sheet-backdrop news-filter-backdrop"
          onClick={(e) => { e.stopPropagation(); setFilterOpen(false) }}>
          <div className="sheet news-filter-sheet" role="dialog"
            aria-label="News ထဲ ပါမယ့် Channel များ"
            onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <strong>News Channel များ</strong>
              <button type="button" className="icon-btn"
                onClick={() => setFilterOpen(false)}
                aria-label="ပိတ်မယ်" title="ပိတ်မယ်">
                <IconClose />
              </button>
            </div>
            <p className="sheet-note">
              ဖွင့်ထားတဲ့ Channel တွေရဲ့ post က Added ထဲမှာ ပါမယ်။
              မရွေးရသေးရင် ဝင်ထားတဲ့ Channel အကုန် ပါတယ်။
            </p>
            <label className="search-box news-search">
              <IconSearch />
              <input
                type="search"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Channel ရှာမယ်"
                aria-label="Channel ရှာမယ်"
                autoComplete="off"
              />
              {filterQuery && (
                <button type="button" className="clear-btn"
                  onClick={() => setFilterQuery('')}
                  aria-label="ရှာထားတာ ရှင်းမယ်">
                  <IconClose />
                </button>
              )}
            </label>
            <div className="news-filter-list">
              {filterRows.extra.length > 0 && (
                <>
                  <p className="sheet-section">ထပ်ထည့်ထားတဲ့ Channel များ</p>
                  {filterRows.extra.map(({ added, src }) => channelRow(
                    src?.peer ?? null,
                    added.id,
                    added.username,
                    added.username ? `@${added.username}` : 'Channel',
                  ))}
                </>
              )}
              <p className="sheet-section">ဝင်ထားတဲ့ Channel များ</p>
              {filterRows.sub.length === 0 ? (
                <p className="sheet-note">
                  {loading
                    ? 'Channel စာရင်း တင်နေတယ်…'
                    : filterQuery.trim()
                      ? 'ရှာမတွေ့ဘူး။'
                      : 'ဝင်ထားတဲ့ Channel မရှိသေးဘူး။'}
                </p>
              ) : filterRows.sub.map((c) => channelRow(
                c.peer, c.peerId, c.username, c.peer.displayName,
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
