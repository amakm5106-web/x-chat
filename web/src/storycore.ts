/* Pure helpers for the stories viewer (kept mtcute-free so they can be
   unit-tested without the client). */

export interface ThumbCandidate {
  width: number
  height: number
  type: string
  isVideo: boolean
}

/* Thumbnail types that are not usable as a still preview:
   i = strip, j = outline, u/v/f = video previews, *_em/*_st = markup. */
const NON_STILL = new Set(['i', 'j', 'u', 'v', 'f'])

/**
 * Pick the thumbnail closest to (but not below) the target width so a
 * placeholder/archive cell is sharp without downloading the full media.
 * Falls back to the largest still thumbnail; -1 when there is none.
 * (Previously thumbs[1] was used blindly — often the 100px 's' size,
 * which is why previews looked pixelated.)
 */
export function pickThumbIndex(candidates: ThumbCandidate[], targetWidth: number): number {
  let bestFit = -1
  let largest = -1
  candidates.forEach((c, i) => {
    if (c.isVideo || NON_STILL.has(c.type) || c.type.includes('_')) return
    if (!Number.isFinite(c.width) || c.width <= 0) return
    if (largest === -1 || c.width > candidates[largest].width) largest = i
    if (c.width >= targetWidth
      && (bestFit === -1 || c.width < candidates[bestFit].width)) bestFit = i
  })
  return bestFit !== -1 ? bestFit : largest
}

/**
 * Active stories only, per peer. getAllStories can include expired
 * stories alongside active ones; the row filtered peers by "some
 * active" but kept the expired entries, so the ring showed unread
 * for an expired story, the viewer bars counted it, and opening at
 * the first unread could land on an expired story that only shows
 * load-failed. Peers left with no active story drop out entirely.
 * (The archive sheet must NOT use this — archived stories are
 * inactive by definition.)
 */
export function activeStoriesOnly<P, S extends { isActive: boolean }>(
  peers: ReadonlyArray<{ peer: P; maxReadId: number; stories: ReadonlyArray<S> }>,
): Array<{ peer: P; maxReadId: number; stories: S[] }> {
  const out: Array<{ peer: P; maxReadId: number; stories: S[] }> = []
  for (const ps of peers) {
    const stories = ps.stories.filter((s) => s.isActive)
    if (stories.length) out.push({ peer: ps.peer, maxReadId: ps.maxReadId, stories })
  }
  return out
}

/**
 * Reaction to highlight for a story: one sent this viewer session
 * wins over the server snapshot (the Story object is stale after
 * sending, so navigating away and back lost the highlight), else
 * the server's sentReactionEmoji when it is a plain emoji string
 * (a custom-emoji Long cannot match a reaction button).
 */
export function resolveSentReaction(
  sessionSent: string | undefined, serverSent: unknown,
): string | null {
  if (sessionSent) return sessionSent
  return typeof serverSent === 'string' && serverSent ? serverSent : null
}

export interface StoryRef { peerIndex: number; storyIndex: number }

/** Next story across peers, or null at the very end (for prefetching). */
export function nextStoryRef(lengths: number[], peerIndex: number, storyIndex: number): StoryRef | null {
  if (storyIndex + 1 < (lengths[peerIndex] ?? 0)) return { peerIndex, storyIndex: storyIndex + 1 }
  for (let p = peerIndex + 1; p < lengths.length; p++) {
    if (lengths[p] > 0) return { peerIndex: p, storyIndex: 0 }
  }
  return null
}

export function clampProgress(p: number): number {
  if (!Number.isFinite(p)) return 0
  return Math.min(1, Math.max(0, p))
}

/** Read an LRU entry, marking it most-recently-used. */
export function lruGet<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key)
  if (value === undefined) return undefined
  map.delete(key)
  map.set(key, value)
  return value
}

/**
 * Insert into an LRU map capped at `cap` entries; returns the evicted
 * values (oldest first) so the caller can release them (e.g. revoke
 * blob URLs — the story caches previously grew unbounded all session
 * and were never revoked).
 */
export function lruSet<K, V>(map: Map<K, V>, key: K, value: V, cap: number): V[] {
  map.delete(key)
  map.set(key, value)
  const evicted: V[] = []
  while (map.size > cap) {
    const oldest = map.keys().next().value as K
    evicted.push(map.get(oldest) as V)
    map.delete(oldest)
  }
  return evicted
}

/** Append a page, dropping ids already present (load-more overlap). */
export function appendUniqueById<T extends { id: number }>(prev: T[], page: T[]): T[] {
  const seen = new Set(prev.map((x) => x.id))
  return [...prev, ...page.filter((x) => !seen.has(x.id))]
}

/**
 * Video metadata for posting a story: some codecs report duration
 * Infinity (or NaN dimensions) from a blob URL. Passing Infinity
 * through (`dims.d || undefined` keeps it, it is truthy) made the
 * upload carry a bogus duration. Non-finite/non-positive -> undefined.
 */
export function sanitizeVideoDims(w: number, h: number, d: number): {
  width?: number; height?: number; duration?: number
} {
  const pos = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : undefined)
  return { width: pos(w), height: pos(h), duration: pos(d) }
}

/**
 * Archive list after the viewer closes: pin/unpin toggles made inside
 * the viewer (final state per story id) must be reflected in the grid
 * behind it — a story pinned from the archived tab leaves that list,
 * one unpinned from the pinned tab leaves that list. Applied on
 * close, not live, so the viewer's own story list never shifts
 * mid-watch. Toggling back to the tab's own state keeps the row.
 */
export function filterArchiveAfterViewer<T extends { id: number }>(
  list: T[], tab: 'pinned' | 'archived', pinChanges: ReadonlyMap<number, boolean>,
): T[] {
  if (pinChanges.size === 0) return list
  return list.filter((s) => {
    const pinned = pinChanges.get(s.id)
    if (pinned === undefined) return true
    return tab === 'archived' ? !pinned : pinned
  })
}
