/* Pure search helpers (no mtcute imports — keeps the vendor chunk stable). */

export interface HighlightSegment { text: string; mark: boolean }

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Split text into plain/marked segments for every query term.
 * Matches run on the original text (regex, case-insensitive) so indexes
 * never drift from a lowercased copy, and multi-word queries highlight
 * each word the way Telegram's search does.
 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const raw = query.trim().replace(/^[@#]/, '')
  if (!raw || !text) return [{ text, mark: false }]
  let terms = [...new Set(raw.split(/\s+/).map((t) => t.replace(/^[@#]/, '')).filter(Boolean))]
  if (terms.length > 1) terms = terms.filter((t) => t.length >= 2)
  if (!terms.length) return [{ text, mark: false }]
  terms.sort((a, b) => b.length - a.length)
  const re = new RegExp(terms.map(escapeRegExp).join('|'), 'gi')
  const out: HighlightSegment[] = []
  let pos = 0
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0
    if (idx > pos) out.push({ text: text.slice(pos, idx), mark: false })
    out.push({ text: m[0], mark: true })
    pos = idx + m[0].length
  }
  if (pos < text.length) out.push({ text: text.slice(pos), mark: false })
  return out.length ? out : [{ text, mark: false }]
}

/** First occurrence wins; stable order. */
export function dedupeBy<T>(list: readonly T[], key: (item: T) => string | number): T[] {
  const seen = new Set<string | number>()
  const out: T[] = []
  for (const item of list) {
    const k = key(item)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(item)
  }
  return out
}

/**
 * Append a load-more page to the results already on screen.
 * The base must be the CURRENT list (read from a ref at click time):
 * merging onto the list captured when the search callback was created
 * dropped every earlier page, leaving only the newest one.
 */
export function mergeSearchPage<T extends { chat: { id: number }; id: number }>(
  prev: readonly T[], page: readonly T[],
): T[] {
  return dedupeBy([...prev, ...page], (m) => `${m.chat.id}:${m.id}`)
}

/** Recent searches: strings only, trimmed, case-insensitive dedupe, capped. */
export function cleanRecentSearches(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of value) {
    if (typeof v !== 'string') continue
    const t = v.trim()
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
    if (out.length >= 12) break
  }
  return out
}

const MONTHS_MM = [
  'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
  'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
]

/**
 * Real calendar date check for 'YYYY-MM-DD'. A typed 2026-02-31 used to
 * pass the 1-31 day check, display as a real date, and `new Date(...)`
 * silently rolled it over to 3 March — searching a different day than
 * the chip showed.
 */
export function isValidIsoDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return false
  const year = Number(m[1]); const month = Number(m[2]); const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return day <= days
}

/** '2026-12-12' -> '12 ဒီဇင်ဘာ 2026'; '' when unparsable/not a real date. */
export function formatPickedDate(iso: string): string {
  if (!isValidIsoDate(iso)) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)!
  return `${Number(m[3])} ${MONTHS_MM[Number(m[2]) - 1]} ${m[1]}`
}

/**
 * Local-chat match rank: exact username/name first, then prefix matches,
 * then substring matches. Lower is better; dialog order breaks ties.
 */
export function chatSearchRank(name: string, username: string | null, query: string): number {
  const q = query.trim().replace(/^@/, '').toLowerCase()
  if (!q) return 3
  const n = name.toLowerCase()
  const u = (username ?? '').toLowerCase()
  if (u === q || n === q) return 0
  if (u.startsWith(q) || n.startsWith(q)) return 1
  if (u.includes(q) || n.includes(q)) return 2
  return 3
}

/**
 * Mentions tab query: Telegram's MyMention filter needs an @-query.
 * Typing plain text must search '@text' — previously anything not
 * starting with @ was discarded and bare '@' was searched instead.
 */
export function mentionSearchQuery(query: string): string {
  const rest = query.trim().replace(/^@+/, '').trim()
  return rest ? `@${rest}` : '@'
}

/**
 * Recent searches are per-account: the old shared key showed the
 * previous account's searches (incl. phone numbers) after a switch.
 * No migration of the legacy shared list — claiming it for whichever
 * account opens search first would leak it across accounts.
 */
export function recentSearchKey(accountId: number | null): string {
  return accountId != null ? `xchat-recent-searches:${accountId}` : 'xchat-recent-searches'
}

export type SearchScope = 'all' | 'mine' | 'public'

/**
 * Which result sections a scope may show. The scope chips used to lie:
 * 'public' still listed the user's own chats, and the phone-number hit
 * (a person, not a public channel) showed under both narrowed scopes.
 */
export function searchScopeSections(scope: SearchScope): {
  local: boolean; publicPeers: boolean; phone: boolean
} {
  return {
    local: scope !== 'public',
    publicPeers: scope !== 'mine',
    phone: scope === 'all',
  }
}

/**
 * 'mine' scope message filter: searchGlobal has no own-dialogs option
 * (only onlyChannels), so global hits from public channels the user
 * never joined must be dropped client-side against the dialog list.
 */
export function filterToDialogs<T extends { chat: { id: number } }>(
  messages: readonly T[], dialogIds: ReadonlySet<number>,
): T[] {
  return messages.filter((m) => dialogIds.has(m.chat.id))
}

/** Global-search result cache key, scoped to the account. */
export function searchCacheKey(
  accountId: number | null, query: string, tab: string,
  dateFilter: string, customDate: string, scope: string,
): string {
  return `${accountId ?? 'none'}|${query}|${tab}|${dateFilter}|${customDate}|${scope}`
}

/**
 * True while the on-screen results (or lack of them) still belong to a
 * previous query/tab/sender. The empty state used to paint during the
 * 300ms debounce: typing a new query after a no-hit search instantly
 * claimed the new query had no hits, before it was even sent.
 */
export function isSearchPending(loadedKey: string | null, currentKey: string): boolean {
  return loadedKey !== currentKey
}

/**
 * Date chip highlight: when the caller tracks an explicit active flag
 * (global search's date filter), a previously picked date must not keep
 * the chip lit after switching back to "any time" — it claimed a date
 * filter the search was no longer applying. Without a flag (in-chat
 * jump-to-date), a picked date is the active state.
 */
export function dateChipIsActive(active: boolean | undefined, picked: string): boolean {
  return active ?? picked.length > 0
}
