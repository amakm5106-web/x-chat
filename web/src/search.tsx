import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SearchFilters, Sticker, parsePeer } from '@mtcute/web'
import { Avatar } from './avatar'
import {
  errorToBurmese, formatDialogTime, mediaLabel, messagePreview, previewText,
  type Message, type Peer, type TgClient,
} from './telegram'
import {
  chatSearchRank, cleanRecentSearches, dedupeBy, filterToDialogs, formatPickedDate,
  highlightSegments, isValidIsoDate, mentionSearchQuery, mergeSearchPage, recentSearchKey,
  dateChipIsActive, isSearchPending, searchCacheKey, searchScopeSections, type SearchScope,
} from './searchcore'
import { lruGet, lruSet, pickThumbIndex } from './storycore'
import { shouldAutoplayAnimation } from './mediacore'
import { loadPowerPrefs } from './power'
import { IconClose, IconFile, IconPlay, IconSearch } from './ui'
import { rewriteTgLinksInText } from './linkcore'
import { canPinInChat } from './bubblecore'

/* ================= shared bits ================= */

export type SearchTab = 'all' | 'chats' | 'messages' | 'media' | 'links' | 'files' | 'music' | 'voice' | 'gif' | 'mentions'
type DateFilter = 'any' | 'today' | 'week' | 'month' | 'custom'
type Scope = SearchScope

const TABS: { id: SearchTab; label: string }[] = [
  { id: 'all', label: 'အားလုံး' }, { id: 'chats', label: 'စကားဝိုင်း' },
  { id: 'messages', label: 'မက်ဆေ့ချ်' }, { id: 'media', label: 'မီဒီယာ' },
  { id: 'links', label: 'လင့်ခ်' }, { id: 'files', label: 'ဖိုင်' },
  { id: 'music', label: 'သီချင်း' }, { id: 'voice', label: 'အသံ' },
  { id: 'gif', label: 'GIF' }, { id: 'mentions', label: 'ခေါ်ထားတာ' },
]

function filterFor(tab: SearchTab) {
  switch (tab) {
    case 'media': return SearchFilters.PhotoAndVideo
    case 'links': return SearchFilters.Url
    case 'files': return SearchFilters.Document
    case 'music': return SearchFilters.Audio
    case 'voice': return SearchFilters.RoundAndVoice
    case 'gif': return SearchFilters.Gif
    case 'mentions': return SearchFilters.MyMention
    default: return SearchFilters.Empty
  }
}

function dateRange(f: DateFilter, custom: string): { minDate?: Date; maxDate?: Date } {
  const now = new Date()
  if (f === 'today') { const d = new Date(now); d.setHours(0, 0, 0, 0); return { minDate: d } }
  if (f === 'week') return { minDate: new Date(now.getTime() - 7 * 86400e3) }
  if (f === 'month') return { minDate: new Date(now.getTime() - 30 * 86400e3) }
  if (f === 'custom' && custom && isValidIsoDate(custom)) {
    const d = new Date(`${custom}T00:00:00`)
    return { minDate: d, maxDate: new Date(d.getTime() + 86400e3) }
  }
  return {}
}

/** Highlight query matches (case-insensitive) inside text. */
export function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(rewriteTgLinksInText(text, 'display'), rewriteTgLinksInText(query, 'display')).map((seg, i) => (seg.mark
        ? <mark key={i} className="search-mark">{seg.text}</mark>
        : <span key={i}>{seg.text}</span>))}
    </>
  )
}

export function loadRecentSearches(accountId: number | null): string[] {
  try { return cleanRecentSearches(JSON.parse(localStorage.getItem(recentSearchKey(accountId)) ?? '[]')) }
  catch { return [] }
}
export function saveRecentSearch(q: string, accountId: number | null) {
  const t = q.trim()
  if (t.length < 2) return
  const next = [t, ...loadRecentSearches(accountId).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 12)
  try { localStorage.setItem(recentSearchKey(accountId), JSON.stringify(next)) } catch { /* ignore */ }
}

export interface DialogLike {
  peer: Peer; peerId: number; name: string; username: string | null
  unread: number; kind: 'personal' | 'group' | 'channel'
  muted?: boolean
  lastMessage?: Message | null
}

const kindLabel = (p: Peer) =>
  p.type === 'user' ? (p.isBot ? 'ဘော့တ်' : 'လူ') : p.chatType === 'channel' ? 'ချန်နယ်' : 'အုပ်စု'

/**
 * Date picker chip: the native date input is invisible (it renders as a
 * blank pill with no value), so the chip shows a Burmese label / picked
 * date and the transparent input on top still opens the native picker.
 */
function DateChip(props: {
  value: string; emptyLabel: string; ariaLabel: string; active?: boolean
  onChange: (v: string) => void
}) {
  const picked = formatPickedDate(props.value)
  return (
    <label className={`search-chip small search-date-chip${dateChipIsActive(props.active, picked) ? ' active' : ''}`}>
      <span aria-hidden="true">{picked || props.emptyLabel}</span>
      <input type="date" className="search-date-overlay" value={props.value}
        aria-label={picked ? `${props.ariaLabel}: ${picked}` : props.ariaLabel}
        onChange={(e) => props.onChange(e.target.value)} />
    </label>
  )
}

function SkeletonRows() {
  return (
    <div aria-label="ရှာနေတယ်">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton-avatar" />
          <span className="skeleton-lines">
            <span className="skeleton-line skeleton-line-name" />
            <span className="skeleton-line skeleton-line-preview" />
          </span>
        </div>
      ))}
    </div>
  )
}

/* voice search (Web Speech API, where available) */
export function VoiceSearchButton({ onText }: { onText: (t: string) => void }) {
  const [listening, setListening] = useState(false)
  const recRef = useRef<{ stop: () => void } | null>(null)
  /* Unmount (panel closed / query typed) must stop recognition: a late
     transcript otherwise landed in a search box the user had left. */
  useEffect(() => () => {
    const rec = recRef.current as unknown as Record<string, unknown> | null
    if (rec) { rec.onresult = null; rec.onend = null; rec.onerror = null }
    try { recRef.current?.stop() } catch { /* already stopped */ }
    recRef.current = null
  }, [])
  const supported = typeof window !== 'undefined'
    && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
  if (!supported) return null
  const start = () => {
    if (listening) { recRef.current?.stop(); return }
    const Ctor = (window as unknown as Record<string, unknown>).SpeechRecognition
      ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    const rec = new (Ctor as new () => Record<string, unknown>)() as Record<string, unknown> & {
      lang: string; interimResults: boolean; start: () => void; stop: () => void
      onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null
      onend: (() => void) | null; onerror: (() => void) | null
    }
    rec.lang = 'my-MM'
    rec.interimResults = false
    rec.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript; if (t) onText(t) }
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    recRef.current = rec
    setListening(true)
    try { rec.start() } catch { setListening(false) }
  }
  return (
    <button type="button" className={`clear-btn voice-search-btn ${listening ? 'listening' : ''}`}
      title="အသံနဲ့ ရှာမယ်" aria-label="အသံနဲ့ ရှာမယ်" aria-pressed={listening} onClick={start}>
      <svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  )
}

/* ================= global search ================= */

interface GlobalState {
  publicPeers: Peer[]
  messages: Message[]
  next?: { rate: number; peer: never; id: number }
  total: number
}

/* Per-account keys (searchCacheKey) + LRU cap: was unbounded and shared
   across accounts, so a switch briefly showed the previous account's
   cached results. */
const resultCache = new Map<string, GlobalState>()
const RESULT_CACHE_CAP = 24

