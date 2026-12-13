/* Pure helpers for the News feed (subscribed-channel posts), kept
   mtcute-free so they can be unit-tested without the client. */

export interface NewsPostLike {
  id: number
  date: Date
  chat: { id: number }
  groupedIdUnique?: string | null
  text?: string
  isService?: boolean
}

export function newsPostKey(p: NewsPostLike): string {
  return `${p.chat.id}:${p.id}`
}

/* Newest first; same-second posts from different channels order by
   chat/message id so the feed never reshuffles between renders. */
export function sortNewsPosts<T extends NewsPostLike>(posts: T[]): T[] {
  return [...posts].sort((a, b) =>
    b.date.getTime() - a.date.getTime()
    || b.chat.id - a.chat.id
    || b.id - a.id)
}

/* Merge a freshly fetched page into the feed: the same post can
   arrive twice (refresh overlap, load-more boundary, a channel
   listed in both the main and archived dialog lists). */
export function mergeNewsPosts<T extends NewsPostLike>(
  existing: T[],
  incoming: T[],
): T[] {
  const byKey = new Map<string, T>()
  for (const p of existing) byKey.set(newsPostKey(p), p)
  for (const p of incoming) byKey.set(newsPostKey(p), p)
  return sortNewsPosts([...byKey.values()])
}

export interface NewsFeedItem<T extends NewsPostLike> {
  msg: T
  /** Posts in the same album (1 = a normal single post). */
  albumCount: number
  date: Date
}

/* An album is several messages sharing a grouped id; showing each
   photo as its own card floods the feed. Collapse to one card —
   the representative is the item carrying the caption when there
   is one (tapping it opens the channel at that post), the date is
   the album's newest item. */
export function collapseNewsAlbums<T extends NewsPostLike>(
  posts: T[],
  preserveOrder = false,
): NewsFeedItem<T>[] {
  const items: NewsFeedItem<T>[] = []
  const albumAt = new Map<string, number>()
  for (const p of preserveOrder ? posts : sortNewsPosts(posts)) {
    const gid = p.groupedIdUnique
    if (!gid) {
      items.push({ msg: p, albumCount: 1, date: p.date })
      continue
    }
    const at = albumAt.get(gid)
    if (at === undefined) {
      albumAt.set(gid, items.length)
      items.push({ msg: p, albumCount: 1, date: p.date })
      continue
    }
    const item = items[at]
    item.albumCount += 1
    if (p.date.getTime() > item.date.getTime()) item.date = p.date
    if (!item.msg.text?.trim() && p.text?.trim()) item.msg = p
  }
  if (preserveOrder) return items
  return items.sort((a, b) =>
    b.date.getTime() - a.date.getTime()
    || b.msg.chat.id - a.msg.chat.id
    || b.msg.id - a.msg.id)
}

export interface NewsChannelLike {
  peerId: number
  kind: string
  username?: string | null
  /** Last post time (ms); 0 when unknown. */
  lastTime: number
}

/* Which channels the feed reads: broadcast channels only, most
   recently active first, capped so one refresh cannot fan out to
   hundreds of history requests. The ensured channel (@xsitemm,
   shown joined or as preview) is always kept even when it falls
   outside the cap. Duplicate listings (main + archived) collapse
   to the freshest row. */
export function selectNewsChannels<T extends NewsChannelLike>(
  channels: T[],
  cap: number,
  ensureUsername?: string,
): T[] {
  const byId = new Map<number, T>()
  for (const c of channels) {
    if (c.kind !== 'channel') continue
    const prev = byId.get(c.peerId)
    if (!prev || c.lastTime > prev.lastTime) byId.set(c.peerId, c)
  }
  const sorted = [...byId.values()].sort((a, b) =>
    b.lastTime - a.lastTime || a.peerId - b.peerId)
  const picked = sorted.slice(0, Math.max(0, cap))
  if (ensureUsername) {
    const wanted = ensureUsername.toLowerCase()
    const ensured = sorted.find((c) => c.username?.toLowerCase() === wanted)
    if (ensured && !picked.some((c) => c.peerId === ensured.peerId)) {
      picked.push(ensured)
    }
  }
  return picked
}

/* Pull-to-refresh: only from the very top, only a deliberate pull.
   A short drag is ordinary scroll bounce and must not refetch. */
export const NEWS_PULL_TRIGGER_PX = 72
export function newsPullShouldRefresh(scrollTop: number, dy: number): boolean {
  return scrollTop <= 0 && dy > NEWS_PULL_TRIGGER_PX
}

/* ---- News layout helpers (For you / Added, official-Telegram-style
   feed): deterministic muted channel-name colour, compact view
   counts, Burmese relative time, per-account Added list, search. */

/* Muted hues only (X Chat palette rule: no saturated/browser blue).
   The UI mixes the colour toward --text so it stays readable on
   both the light and dark glass. */
