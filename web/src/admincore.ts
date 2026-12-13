/* Pure helpers for the peer-info member list (AdminSection). */

export const MEMBER_PAGE = 50
/** Telegram never returns members past the first 200, whatever the offset. */
export const MEMBER_MAX = 200

/** Append a fetched page, dropping members already shown (pages can
 * overlap when someone joins/leaves between fetches). */
export function mergeMemberPage<T extends { user: { id: number } }>(
  existing: T[], page: T[],
): T[] {
  const seen = new Set(existing.map((m) => m.user.id))
  const out = [...existing]
  for (const m of page) {
    if (seen.has(m.user.id)) continue
    seen.add(m.user.id)
    out.push(m)
  }
  return out
}

/** Whether another page is worth fetching. `fetched` is the raw count
 * requested so far (the next server offset), `pageLen` the raw size of
 * the last page, `total` the server-reported total when known. */
export function memberHasMore(fetched: number, pageLen: number, total: number | null): boolean {
  if (pageLen < MEMBER_PAGE) return false
  if (fetched >= MEMBER_MAX) return false
  if (total !== null && fetched >= total) return false
  return true
}

/** Identity of the member search currently on screen (tab + trimmed
 * query). The displayed rows, the load-more offset and a failed-append
 * retry all belong to one key; once the tab/query changes they must
 * not be reused for the new search. */
export function memberListKey(tab: string, query: string): string {
  return `${tab}\n${query.trim()}`
}

/** Load-more may append only when the rows on screen are the current
 * search's rows — during the search debounce they still belong to the
 * previous tab/query, and appending would fetch the new search from
 * the old offset (first page skipped, two lists merged). */
export function memberAppendAllowed(
  loadedKey: string | null, currentKey: string,
): boolean {
  return loadedKey !== null && loadedKey === currentKey
}

/** A failed page load retries as an append only for the same search;
 * after a tab/query change the retry is a fresh first page. */
export function memberRetryAppend(
  failedAppend: boolean, failedKey: string | null, currentKey: string,
): boolean {
  return failedAppend && failedKey !== null && failedKey === currentKey
}
