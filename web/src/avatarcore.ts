/* Avatar initials: grapheme-safe, sized to fit the circle.
   Pure helpers (no mtcute import) so account rows can use them too. */

export function graphemes(text: string): string[] {
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return [...seg.segment(text)].map((s) => s.segment)
  } catch {
    return [...text]
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  // First grapheme cluster per word: slicing by code unit cut Burmese
  // combining marks in half (boxed/clipped avatar glyphs, overflow).
  const first = (word: string): string => graphemes(word)[0] ?? '?'
  if (parts.length === 1) return first(parts[0]).toUpperCase()
  return (first(parts[0]) + first(parts[parts.length - 1])).toUpperCase()
}

/**
 * Font-size factor (× avatar diameter) that keeps initials inside the
 * circle. Two plain Latin letters fit at 0.36; a Burmese cluster with
 * stacked combining marks is much wider/taller, so shrink by cluster
 * count and by the widest cluster's code-point length instead of
 * letting overflow:hidden clip the glyphs at the circle edge.
 */
export function initialsScale(text: string): number {
  const clusters = graphemes(text)
  if (clusters.length === 0) return 0.36
  const widest = Math.max(...clusters.map((c) => [...c].length))
  if (clusters.length === 1) return widest >= 3 ? 0.34 : 0.42
  if (widest >= 4) return 0.26
  if (widest === 3) return 0.3
  if (widest === 2) return 0.33
  return 0.36
}

/** Avatar cache key: peer id alone served the old photo forever after
    the peer changed (or removed) their profile photo, and a personal
    photo set by one account could show under another. The photo's own
    file identity separates those cases. */
export function avatarCacheKey(peerId: number, photoId: string): string {
  return photoId ? `${peerId}:${photoId}` : `${peerId}:`
}

/** A failed avatar download used to cache null for the whole session:
    one offline moment meant initials until reload. Failures retry
    after a minute (remount/focus re-runs the effect), not in a loop. */
export const AVATAR_RETRY_MS = 60_000
export function avatarRetryDue(failedAt: number | null | undefined, now: number): boolean {
  if (!failedAt || !Number.isFinite(failedAt)) return true
  return now - failedAt >= AVATAR_RETRY_MS
}