export const NEWS_CHANNEL_COLORS = [
  '#b5654d', '#5c7355', '#43706c', '#71586c',
  '#96604a', '#5b7fa6', '#8a6d3b', '#6b7f8e',
] as const

export function newsChannelColor(peerId: number): string {
  const n = Math.abs(Math.trunc(peerId)) || 0
  return NEWS_CHANNEL_COLORS[n % NEWS_CHANNEL_COLORS.length]
}

/** 999 / 1.2K / 34K / 1.5M — the eye-count shape in the feed head. */
export function formatNewsViews(views: number): string {
  if (!Number.isFinite(views) || views <= 0) return ''
  if (views < 1000) return String(Math.floor(views))
  const trim = (v: number) => (v >= 100 ? String(Math.round(v))
    : v.toFixed(1).replace(/\.0$/, ''))
  if (views < 1_000_000) return `${trim(views / 1000)}K`
  return `${trim(views / 1_000_000)}M`
}

/** Burmese relative time for the post head (right of the eye count). */
export function newsRelativeTime(date: Date, now: Date = new Date()): string {
  const sec = Math.floor((now.getTime() - date.getTime()) / 1000)
  if (sec < 60) return 'အခုလေးတင်'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} မိနစ်`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `${hours} နာရီ`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'မနေ့က'
  if (days < 7) return `${days} ရက်`
  if (days < 30) return `${Math.floor(days / 7)} ပတ်`
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`
}

/* Text clamp: compact display clamps tighter than expanded; the
   Show more button only appears when the text plausibly overflows
   the clamp (length or explicit line breaks). */
export function newsClampLines(expandedDisplay: boolean): number {
  return expandedDisplay ? 8 : 3
}

export function newsTextNeedsShowMore(
  text: string,
  expandedDisplay: boolean,
): boolean {
  const lines = newsClampLines(expandedDisplay)
  const breaks = text.split('\n').length
  if (breaks > lines) return true
  return text.length > lines * 62
}

/* Added-to-News list, persisted per account in localStorage.
   null = never customised, which means "default: every subscribed
   channel" — the caller materialises the list on first toggle.
   Username is kept so an added-but-not-subscribed (recommended)
   channel can be re-resolved on the next visit. */
export interface NewsAddedChannel {
  id: number
  username: string | null
}

export function parseNewsAdded(raw: string | null): NewsAddedChannel[] | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const out: NewsAddedChannel[] = []
    const seen = new Set<number>()
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const { id, username } = row as { id?: unknown; username?: unknown }
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id === 0) continue
      if (seen.has(id)) continue
      seen.add(id)
      out.push({
        id,
        username: typeof username === 'string' && username ? username : null,
      })
    }
    return out
  } catch {
    return null
  }
}

export function serializeNewsAdded(list: NewsAddedChannel[]): string {
  return JSON.stringify(list)
}

export function toggleNewsAdded(
  list: NewsAddedChannel[],
  channel: NewsAddedChannel,
  on: boolean,
): NewsAddedChannel[] {
  const rest = list.filter((c) => c.id !== channel.id)
  return on ? [...rest, channel] : rest
}

/* Recommended pool: similar channels minus anything already
   subscribed (or already picked), broadcast only, capped so one
   refresh cannot fan out into dozens of history requests. */
export function pickRecommendedChannels<T extends NewsChannelLike>(
  candidates: T[],
  subscribedIds: ReadonlySet<number>,
  cap: number,
): T[] {
  const out: T[] = []
  const seen = new Set<number>()
  for (const c of candidates) {
    if (out.length >= Math.max(0, cap)) break
    if (c.kind !== 'channel') continue
    if (subscribedIds.has(c.peerId) || seen.has(c.peerId)) continue
    seen.add(c.peerId)
    out.push(c)
  }
  return out
}

/* Search pill: matches channel name, @username, or post text.
   A leading @ in the query is ignored so "@xsitemm" still hits. */
export function newsSearchMatches(
  query: string,
  fields: { name: string; username?: string | null; text?: string | null },
): boolean {
  const q = query.trim().toLowerCase().replace(/^@/, '')
  if (!q) return true
  return fields.name.toLowerCase().includes(q)
    || (fields.username ?? '').toLowerCase().includes(q)
    || (fields.text ?? '').toLowerCase().includes(q)
}

/* ---- For you discovery beyond joined channels ----
   Official Telegram's For-you ranking is server-side and not exposed
   over MTProto. What a client CAN do: similar channels to joined
   ones (channels.getChannelRecommendations via getSimilarChannels)
   plus public search (contacts.search, broadcasts only). Candidates
   are ranked by subscriber count, and their posts get a popularity
   boost by views when ordering For you. The UI says this honestly. */

export interface NewsDiscoveryLike extends NewsChannelLike {
  /** Subscriber count when known (raw channel participantsCount). */
  members?: number | null
}

/** Rank discovery candidates: most subscribers first, unknown counts
    last, stable by peer id. Dedupes and drops subscribed channels. */