export function GlobalSearchPanel(props: {
  client: TgClient
  accountId: number | null
  query: string
  dialogs: DialogLike[]
  folderLabel: string
  onQueryChange: (q: string) => void
  onOpenChat: (p: Peer) => void
  onOpenMessage: (m: Message) => void
  onMarkRead: (p: Peer) => void
}) {
  const { client, query } = props
  const q = query.trim()
  const [tab, setTab] = useState<SearchTab>('all')
  const [dateFilter, setDateFilter] = useState<DateFilter>('any')
  const [customDate, setCustomDate] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [sortByDate, setSortByDate] = useState(false)
  const [state, setState] = useState<GlobalState | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<string[]>(() => loadRecentSearches(props.accountId))
  const [topPeers, setTopPeers] = useState<Peer[]>([])
  const [phonePeer, setPhonePeer] = useState<Peer | null>(null)
  const [activeIdx, setActiveIdx] = useState(-1)
  /* A one-letter query can match hundreds of dialogs; rendering them all
     at once janks the panel. Show a window, expand on demand. */
  const [localLimit, setLocalLimit] = useState(30)
  const runRef = useRef(0)
  /* topPeers fetched once per account, not on every query clear. */
  const topPeersForRef = useRef<number | null | undefined>(undefined)
  /* runSearch is memoised without `state` in its deps, so reading state
     inside it gave the list from when the callback was created — load-more
     merged onto that stale (often empty) base and dropped earlier pages. */
  const stateRef = useRef<GlobalState | null>(null)
  stateRef.current = state
  /* Signature of the search the on-screen results belong to. Changing
     query/tab/date/scope leaves the old results (and their next-offset)
     visible during the 300ms debounce — load-more then fetched the NEW
     search from the OLD offset, skipping its first page and merging two
     different searches. Same-tick double-tap also fired two page loads. */
  const loadedKeyRef = useRef<string | null>(null)
  const moreBusyRef = useRef(false)

  const localChats = useMemo(() => {
    if (!q) return []
    const needle = q.replace(/^@/, '').toLowerCase()
    const matches = props.dialogs.filter((d) =>
      d.name.toLowerCase().includes(needle) || (d.username ?? '').toLowerCase().includes(needle))
    return dedupeBy(matches, (d) => d.peerId)
      .map((d, i) => ({ d, i, rank: chatSearchRank(d.name, d.username, q) }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .map((x) => x.d)
  }, [props.dialogs, q])

  /* top / frequent chats for the empty-query screen */
  useEffect(() => {
    if (q || topPeersForRef.current === props.accountId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await client.call({
          _: 'contacts.getTopPeers', correspondents: true, groups: true, channels: true, offset: 0, limit: 12, hash: 0 as never,
        }) as unknown as { categories?: { peers: { peer: never }[] }[]; users?: never[]; chats?: never[] }
        if (cancelled) return
        const byId = new Map<number, Peer>()
        for (const u of res.users ?? []) { const p = parsePeer(u as never); byId.set(p.id, p) }
        for (const c of res.chats ?? []) { const p = parsePeer(c as never); byId.set(p.id, p) }
        const ordered: Peer[] = []
        for (const cat of res.categories ?? []) {
          for (const entry of cat.peers ?? []) {
            const raw = entry.peer as unknown as { _: string; userId?: number; chatId?: number; channelId?: number }
            const id = raw.userId ?? (raw.channelId != null ? -1000000000000 - raw.channelId : raw.chatId != null ? -raw.chatId : 0)
            const p = byId.get(id)
            if (p && !ordered.some((x) => x.id === p.id)) ordered.push(p)
          }
        }
        topPeersForRef.current = props.accountId
        setTopPeers(ordered.slice(0, 12))
      } catch { if (!cancelled) setTopPeers([]) }
    })()
    return () => { cancelled = true }
  }, [client, q, props.accountId])

  const runSearch = useCallback(async (offset?: GlobalState['next']) => {
    if (!q) { setState(null); return }
    const cacheKey = searchCacheKey(props.accountId, q, tab, dateFilter, customDate, scope)
    if (offset && (moreBusyRef.current || loadedKeyRef.current !== cacheKey)) return
    if (offset) moreBusyRef.current = true
    const run = ++runRef.current
    const cached = offset ? undefined : lruGet(resultCache, cacheKey)
    if (cached) {
      loadedKeyRef.current = cacheKey
      setState(cached); setLoading(false); setError(null)
    } else if (!offset) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    try {
      const wantMessages = tab !== 'chats'
      const wantPublic = scope !== 'mine' && (tab === 'all' || tab === 'chats') && !offset
      const range = dateRange(dateFilter, customDate)
      const [msgRes, pubRes] = await Promise.all([
        wantMessages
          ? client.searchGlobal({
              query: tab === 'mentions' ? mentionSearchQuery(q) : q,
              limit: 30, filter: filterFor(tab), offset: offset as never,
              minDate: range.minDate, maxDate: range.maxDate,
              onlyChannels: scope === 'public' ? true : undefined,
            }).catch((e) => { throw e })
          : Promise.resolve(null),
        wantPublic && q.replace(/^[@#]/, '').length >= 2
          ? client.call({ _: 'contacts.search', q: q.replace(/^@/, ''), limit: 20 })
              .catch(() => null)
          : Promise.resolve(null),
      ])
      if (runRef.current !== run) return
      let publicPeers: Peer[] = offset ? (stateRef.current?.publicPeers ?? []) : []
      if (pubRes) {
        const found = pubRes as unknown as {
          myResults?: { _: string; userId?: number; chatId?: number; channelId?: number }[]
          results?: { _: string; userId?: number; chatId?: number; channelId?: number }[]
          users?: never[]; chats?: never[]
        }
        const byId = new Map<number, Peer>()
        for (const u of found.users ?? []) { const p = parsePeer(u as never); byId.set(p.id, p) }
        for (const c of found.chats ?? []) { const p = parsePeer(c as never); byId.set(p.id, p) }
        const ordered: Peer[] = []
        for (const raw of [...(found.myResults ?? []), ...(found.results ?? [])]) {
          const id = raw.userId ?? (raw.channelId != null ? -1000000000000 - raw.channelId : raw.chatId != null ? -raw.chatId : 0)
          const p = byId.get(id)
          if (p && !ordered.some((x) => x.id === p.id)) ordered.push(p)
        }
        publicPeers = ordered
      }
      const messages = msgRes ? [...msgRes] : []
      const next: GlobalState = {
        publicPeers: dedupeBy(publicPeers, (p) => p.id),
        messages: offset
          ? mergeSearchPage(stateRef.current?.messages ?? [], messages)
          : dedupeBy(messages, (m) => `${m.chat.id}:${m.id}`),
        next: msgRes?.next as GlobalState['next'],
        total: msgRes?.total ?? 0,
      }
      if (!offset) lruSet(resultCache, cacheKey, next, RESULT_CACHE_CAP)
      loadedKeyRef.current = cacheKey
      setState(next)
      /* phone-number lookup */
      if (!offset && /^\+?\d[\d\s-]{6,}$/.test(q)) {
        client.resolvePhoneNumber(q.replace(/[\s-]/g, ''))
          .then(async (input) => {
            const peer = await client.getPeer(input as never).catch(() => null)
            if (runRef.current === run) setPhonePeer(peer)
          })
          .catch(() => { if (runRef.current === run) setPhonePeer(null) })
      } else if (!offset) setPhonePeer(null)
    } catch (e) {
      if (runRef.current !== run) return
      /* Load-more failures were silent (button just reappeared); keep the
         pages already shown and surface the error above them. A failed
         refresh likewise keeps the cached results already on screen —
         wiping them to empty made a transient blip look like no hits. */
      if (!offset && !cached) setState({ publicPeers: [], messages: [], total: 0 })
      setError(errorToBurmese(e))
    } finally {
      if (offset) moreBusyRef.current = false
      if (runRef.current === run) { setLoading(false); setLoadingMore(false) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, q, tab, dateFilter, customDate, scope, props.accountId])

  useEffect(() => {
    setActiveIdx(-1); setLocalLimit(30)
    /* A phone-peer hit / error from the previous query must not sit under
       the new one during the debounce; clearing the box invalidates any
       in-flight search so its results can't land on the home screen. */
    setPhonePeer(null); setError(null)
    if (!q) {
      runRef.current += 1
      loadedKeyRef.current = null
      setState(null); setLoading(false); setLoadingMore(false)
      setRecent(loadRecentSearches(props.accountId)); return
    }
    const t = setTimeout(() => void runSearch(), 300)
    return () => clearTimeout(t)
  }, [runSearch, q, props.accountId])

  const sortedMessages = useMemo(() => {
    const list = state?.messages ?? []
    return sortByDate ? [...list].sort((a, b) => b.date.getTime() - a.date.getTime()) : list
  }, [state, sortByDate])

  const showChats = tab === 'all' || tab === 'chats'
  /* Scope chips must mean what they say: 'public' hides own chats,
     'mine' hides public peers + non-joined channel messages, the
     phone hit only belongs to 'all'. */
  const sections = searchScopeSections(scope)
  const shownLocal = sections.local ? localChats.slice(0, localLimit) : []
  const publicOnly = sections.publicPeers ? (state?.publicPeers ?? []).filter(
    (p) => !localChats.some((d) => d.peerId === p.id)) : []
  /* Phone lookup often finds a chat already listed above — show it once. */
  const phoneOnly = sections.phone && phonePeer
    && !localChats.some((d) => d.peerId === phonePeer.id)
    && !publicOnly.some((p) => p.id === phonePeer.id) ? phonePeer : null
  const dialogIds = useMemo(
    () => new Set(props.dialogs.map((d) => d.peerId)), [props.dialogs])
  const shownMessages = tab === 'chats' ? []
    : scope === 'mine' ? filterToDialogs(sortedMessages, dialogIds)
    : sortedMessages
  const flatItems: { kind: 'chat' | 'message'; peer?: Peer; msg?: Message }[] = [
    ...(showChats ? shownLocal.map((d) => ({ kind: 'chat' as const, peer: d.peer })) : []),
    ...(showChats ? publicOnly.map((p) => ({ kind: 'chat' as const, peer: p })) : []),
    ...(phoneOnly ? [{ kind: 'chat' as const, peer: phoneOnly }] : []),
    ...shownMessages.map((m) => ({ kind: 'message' as const, msg: m })),
  ]

  /* keyboard navigation — flatItems via ref so the handler never acts
     on a stale list of the same length; IME composition Enter (Burmese
     input) must not open a result. */
  const flatRef = useRef(flatItems)
  flatRef.current = flatItems
  useEffect(() => {
    if (!q) return
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      const items = flatRef.current
      /* Enter on a focused chip/row/button already clicks that control;
         also opening the active result fired both actions at once.
         Only the search input (or body) gets result-opening Enter. */
      const target = e.target as HTMLElement | null
      const onControl = !!target?.closest?.('button, a, select, textarea, [contenteditable]')
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length || target?.closest?.('select, textarea, [contenteditable]')) return
        e.preventDefault()
        setActiveIdx((prev) => {
          const next = e.key === 'ArrowDown' ? prev + 1 : prev - 1
          return Math.max(0, Math.min(items.length - 1, next))
        })
      } else if (e.key === 'Enter' && !onControl && items.length) {
        /* No arrow selection yet: Enter opens the first result. */
        const item = items[activeIdx >= 0 ? activeIdx : 0]
        if (!item) return
        saveRecentSearch(q, props.accountId)
        if (item.kind === 'chat' && item.peer) props.onOpenChat(item.peer)
        else if (item.msg) props.onOpenMessage(item.msg)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, activeIdx, props.accountId])

  useEffect(() => {
    if (activeIdx < 0) return
    document.querySelector(`[data-search-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  /* Keep the active tab chip on screen in the horizontally scrolling row. */
  useEffect(() => {
    document.querySelector('[data-search-tab].active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab, q])

  /* Results on screen belong to loadedKeyRef's search; until the current
     query/tab/date/scope search lands, an empty list is "not searched
     yet", not "no hits" — show the skeleton, never the no-hit text. */
  const currentKey = searchCacheKey(props.accountId, q, tab, dateFilter, customDate, scope)
  const searchPending = isSearchPending(loadedKeyRef.current, currentKey)

  let flatIdx = -1
  const nextIdx = () => { flatIdx += 1; return flatIdx }

  if (!q) {
    const frequent = dedupeBy(
      topPeers.length ? topPeers : props.dialogs.slice(0, 10).map((d) => d.peer), (x) => x.id)
    return (
      <div className="search-home">
        <div className="search-chips" role="tablist" aria-label="ရှာဖွေမှု အမျိုးအစား">
          {TABS.slice(1).map((t) => (
            <button key={t.id} type="button" data-search-tab={t.id} aria-pressed={tab === t.id}
              className={`search-chip ${tab === t.id ? 'active' : ''}`}
              onClick={() => { setTab(t.id); if (t.id === 'mentions') props.onQueryChange('@') }}>
              {t.label}
            </button>
          ))}
        </div>
        {recent.length > 0 && (
          <>
            <div className="search-section-head">
              <span>လတ်တလော ရှာထားတာတွေ</span>
              <button type="button" className="btn-ghost search-clear-recent" onClick={() => {
                try { localStorage.removeItem(recentSearchKey(props.accountId)) } catch { /* blocked storage */ }
                setRecent([])
              }}>အကုန် ရှင်းမယ်</button>
            </div>
            <div className="recent-searches">
              {recent.map((r) => (
                <button key={r} type="button" className="recent-chip" title={r}
                  onClick={() => props.onQueryChange(r)}>
                  <IconSearch /> <span className="recent-chip-text">{r}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {frequent.length > 0 && (
          <>
            <p className="search-section-head"><span>မကြာခဏ ဆက်သွယ်သူများ</span></p>
            <div className="top-peers">
              {frequent.map((p) => (
                <button key={p.id} type="button" className="top-peer" title={p.displayName}
                  onClick={() => props.onOpenChat(p)}>
                  <Avatar client={client} peer={p} size={52} />
                  <span>{p.displayName}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <p className="list-status search-hint">
          နာမည်၊ @username၊ #hashtag၊ ဖုန်းနံပါတ် (သို့) စာသား ရိုက်ပြီး ရှာပါ။
          {props.folderLabel ? ` အခု ${props.folderLabel} ထဲမှာ ရှိနေတယ်။` : ''}
        </p>
      </div>
    )
  }

  return (
    <div className={`search-panel${loading ? ' search-busy' : ''}`} aria-busy={loading || undefined}>
      <div className="search-chips" role="tablist" aria-label="ရှာဖွေမှု အမျိုးအစား">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" data-search-tab={t.id} aria-selected={tab === t.id}
            className={`search-chip ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {/* Date/sort only affect message results — on the chats tab they
          were dead controls that changed nothing. */}
      {tab !== 'chats' && (
      <div className="search-chips search-chips-sub" aria-label="ရက်စွဲ စစ်ထုတ်ရန်">
        {([['any', 'အချိန်မရွေး'], ['today', 'ဒီနေ့'], ['week', 'ဒီအပတ်'], ['month', 'ဒီလ']] as [DateFilter, string][]).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={dateFilter === v}
            className={`search-chip small ${dateFilter === v ? 'active' : ''}`}
            onClick={() => setDateFilter(v)}>{label}</button>
        ))}
        <DateChip value={customDate} emptyLabel="ရက်စွဲ ရွေးမယ်" ariaLabel="ရက်စွဲ ရွေးမယ်"
          active={dateFilter === 'custom'}
          onChange={(v) => { setCustomDate(v); setDateFilter(v ? 'custom' : 'any') }} />
      </div>
      )}
      <div className="search-chips search-chips-sub" aria-label="ရှာမယ့်နေရာ">
        {([['all', 'နေရာအားလုံး'], ['mine', 'ကိုယ့်စကားဝိုင်း'], ['public', 'အများသုံး']] as [Scope, string][]).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={scope === v}
            className={`search-chip small ${scope === v ? 'active' : ''}`}
            onClick={() => setScope(v)}>{label}</button>
        ))}
        {tab !== 'chats' && (
          <button type="button" aria-pressed={sortByDate}
            className={`search-chip small ${sortByDate ? 'active' : ''}`}
            onClick={() => setSortByDate((v) => !v)}>ရက်စွဲအလိုက်</button>
        )}
      </div>

      {(loading || (searchPending && !error)) && flatItems.length === 0 && <SkeletonRows />}
      {error && !loading && <p className="list-status">{error}</p>}
      {!loading && !searchPending && state && flatItems.length === 0 && !error && (
        <p className="list-status">
          {scope === 'mine' && state.next
            ? 'ကိုယ့်စကားဝိုင်းထဲမှာ မတွေ့သေးဘူး။ နောက်ထပ် ပြမယ် နှိပ်ပြီး ဆက်ရှာကြည့်ပါ။'
            : `“${q}” အတွက် ဘာမှ မတွေ့ဘူး။ စာလုံးပေါင်း ပြန်စစ်ကြည့်ပါ။`}
        </p>
      )}

      {showChats && shownLocal.length > 0 && (
        <>
          <p className="search-section-head"><span>ကိုယ့်စကားဝိုင်းများ</span></p>
          {shownLocal.map((d) => {
            const idx = nextIdx()
            const preview = messagePreview(d.lastMessage ?? null)
            const needle = q.replace(/^@/, '').toLowerCase()
            const usernameHit = !!d.username && d.username.toLowerCase().includes(needle)
              && !d.name.toLowerCase().includes(needle)
            return (
              <button key={d.peerId} type="button" data-search-idx={idx}
                className={`dialog-row ${activeIdx === idx ? 'search-active' : ''}`}
                onClick={() => { saveRecentSearch(q, props.accountId); props.onOpenChat(d.peer) }}
                onContextMenu={(e) => { e.preventDefault(); props.onMarkRead(d.peer) }}>
                <Avatar client={client} peer={d.peer} size={44} />
                <span className="dialog-main">
                  <span className="dialog-top">
                    <span className="dialog-name"><Highlight text={d.name} query={q} /></span>
                    {d.lastMessage && (
                      <span className="dialog-time">{formatDialogTime(d.lastMessage.date)}</span>
                    )}
                  </span>
                  <span className="dialog-preview">
                    {usernameHit && d.username
                      ? <>@<Highlight text={d.username} query={q} /></>
                      : preview
                        ? <>{d.lastMessage?.isOutgoing ? 'ကိုယ်: ' : ''}{preview}</>
                        : d.username
                          ? <>@<Highlight text={d.username} query={q} /></>
                          : kindLabel(d.peer)}
                  </span>
                </span>
                {d.unread > 0 && (
                  <span className={`unread-badge${d.muted ? ' muted' : ''}`}>
                    {d.unread > 99 ? '99+' : d.unread}
                  </span>
                )}
              </button>
            )
          })}
          {localChats.length > shownLocal.length && (
            <button type="button" className="btn-secondary search-more"
              onClick={() => setLocalLimit((v) => v + 60)}>
              နောက်ထပ် စကားဝိုင်း {localChats.length - shownLocal.length} ခု ပြမယ်
            </button>
          )}
        </>
      )}

      {showChats && publicOnly.length > 0 && (
        <>
          <p className="search-section-head"><span>အများသုံး တွေ့ရှိချက်</span></p>
          {publicOnly.map((p) => {
            const idx = nextIdx()
            return (
              <button key={p.id} type="button" data-search-idx={idx}
                className={`dialog-row ${activeIdx === idx ? 'search-active' : ''}`}
                onClick={() => { saveRecentSearch(q, props.accountId); props.onOpenChat(p) }}>
                <Avatar client={client} peer={p} size={44} />
                <span className="dialog-main">
                  <span className="dialog-top">
                    <span className="dialog-name"><Highlight text={p.displayName} query={q} /></span>
                  </span>
                  <span className="dialog-preview">
                    {kindLabel(p)}
                    {p.username ? <> · @<Highlight text={p.username} query={q} /></> : ''}
                    {p.type === 'chat' && p.membersCount ? ` · ${p.membersCount.toLocaleString()} ယောက်` : ''}
                  </span>
                </span>
              </button>
            )
          })}
        </>
      )}

      {phoneOnly && (() => {
        const idx = nextIdx()
        return (
          <>
            <p className="search-section-head"><span>ဖုန်းနံပါတ်ဖြင့် တွေ့ရှိချက်</span></p>
            <button type="button" data-search-idx={idx}
              className={`dialog-row ${activeIdx === idx ? 'search-active' : ''}`}
              onClick={() => { saveRecentSearch(q, props.accountId); props.onOpenChat(phoneOnly) }}>
              <Avatar client={client} peer={phoneOnly} size={44} />
              <span className="dialog-main">
                <span className="dialog-name">{phoneOnly.displayName}</span>
                <span className="dialog-preview">
                  {kindLabel(phoneOnly)}{phoneOnly.username ? ` · @${phoneOnly.username}` : ` · ${q}`}
                </span>
              </span>
            </button>
          </>
        )
      })()}

      {shownMessages.length > 0 && (
        <>
          <p className="search-section-head">
            {/* total is the global count — under 'mine' filtering it
                would claim hits that are not the user's own. */}
            <span>မက်ဆေ့ချ်များ{scope !== 'mine' && state && state.total > shownMessages.length ? ` (${shownMessages.length}/${state.total})` : ''}</span>
          </p>
          {shownMessages.map((m) => {
            const idx = nextIdx()
            return (
              <button key={`${m.chat.id}:${m.id}`} type="button" data-search-idx={idx}
                className={`dialog-row ${activeIdx === idx ? 'search-active' : ''}`}
                onClick={() => { saveRecentSearch(q, props.accountId); props.onOpenMessage(m) }}>
                <Avatar client={client} peer={m.chat} size={44} />
                <span className="dialog-main">
                  <span className="dialog-top">
                    <span className="dialog-name">{m.chat.displayName}</span>
                    <span className="dialog-time">{formatDialogTime(m.date)}</span>
                  </span>
                  <span className="dialog-preview search-snippet">
                    {m.isOutgoing ? 'ကိုယ်: ' : m.sender && m.chat.type === 'chat' ? `${m.sender.displayName}: ` : ''}
                    <Highlight text={previewText(m)} query={q} />
                  </span>
                </span>
              </button>
            )
          })}
        </>
      )}
      {/* Outside the messages section: under 'mine' a whole page can
          filter to zero own hits, and the way to keep searching must
          not disappear with it. */}
      {tab !== 'chats' && state?.next && (
        <button type="button" className="btn-secondary search-more" disabled={loadingMore}
          onClick={() => void runSearch(state.next)}>
          {loadingMore ? 'တင်နေတယ်…' : 'နောက်ထပ် ပြမယ်'}
        </button>
      )}
    </div>
  )
}

/* ================= in-chat search ================= */

export function InChatSearchPanel(props: {
  client: TgClient
  peer: Peer
  initialQuery?: string
  onJump: (m: Message) => void
  onJumpDate: (d: Date) => void
  onClose: () => void
}) {
  const { client, peer } = props
  const [query, setQuery] = useState(props.initialQuery ?? '')
  const [tab, setTab] = useState<SearchTab>('messages')
  const [results, setResults] = useState<Message[]>([])
  const [total, setTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | undefined>(undefined)
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fromUser, setFromUser] = useState<Peer | null>(null)
  const [memberQuery, setMemberQuery] = useState('')
  const [members, setMembers] = useState<Peer[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [memberError, setMemberError] = useState<string | null>(null)
  const [showMembers, setShowMembers] = useState(false)
  const [jumpDate, setJumpDate] = useState('')
  const runRef = useRef(0)
  /* Same stale-offset shape as global search: results/nextOffset from
     the previous query/tab/sender stay tappable during the debounce, and
     load-more fetched the new search from the old offset (first page
     skipped). Latch also blocks same-tick double load-more. */
  const loadedKeyRef = useRef<string | null>(null)
  const moreBusyRef = useRef(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => { inputRef.current?.focus() }, [])
  useEffect(() => { if (props.initialQuery) setQuery(props.initialQuery) }, [props.initialQuery])

  const run = useCallback(async (offset?: number) => {
    const q = query.trim()
    const key = `${peer.id}|${q}|${tab}|${fromUser?.id ?? ''}`
    if (offset !== undefined && (moreBusyRef.current || loadedKeyRef.current !== key)) return
    if (offset !== undefined) moreBusyRef.current = true
    const mediaOnly = tab !== 'messages' && tab !== 'all'
    if (!q && !mediaOnly) {
      /* Invalidate any in-flight search too: deleting the query before the
         response landed used to repopulate results for an empty box. */
      runRef.current += 1
      loadedKeyRef.current = null
      setResults([]); setTotal(0); setNextOffset(undefined)
      setIndex(0); setError(null); setLoading(false)
      return
    }
    const runId = ++runRef.current
    setLoading(true); setError(null)
    try {
      const res = await client.searchMessages({
        query: q, chatId: peer, limit: 30, offset,
        filter: filterFor(tab === 'all' ? 'messages' : tab),
        fromUser: fromUser ?? undefined,
      })
      if (runRef.current !== runId) return
      loadedKeyRef.current = key
      setResults((prev) => dedupeBy(offset ? [...prev, ...res] : [...res], (m) => m.id))
      setTotal(res.total)
      setNextOffset(res.next)
      if (!offset) setIndex(0)
    } catch (e) {
      if (runRef.current === runId) { setError(errorToBurmese(e)); if (!offset) setResults([]) }
    } finally {
      if (offset !== undefined) moreBusyRef.current = false
      if (runRef.current === runId) setLoading(false)
    }
  }, [client, peer, query, tab, fromUser])

  useEffect(() => {
    /* Clearing the box must clear its results at once, not after the
       debounce: the old hits (and count) stayed tappable under an
       empty box, and Enter jumped to one of them. */
    if (!query.trim() && (tab === 'messages' || tab === 'all')) { void run(); return }
    const t = setTimeout(() => void run(), 300)
    return () => clearTimeout(t)
  }, [run, query, tab])

  const goTo = (i: number) => {
    if (!results.length) return
    const clamped = Math.max(0, Math.min(results.length - 1, i))
    setIndex(clamped)
    props.onJump(results[clamped])
  }

  const memberRunRef = useRef(0)
  const loadMembers = async (mq: string) => {
    setMemberQuery(mq)
    if (peer.type !== 'chat') return
    /* Every keystroke fires a request; without a sequence guard a slow
       earlier response overwrote the list for the current text. */
    const runId = ++memberRunRef.current
    setMembersLoading(true); setMemberError(null)
    try {
      const list = await client.getChatMembers(peer, { query: mq, limit: 30, type: 'all' })
      if (memberRunRef.current === runId) setMembers(dedupeBy(list.map((m) => m.user), (u) => u.id))
    } catch (e) {
      /* A failed load painted "no members found" — same false-empty as
         shared media had; keep it distinct and retryable. */
      if (memberRunRef.current === runId) { setMembers([]); setMemberError(errorToBurmese(e)) }
    } finally {
      if (memberRunRef.current === runId) setMembersLoading(false)
    }
  }

  const inChatTabs: { id: SearchTab; label: string }[] = [
    { id: 'messages', label: 'စာ' }, { id: 'media', label: 'မီဒီယာ' },
    { id: 'links', label: 'လင့်ခ်' }, { id: 'files', label: 'ဖိုင်' },
    { id: 'voice', label: 'အသံ' }, { id: 'music', label: 'သီချင်း' }, { id: 'gif', label: 'GIF' },
  ]

  /* Same false-empty as global search: results (or none) from the
     previous query/tab/sender must not read as this search's answer
     during the debounce. Media tabs search with an empty query too,
     so their genuine no-hit state needs the same gate, not query text. */
  const inChatKey = `${peer.id}|${query.trim()}|${tab}|${fromUser?.id ?? ''}`
  const inChatPending = (!!query.trim() || (tab !== 'messages' && tab !== 'all'))
    && isSearchPending(loadedKeyRef.current, inChatKey)

  return (
    <div className="inchat-search-panel">
      <div className="search-box inchat-box">
        <IconSearch />
        <input ref={inputRef} value={query} placeholder="ရှာမယ်" aria-label="ဒီစကားဝိုင်းထဲ ရှာမယ်"
          autoComplete="off" autoCapitalize="none" autoCorrect="off" enterKeyHint="search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            /* Burmese IME composition Enter/Escape belong to the IME,
               not to jump-to-result / close. */
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter') { e.preventDefault(); goTo(index) }
            if (e.key === 'Escape') props.onClose()
          }} />
        {!query && <VoiceSearchButton onText={setQuery} />}
        {results.length > 0 && (
          <span className="inchat-count">{index + 1}/{total || results.length}</span>
        )}
        <button type="button" className="clear-btn" aria-label="အရင်တစ်ခု" disabled={!results.length || index >= results.length - 1}
          onClick={() => goTo(index + 1)}>
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="m6 15 6-6 6 6" /></svg>
        </button>
        <button type="button" className="clear-btn" aria-label="နောက်တစ်ခု" disabled={!results.length || index <= 0}
          onClick={() => goTo(index - 1)}>
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <button type="button" className="clear-btn" aria-label="ပိတ်မယ်" onClick={props.onClose}><IconClose /></button>
      </div>
      <div className="search-chips search-chips-sub">
        {inChatTabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id}
            className={`search-chip small ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
        {peer.type === 'chat' && (
          <button type="button" aria-pressed={!!fromUser} title={fromUser?.displayName}
            className={`search-chip small ${fromUser ? 'active' : ''}`}
            onClick={() => { setShowMembers((v) => !v); if (!members.length && !membersLoading) void loadMembers(memberQuery) }}>
            {fromUser ? fromUser.displayName : 'ပို့သူ'}
          </button>
        )}
        <DateChip value={jumpDate} emptyLabel="ရက်စွဲသို့" ariaLabel="ရက်စွဲသို့ သွားမယ်"
          onChange={(v) => {
            setJumpDate(v)
            if (v) props.onJumpDate(new Date(`${v}T12:00:00`))
          }} />
      </div>
      {showMembers && peer.type === 'chat' && (
        <div className="member-picker">
          <input className="sheet-input" value={memberQuery} placeholder="အဖွဲ့ဝင် ရှာမယ်" aria-label="အဖွဲ့ဝင် ရှာမယ်"
            onChange={(e) => void loadMembers(e.target.value)} />
          <div className="member-list">
            <button type="button" className="dialog-row" onClick={() => { setFromUser(null); setShowMembers(false) }}>
              <span className="dialog-main"><span className="dialog-name">လူတိုင်း</span></span>
            </button>
            {members.map((m) => (
              <button key={m.id} type="button" className="dialog-row"
                onClick={() => { setFromUser(m); setShowMembers(false) }}>
                <Avatar client={client} peer={m} size={36} />
                <span className="dialog-main">
                  <span className="dialog-name">{m.displayName}</span>
                  {m.username && <span className="dialog-preview">@{m.username}</span>}
                </span>
              </button>
            ))}
            {membersLoading && members.length === 0 && <p className="list-status">ရှာနေတယ်…</p>}
            {memberError && !membersLoading && (
              <p className="list-status">{memberError}{' '}
                <button type="button" className="btn-ghost" onClick={() => void loadMembers(memberQuery)}>ထပ်စမ်းမယ်</button>
              </p>
            )}
            {!membersLoading && !memberError && members.length === 0 && <p className="list-status">အဖွဲ့ဝင် မတွေ့ဘူး</p>}
          </div>
        </div>
      )}
      {(loading || (inChatPending && !error)) && <p className="list-status">ရှာနေတယ်…</p>}
      {error && !loading && <p className="list-status">{error}</p>}
      {!loading && !inChatPending && (query.trim() || (tab !== 'messages' && tab !== 'all'))
        && results.length === 0 && !error && (
        <p className="list-status">ဒီ chat ထဲမှာ မတွေ့ဘူး</p>
      )}
      {results.length > 0 && (
        <div className="inchat-results">
          {results.map((m, i) => (
            <button key={m.id} type="button"
              className={`inchat-result-row ${i === index ? 'active' : ''}`}
              onClick={() => goTo(i)}>
              <span className="dialog-time">{formatDialogTime(m.date)}</span>
              <span className="inchat-result-text">
                {m.sender && peer.type === 'chat' ? `${m.sender.displayName}: ` : ''}
                <Highlight text={previewText(m)} query={query} />
              </span>
            </button>
          ))}
          {nextOffset !== undefined && (
            <button type="button" className="btn-secondary search-more" disabled={loading}
              onClick={() => void run(nextOffset)}>
              နောက်ထပ် ပြမယ်
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* ================= shared media gallery ================= */

type SharedTab = 'media' | 'files' | 'links' | 'voice' | 'gif'
const SHARED_FILTERS: Record<SharedTab, ReturnType<typeof filterFor>> = {
  media: SearchFilters.PhotoAndVideo,
  files: SearchFilters.Document,
  links: SearchFilters.Url,
  voice: SearchFilters.RoundAndVoice,
  gif: SearchFilters.Gif,
}

function MediaThumb({ client, msg, onJump }: { client: TgClient; msg: Message; onJump: (m: Message) => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const media = msg.media
  useEffect(() => {
    if (!media || (media.type !== 'photo' && media.type !== 'video' && media.type !== 'sticker')) return
    let cancelled = false
    let objectUrl: string | null = null
    ;(async () => {
      try {
        const thumbs = (media as unknown as {
          thumbnails?: readonly { width: number; height: number; type: string; isVideo: boolean }[]
        }).thumbnails ?? []
        /* thumbs[1] blindly could be a stripped/video thumb; with no
           thumbs at all this downloaded the FULL video/sticker just to
           paint a grid cell. Pick a real still near cell width, and
           only photos fall back to the full file. */
        const idx = pickThumbIndex(
          thumbs.map((t) => ({ width: t.width, height: t.height, type: t.type, isVideo: t.isVideo })), 320)
        const target = idx >= 0 ? thumbs[idx]
          : media.type === 'photo' ? (media.getThumbnail('m') ?? media) : null
        if (!target) return
        const buf = await client.downloadAsBuffer(target as never)
        if (!cancelled) {
          objectUrl = URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' }))
          setUrl(objectUrl)
        }
      } catch { /* placeholder stays */ }
    })()
    /* Blob URLs were never revoked — every gallery thumb stayed in
       memory for the whole session. */
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [client, media])
  return (
    <button type="button" className="shared-thumb" onClick={() => onJump(msg)}
      aria-label={mediaLabel(msg) || 'မီဒီယာ'}>
      {url ? <img src={url} alt="" loading="lazy" onError={() => setUrl(null)} /> : <span className="shared-thumb-placeholder">{mediaLabel(msg)}</span>}
      {media?.type === 'video' && <span className="shared-thumb-badge"><IconPlay size={11} /></span>}
    </button>
  )
}

export function SharedMediaSection(props: {
  client: TgClient; peer: Peer; onJump: (m: Message) => void
}) {
  const [tab, setTab] = useState<SharedTab>('media')
  const [items, setItems] = useState<Message[]>([])
  const [nextOffset, setNextOffset] = useState<number | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const runRef = useRef(0)
  const moreBusyRef = useRef(false)

  const load = useCallback(async (offset?: number) => {
    if (offset !== undefined && moreBusyRef.current) return
    if (offset !== undefined) moreBusyRef.current = true
    const runId = ++runRef.current
    setLoading(true); setLoadError(null)
    try {
      const res = await props.client.searchMessages({
        query: '', chatId: props.peer, limit: 30, offset, filter: SHARED_FILTERS[tab],
      })
      if (runRef.current !== runId) return
      setItems((prev) => dedupeBy(offset ? [...prev, ...res] : [...res], (m) => m.id))
      setNextOffset(res.next)
      setLoaded(true)
    } catch (e) {
      /* A failed load used to paint the honest-empty state — the user
         was told the chat has no media when the network just failed. */
      if (runRef.current === runId) {
        if (!offset) setItems([])
        setLoaded(true); setLoadError(errorToBurmese(e))
      }
    } finally {
      if (offset !== undefined) moreBusyRef.current = false
      if (runRef.current === runId) setLoading(false)
    }
  }, [props.client, props.peer, tab])

  /* nextOffset must clear with the items: it survived a tab/peer switch,
     so load-more fetched the new tab from the old tab's offset. */
  useEffect(() => { setItems([]); setLoaded(false); setNextOffset(undefined); void load() }, [load])

  const tabs: { id: SharedTab; label: string }[] = [
    { id: 'media', label: 'မီဒီယာ' }, { id: 'files', label: 'ဖိုင်' },
    { id: 'links', label: 'လင့်ခ်' }, { id: 'voice', label: 'အသံ' }, { id: 'gif', label: 'GIF' },
  ]
  return (
    <div className="shared-media">
      <p className="sheet-section">မျှဝေထားတာများ</p>
      <div className="search-chips search-chips-sub">
        {tabs.map((t) => (
          <button key={t.id} type="button" className={`search-chip small ${tab === t.id ? 'active' : ''}`}
            aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      {loading && items.length === 0 && <p className="list-status">တင်နေတယ်…</p>}
      {loadError && !loading && (
        <p className="list-status">{loadError}{' '}
          <button type="button" className="btn-ghost" onClick={() => void load()}>ထပ်စမ်းမယ်</button>
        </p>
      )}
      {loaded && !loading && !loadError && items.length === 0 && <p className="list-status">ဒီအမျိုးအစား မရှိသေးဘူး</p>}
      {(tab === 'media' || tab === 'gif') ? (
        <div className="shared-grid">
          {items.map((m) => <MediaThumb key={m.id} client={props.client} msg={m} onJump={props.onJump} />)}
        </div>
      ) : (
        <div className="shared-list">
          {items.map((m) => (
            <button key={m.id} type="button" className="dialog-row" onClick={() => props.onJump(m)}>
              <span className="doc-icon"><IconFile /></span>
              <span className="dialog-main">
                <span className="dialog-name shared-name">{previewText(m)}</span>
                <span className="dialog-preview">{formatDialogTime(m.date)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {nextOffset !== undefined && (
        <button type="button" className="btn-secondary search-more" disabled={loading}
          onClick={() => void load(nextOffset)}>
          {loading ? 'တင်နေတယ်…' : 'နောက်ထပ် ပြမယ်'}
        </button>
      )}
    </div>
  )
}

/* ================= pinned list ================= */

export function PinnedBar(props: {
  client: TgClient; peer: Peer; onJump: (m: Message) => void
}) {
  const [pinned, setPinned] = useState<Message[]>([])
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const peer = props.peer
  const canPin = canPinInChat(peer as never)
  /* No run guard before: a slow pinned load for chat A landing after
     switching to B showed A's pinned bar in B (tap jumped to A's
     message), and A's bar stayed tappable until B's load resolved. */
  const loadRunRef = useRef(0)
  const busyRef = useRef(false)
  const load = useCallback(() => {
    const run = ++loadRunRef.current
    props.client.searchMessages({ query: '', chatId: props.peer, limit: 20, filter: SearchFilters.Pinned })
      .then((res) => { if (loadRunRef.current === run) { setPinned([...res]); setIdx(0) } })
      .catch(() => { if (loadRunRef.current === run) setPinned([]) })
  }, [props.client, props.peer])
  useEffect(() => {
    setOpen(false); setErr(''); setConfirmAll(false); setPinned([]); setIdx(0); load()
  }, [load])
  useEffect(() => {
    const onChange = () => load()
    window.addEventListener('xchat-pinned-changed', onChange)
    return () => window.removeEventListener('xchat-pinned-changed', onChange)
  }, [load])
  if (!pinned.length) return null
  const cur = pinned[Math.min(idx, pinned.length - 1)]
  const tapBar = () => {
    props.onJump(cur)
    if (pinned.length > 1) setIdx((i) => (i + 1) % pinned.length)
  }
  /* State-only busy let a same-tick double-tap (or unpin-one + unpin-all
     two-finger) fire both writes — busyRef above latches synchronously. */
  const unpinOne = async (m: Message) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setErr('')
    setPinned((prev) => prev.filter((p) => p.id !== m.id))
    try {
      await props.client.unpinMessage({ message: m })
      window.dispatchEvent(new CustomEvent('xchat-pinned-changed', {
        detail: { chatId: props.peer.id, msgId: m.id, pinned: false },
      }))
    } catch (e) { setErr(errorToBurmese(e)); load() }
    busyRef.current = false
    setBusy(false)
  }
  const unpinAll = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setErr('')
    try {
      await props.client.unpinAllMessages(props.peer)
      setPinned([]); setOpen(false); setConfirmAll(false)
      window.dispatchEvent(new CustomEvent('xchat-pinned-changed', {
        detail: { chatId: props.peer.id, pinned: false },
      }))
    } catch (e) { setErr(errorToBurmese(e)); load() }
    busyRef.current = false
    setBusy(false)
  }
  return (
    <div className="pinned-bar-wrap">
      <div className="pinned-bar">
        {pinned.length > 1 && (
          <span className="pinned-segs" aria-hidden="true">
            {pinned.map((m, i) => (
              <span key={m.id} className={i === Math.min(idx, pinned.length - 1) ? 'pinned-seg active' : 'pinned-seg'} />
            ))}
          </span>
        )}
        <button type="button" className="pinned-bar-main" onClick={tapBar}
          aria-label={pinned.length > 1 ? `ပင်ထိုးထားတဲ့ စာ ${Math.min(idx, pinned.length - 1) + 1}/${pinned.length} ဆီ သွားမယ်` : 'ပင်ထိုးထားတဲ့ စာဆီ သွားမယ်'}>
          <strong>ပင်ထိုးထားတယ်{pinned.length > 1 ? ` (${Math.min(idx, pinned.length - 1) + 1}/${pinned.length})` : ''}</strong>
          <span>{previewText(cur)}</span>
        </button>
        <svg className="pinned-icon" width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 17v5" /><path d="M9 3h6l1 7 3 3H5l3-3 1-7Z" />
        </svg>
        {pinned.length > 1 && (
          <button type="button" className="pinned-toggle" aria-expanded={open}
            aria-label={open ? 'ပင်ထိုးထားတဲ့ စာရင်း ပိတ်မယ်' : 'ပင်ထိုးထားတဲ့ စာရင်း ဖွင့်မယ်'}
            onClick={() => setOpen((v) => !v)}>
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {open ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
            </svg>
          </button>
        )}
      </div>
      {err && <p className="pinned-err" role="alert">{err}</p>}
      {open && (
        <div className="pinned-list">
          {pinned.map((m) => (
            <div key={m.id} className="pinned-row">
              <button type="button" className="inchat-result-row pinned-row-main"
                onClick={() => { setOpen(false); props.onJump(m) }}>
                <span className="dialog-time">{formatDialogTime(m.date)}</span>
                <span className="inchat-result-text">{previewText(m)}</span>
              </button>
              {canPin && (
                <button type="button" className="pinned-unpin" disabled={busy}
                  aria-label="ဒီစာကို ပင် ဖြုတ်မယ်" onClick={() => void unpinOne(m)}>
                  <IconClose />
                </button>
              )}
            </div>
          ))}
          {!canPin ? null : confirmAll ? (
            <div className="pinned-confirm">
              <span>ပင်ထိုးထားတာ အားလုံး ဖြုတ်မလား?</span>
              <button type="button" className="pinned-confirm-yes" disabled={busy} onClick={() => void unpinAll()}>ဖြုတ်မယ်</button>
              <button type="button" disabled={busy} onClick={() => setConfirmAll(false)}>မလုပ်ဘူး</button>
            </div>
          ) : (
            <button type="button" className="pinned-unpin-all" disabled={busy} onClick={() => setConfirmAll(true)}>
              အားလုံး ပင် ဖြုတ်မယ်
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* ================= emoji / sticker / GIF picker with search ================= */

const EMOJI_KEYWORDS: [string, string][] = [
  ['😀', 'smile happy ပျော်'], ['😁', 'grin happy'], ['😂', 'laugh joy ရယ်'], ['🤣', 'rofl laugh ရယ်'],
  ['😊', 'blush happy'], ['😍', 'love heart ချစ်'], ['🥰', 'love adore ချစ်'], ['😘', 'kiss နမ်း'],
  ['😎', 'cool sunglasses'], ['🤔', 'think စဉ်းစား'], ['😴', 'sleep အိပ်'], ['😢', 'cry sad ငို ဝမ်းနည်း'],
  ['😭', 'sob cry ငို'], ['😡', 'angry mad စိတ်ဆိုး'], ['🥳', 'party celebrate ပွဲ'], ['🤯', 'mind blown အံ့ဩ'],
  ['😱', 'scream fear ကြောက်'], ['🙏', 'pray please ကျေးဇူး'], ['👍', 'thumbs up like ကောင်း'], ['👎', 'thumbs down dislike'],
  ['👏', 'clap လက်ခုပ်'], ['🙌', 'hands celebrate'], ['💪', 'muscle strong အား'], ['🔥', 'fire hot မီး'],
  ['❤️', 'heart love အသည်း ချစ်'], ['💔', 'broken heart'], ['💯', 'hundred perfect'], ['🎉', 'party tada ပွဲ'],
  ['✨', 'sparkles star'], ['⭐', 'star ကြယ်'], ['🌙', 'moon လ'], ['☀️', 'sun နေ'],
  ['🍀', 'clover luck ကံ'], ['🌸', 'flower cherry ပန်း'], ['🍔', 'burger food စား'], ['🍕', 'pizza food'],
  ['☕', 'coffee ကော်ဖီ'], ['🍺', 'beer'], ['⚽', 'football soccer ဘောလုံး'], ['🎮', 'game ဂိမ်း'],
  ['🎵', 'music note သီချင်း'], ['📷', 'camera ဓာတ်ပုံ'], ['✈️', 'plane travel လေယာဉ်'], ['🚗', 'car ကား'],
  ['🏠', 'home house အိမ်'], ['💰', 'money ပိုက်ဆံ'], ['📱', 'phone ဖုန်း'], ['💻', 'computer laptop'],
  ['📚', 'books စာအုပ်'], ['✏️', 'pencil ခဲတံ'], ['✅', 'check done မှန်'], ['❌', 'cross wrong မှား'],
  ['⚠️', 'warning သတိ'], ['❓', 'question မေး'], ['❗', 'exclamation'], ['💤', 'sleep zzz အိပ်'],
  ['👀', 'eyes look ကြည့်'], ['🫡', 'salute'], ['🤝', 'handshake လက်ဆွဲ'], ['🐱', 'cat ကြောင်'],
  ['🐶', 'dog ခွေး'], ['🌧️', 'rain မိုး'], ['🎂', 'cake birthday မွေးနေ့'], ['🎁', 'gift present လက်ဆောင်'],
  ['💡', 'idea bulb အကြံ'], ['⏰', 'alarm clock အချိန်'], ['📌', 'pin ပင်'], ['🔍', 'search ရှာ'],
  ['😅', 'sweat smile'], ['🥺', 'pleading cute'], ['🤗', 'hug ဖက်'],
  ['😇', 'angel'], ['🥲', 'tear smile'], ['🫠', 'melting'], ['👋', 'wave hello မင်္ဂလာပါ'],
]

interface StickerItem { raw: never; emoji: string; id: string }
interface GifItem { id: string; queryId: string; document?: never; title: string }


/* Raw TL document -> download location (avoids Document/Sticker wrappers). */
interface RawDocLike {
  id: never; accessHash: never; fileReference: never; mimeType?: string
  size?: number | { toNumber?: () => number }
  thumbs?: { _: string; type?: string }[]
}
function docLocation(raw: RawDocLike, thumbSize = ''): never {
  return {
    _: 'inputDocumentFileLocation', id: raw.id, accessHash: raw.accessHash,
    fileReference: raw.fileReference, thumbSize,
  } as never
}
function docSize(raw: RawDocLike): number {
  if (typeof raw.size === 'number') return raw.size
  return raw.size?.toNumber?.() ?? Infinity
}

function StickerThumb({ client, item, onPick }: { client: TgClient; item: StickerItem; onPick: () => void }) {
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    ;(async () => {
      try {
        const raw = item.raw as unknown as { attributes?: { _: string }[]; mimeType?: string }
        // Animated .tgs stickers can't render in an <img>/<video> — keep the emoji fallback
        // instead of downloading them and showing a broken image.
        if (raw.mimeType && !raw.mimeType.startsWith('image/') && !raw.mimeType.startsWith('video/')) return
        const attr = raw.attributes?.find((a) => a._ === 'documentAttributeSticker' || a._ === 'documentAttributeCustomEmoji')
        const attr2 = raw.attributes?.find((a) => a._ === 'documentAttributeImageSize' || a._ === 'documentAttributeVideo')
        const sticker = new Sticker(item.raw as never, attr as never, attr2 as never)
        const buf = await client.downloadAsBuffer(sticker as never)
        if (!cancelled) {
          const video = Boolean(sticker.mimeType?.includes('video'))
          objectUrl = URL.createObjectURL(new Blob([buf as BlobPart], { type: video ? 'video/webm' : 'image/webp' }))
          setMedia({ url: objectUrl, video })
        }
      } catch { /* emoji fallback */ }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [client, item])
  return (
    <button type="button" className="sticker-btn" onClick={onPick} aria-label={`Sticker ${item.emoji}`}>
      {media && !broken
        ? (media.video
          ? <video src={media.url} autoPlay={shouldAutoplayAnimation(loadPowerPrefs())} loop muted playsInline onError={() => setBroken(true)} />
          : <img src={media.url} alt={item.emoji} loading="lazy" onError={() => setBroken(true)} />)
        : <span className="sticker-fallback">{item.emoji || '🙂'}</span>}
    </button>
  )
}

function GifThumb({ client, item, onPick }: { client: TgClient; item: GifItem; onPick: () => void }) {
  const [media, setMedia] = useState<{ url: string; video: boolean } | null>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    ;(async () => {
      try {
        if (!item.document) return
        const raw = item.document as unknown as RawDocLike
        // External thumb URLs are blocked by our CSP (img-src blob: only), so
        // fetch the preview through MTProto: document thumbnail first, else
        // the (small) GIF/MP4 itself so the cell actually shows the GIF.
        const thumbTypes = (raw.thumbs ?? [])
          .filter((t) => t._ === 'photoSize' && t.type)
          .map((t) => t.type as string)
        const thumb = ['m', 's'].find((t) => thumbTypes.includes(t)) ?? thumbTypes[0] ?? null
        const mime = raw.mimeType ?? ''
        let target: unknown = thumb ? docLocation(raw, thumb) : null
        let video = false
        let type = 'image/jpeg'
        if (!target && docSize(raw) <= 2_500_000
          && (mime.startsWith('video/') || mime === 'image/gif')) {
          target = docLocation(raw)
          video = mime.startsWith('video/')
          type = mime
        }
        if (!target) return
        const buf = await client.downloadAsBuffer(target as never)
        if (!cancelled && buf.length > 0) {
          objectUrl = URL.createObjectURL(new Blob([buf as BlobPart], { type }))
          setMedia({ url: objectUrl, video })
        }
      } catch { /* placeholder stays */ }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [client, item])
  return (
    <button type="button" className="gif-btn" onClick={onPick} aria-label={`GIF ${item.title}`}>
      {media && !broken
        ? (media.video
          ? <video src={media.url} autoPlay={shouldAutoplayAnimation(loadPowerPrefs())} loop muted playsInline onError={() => setBroken(true)} />
          : <img src={media.url} alt="" loading="lazy" onError={() => setBroken(true)} />)
        : <span>GIF</span>}
      <small>{item.title}</small>
    </button>
  )
}

export function EmojiStickerGifPicker(props: {
  client: TgClient
  peer: Peer
  onEmoji: (e: string) => void
  onSendSticker: (rawDoc: never) => void
  onSendGif: (item: GifItem) => void
  onError: (s: string) => void
}) {
  const [tab, setTab] = useState<'emoji' | 'sticker' | 'gif'>('emoji')
  const [query, setQuery] = useState('')
  const [stickers, setStickers] = useState<StickerItem[]>([])
  const [gifs, setGifs] = useState<GifItem[]>([])
  const [loading, setLoading] = useState(false)
  const runRef = useRef(0)
  /* Same-tick double-tap on a sticker/GIF sent it twice: the parent
     closes the picker on pick, but both taps fire before unmount.
     Reset when the user changes tab/query (picker still open then). */
  const pickedRef = useRef(false)
  useEffect(() => { pickedRef.current = false }, [tab, query])
  const pickOnce = (fn: () => void) => {
    if (pickedRef.current) return
    pickedRef.current = true
    fn()
  }

  const emojis = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = !q
      ? EMOJI_KEYWORDS.map(([e]) => e)
      : EMOJI_KEYWORDS.filter(([e, kw]) => e === q || kw.toLowerCase().includes(q)).map(([e]) => e)
    return [...new Set(list)]
  }, [query])

  useEffect(() => {
    if (tab === 'emoji') {
      /* Invalidate an in-flight sticker/GIF search: its error toast used
         to appear over the emoji tab the user had already switched to. */
      runRef.current += 1
      setLoading(false)
      return
    }
    const q = query.trim()
    const runId = ++runRef.current
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        if (tab === 'sticker') {
          const res = await props.client.call({
            _: 'messages.searchStickers', q: q || 'happy', emoticon: '', langCode: ['my', 'en'],
            offset: 0, limit: 24, hash: 0 as never,
          }) as unknown as { stickers?: { id?: unknown; attributes?: { _: string; alt?: string }[] }[] }
          if (runRef.current !== runId) return
          const seenSticker = new Set<string>()
          setStickers((res.stickers ?? []).map((s, i) => ({
            raw: s as never,
            id: s.id != null ? String(s.id) : `sticker-${i}`,
            emoji: s.attributes?.find((a) => a._ === 'documentAttributeSticker')?.alt ?? '🙂',
          })).filter((s) => !seenSticker.has(s.id) && (seenSticker.add(s.id), true)))
        } else {
          const bot = await props.client.getPeer('gif')
          const res = await props.client.call({
            _: 'messages.getInlineBotResults',
            bot: bot.inputPeer as never, peer: props.peer.inputPeer,
            query: q || 'happy', offset: '',
          }) as unknown as {
            queryId: string
            results?: { id: string; title?: string; document?: never }[]
          }
          if (runRef.current !== runId) return
          const seenGif = new Set<string>()
          setGifs((res.results ?? []).map((r) => ({
            id: r.id, queryId: String(res.queryId), document: r.document, title: r.title ?? 'GIF',
          })).filter((g) => !seenGif.has(g.id) && (seenGif.add(g.id), true)))
        }
      } catch (e) {
        if (runRef.current === runId) {
          // Don't leave the previous query's results looking like this query's.
          if (tab === 'sticker') setStickers([])
          else setGifs([])
          props.onError(errorToBurmese(e))
        }
      } finally { if (runRef.current === runId) setLoading(false) }
    }, 450)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, query])

  return (
    <div className="emoji-picker picker-search">
      <div className="picker-tabs">
        {([['emoji', 'အီမိုဂျီ'], ['sticker', 'စတစ်ကာ'], ['gif', 'GIF']] as const).map(([v, label]) => (
          <button key={v} type="button" className={`search-chip small ${tab === v ? 'active' : ''}`}
            aria-pressed={tab === v}
            onClick={() => setTab(v)}>{label}</button>
        ))}
        <div className="search-box picker-search-box">
          <IconSearch />
          <input value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'emoji' ? 'Emoji ရှာမယ် (ဥပမာ love)' : tab === 'sticker' ? 'Sticker ရှာမယ်' : 'GIF ရှာမယ်'}
            aria-label="ရှာမယ်" autoComplete="off" autoCapitalize="none" autoCorrect="off" enterKeyHint="search" />
          {query && (
            <button type="button" className="clear-btn" aria-label="ရှင်းမယ်" onClick={() => setQuery('')}><IconClose /></button>
          )}
        </div>
      </div>
      {tab === 'emoji' && (
        <div className="emoji-grid">
          {emojis.map((e) => (
            <button key={e} type="button" className="emoji-btn" aria-label={`Emoji ${e}`}
              onClick={() => props.onEmoji(e)}>{e}</button>
          ))}
          {emojis.length === 0 && <p className="list-status">Emoji မတွေ့ဘူး။ စကားလုံး ပြောင်းရှာကြည့်ပါ။</p>}
        </div>
      )}
      {tab === 'sticker' && (
        <div className={`sticker-grid${loading && stickers.length > 0 ? ' picker-grid-loading' : ''}`} aria-busy={loading}>
          {loading && stickers.length === 0 && <p className="list-status">ရှာနေတယ်…</p>}
          {!loading && stickers.length === 0 && <p className="list-status">Sticker မတွေ့ဘူး။ စကားလုံး ပြောင်းရှာကြည့်ပါ။</p>}
          {stickers.map((s) => (
            <StickerThumb key={s.id} client={props.client} item={s} onPick={() => pickOnce(() => props.onSendSticker(s.raw))} />
          ))}
        </div>
      )}
      {tab === 'gif' && (
        <div className={`sticker-grid${loading && gifs.length > 0 ? ' picker-grid-loading' : ''}`} aria-busy={loading}>
          {loading && gifs.length === 0 && <p className="list-status">ရှာနေတယ်…</p>}
          {!loading && gifs.length === 0 && <p className="list-status">GIF မတွေ့ဘူး။ စကားလုံး ပြောင်းရှာကြည့်ပါ။</p>}
          {gifs.map((g) => (
            <GifThumb key={g.id} client={props.client} item={g} onPick={() => pickOnce(() => props.onSendGif(g))} />
          ))}
        </div>
      )}
    </div>
  )
}