export function rankDiscoveryChannels<T extends NewsDiscoveryLike>(
  candidates: T[],
  subscribedIds: ReadonlySet<number>,
  cap: number,
): T[] {
  const byId = new Map<number, T>()
  for (const c of candidates) {
    if (c.kind !== 'channel' || subscribedIds.has(c.peerId)) continue
    const prev = byId.get(c.peerId)
    if (!prev || (c.members ?? -1) > (prev.members ?? -1)) byId.set(c.peerId, c)
  }
  return [...byId.values()]
    .sort((a, b) => (b.members ?? -1) - (a.members ?? -1) || a.peerId - b.peerId)
    .slice(0, Math.max(0, cap))
}

/** Public-search queries for discovery: Myanmar terms plus distinctive
    words from joined channel titles/usernames, deduped, capped so one
    refresh cannot fan out into dozens of searches. */
export function discoveryQueries(
  joined: { name?: string | null; username?: string | null }[],
  cap = 5,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (q: string) => {
    const t = q.trim()
    const key = t.toLowerCase()
    if (t.length < 3 || seen.has(key) || out.length >= cap) return
    seen.add(key)
    out.push(t)
  }
  push('Myanmar')
  push('မြန်မာ')
  for (const c of joined) {
    const words = (c.name ?? '')
      .split(/[^A-Za-z0-9\u1000-\u109F]+/)
      .filter((w) => w.length >= 4)
    for (const w of words.slice(0, 2)) push(w)
    if (c.username) push(c.username)
    if (out.length >= cap) break
  }
  return out
}

export interface NewsRankablePost extends NewsPostLike {
  views?: number | null
}

/** For-you ordering: newest first, but popular posts (views) float up
    by up to ~12h of recency so a much-viewed post from a discovered
    channel is not buried under fresher low-view posts. Added tab
    keeps strict chronology (sortNewsPosts). */
export function rankForYouPosts<T extends NewsRankablePost>(posts: T[]): T[] {
  const score = (p: T) => p.date.getTime()
    + Math.min(12, Math.log10(Math.max(0, p.views ?? 0) + 1) * 2.4) * 3600_000
  return [...posts].sort((a, b) =>
    score(b) - score(a)
    || b.date.getTime() - a.date.getTime()
    || b.chat.id - a.chat.id
    || b.id - a.id)
}

/* News must NEVER show gambling or sexual content (user order).
   Applied to every tab (For you, Added, subscribed) at post level,
   and to discovery channels by name/username before fetching.
   English terms match on word boundaries; Burmese/slang terms match
   as substrings. Deliberately aggressive: a false hide beats a
   gambling/sexual post reaching the feed. */
const BLOCKED_EN = [
  'casino', 'gambling', 'gamble', 'betting', 'bet365', 'slot', 'slots',
  'poker', 'roulette', 'blackjack', 'baccarat', 'jackpot', 'wager',
  'sportsbook', 'bookmaker', 'lottery', 'porn', 'porno', 'xxx', 'sex',
  'nude', 'nudes', 'erotic', 'adult', 'onlyfans', 'hentai', 'jav',
  'nsfw', '18+', 'escort', 'hooker', 'sexy', 'boobs', 'pussy',
]
const BLOCKED_MM = [
  'လောင်းကစား', 'အလောင်းအစား', 'ကာစီနို', 'စလော့', 'ဘောလုံးလောင်း',
  'ဖဲလောင်း', 'ထီလောင်း', 'ဂျပန်ကား', 'ဂျပန်ဇာတ်', 'အပြာကား',
  'အပြာဇာတ်', 'လိင်ကား', 'လိင်ဇာတ်', 'ညစ်ညမ်း', 'ကာမဂုဏ်',
  'မိန်းမပျက်', 'ပြည့်တန်ဆာ', 'အဝတ်မပါ', 'ကိုယ်လုံးတီး',
]
const BLOCKED_EN_RE = new RegExp(
  `(?:^|[^a-z0-9])(${BLOCKED_EN.map((w) => w.replace(/[+]/g, '\\+')).join('|')})(?:$|[^a-z0-9])`,
  'i',
)

export function isBlockedNewsText(
  ...texts: (string | null | undefined)[]
): boolean {
  const joined = texts.filter(Boolean).join(' \n ')
  if (!joined) return false
  if (BLOCKED_EN_RE.test(joined)) return true
  return BLOCKED_MM.some((w) => joined.includes(w))
}

/** Channel-level block: name/username/description, plus Myanmar
 *  2D/3D gambling shorthand in the channel name itself. */
export function isBlockedNewsChannel(
  name: string | null | undefined,
  username?: string | null,
  description?: string | null,
): boolean {
  if (isBlockedNewsText(name, username, description)) return true
  return /(?:^|[^a-z0-9])(2d|3d)(?:$|[^a-z0-9])/i.test(name ?? '')
}
