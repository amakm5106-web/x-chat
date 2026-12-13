/* Pure ဖူးစာ helpers (logic-tested in test/phoosarcore.test.ts). */

/* Deleted-profile flag (per account): after DELETE /me the tab must stay
   on the deleted screen across unmount/tab-reopen — auto /start auth must
   NOT silently re-enter until the user taps Profile အသစ် ပြန်စမယ်. */
export function deletedFlagKey(meId: number): string {
  return `xchat-phoosar-deleted-${meId}`
}
export function shouldAutoAuth(token: string | null, deletedFlag: boolean): boolean {
  return !token && !deletedFlag
}

/* Discover photo readiness (user 2026-12-13): never show a placeholder
   card — preload ahead, auto-skip (no swipe recorded) cards whose photo
   is absent/failed, next card appears instantly with photo+text. */
export type PhotoState = 'loading' | 'ready' | 'failed'

export function isPhotoUrlExpired(url: string | null, nowSec: number): boolean {
  if (!url) return true
  const m = /[?&]exp=(\d+)/.exec(url)
  if (!m) return false
  return Number(m[1]) <= nowSec + 60
}

/* Ids to preload: current + next (window-1), skipping settled ones. */
export function preloadWindow<T extends { id: number }>(
  cards: T[], fromIdx: number, states: ReadonlyMap<number, PhotoState>, window = 5,
): T[] {
  const out: T[] = []
  for (let i = Math.max(0, fromIdx); i < cards.length && out.length < window; i++) {
    if (!states.has(cards[i].id)) out.push(cards[i])
  }
  return out
}

/* First index >= fromIdx whose photo is not failed (loading counts —
   caller shows skeleton, never the placeholder initial). */
export function nextShowableIndex<T extends { id: number }>(
  cards: T[], fromIdx: number, states: ReadonlyMap<number, PhotoState>,
): number {
  let i = Math.max(0, fromIdx)
  while (i < cards.length && states.get(cards[i].id) === 'failed') i++
  return i
}

/* Location (user 2026-12-13): permission first, then nearest of the 15
   regions from offline region centres. Only coarse coords (~1km grid)
   leave the device; cards show region + approx distance, never a spot. */
export const REGION_CENTERS: [string, number, number][] = [
  ['ရန်ကုန်', 16.84, 96.17], ['မန္တလေး', 21.98, 96.08], ['နေပြည်တော်', 19.76, 96.07],
  ['စစ်ကိုင်း', 22.88, 95.98], ['မကွေး', 20.15, 94.92], ['ပဲခူး', 17.34, 96.48],
  ['ဧရာဝတီ', 16.78, 95.22], ['တနင်္သာရီ', 12.08, 98.55], ['ကချင်', 25.38, 97.39],
  ['ကယား', 19.29, 97.36], ['ကရင်', 17.12, 97.63], ['ချင်း', 22.64, 93.61],
  ['မွန်', 16.49, 97.63], ['ရခိုင်', 20.14, 92.90], ['ရှမ်း', 21.90, 97.60],
]
export function coarseCoord(v: number): number {
  return Math.round(v * 100) / 100
}
export function nearestRegion(lat: number, lon: number): string {
  let best = REGION_CENTERS[0][0]
  let bestD = Infinity
  for (const [name, clat, clon] of REGION_CENTERS) {
    const d = (lat - clat) ** 2 + (lon - clon) ** 2
    if (d < bestD) { bestD = d; best = name }
  }
  return best
}
export function distanceLabel(km: number | null | undefined): string {
  if (!km || !Number.isFinite(km)) return ''
  return `~${km} km ခန့်`
}

/* Validated coarse coords, or null. NaN must never reach the API:
   JSON.stringify(NaN) is null, which the server reads as "clear
   location", and nearestRegion(NaN) silently picks the first region. */
export function coarseCoords(lat: number, lon: number): { lat: number; lon: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat: coarseCoord(lat), lon: coarseCoord(lon) }
}

/* Approx km to the nearest region centre. Far outside Myanmar the
   "nearest" region is meaningless, so the caller must not auto-apply
   it (or store the coords) — manual region choice instead. */
export function nearestRegionDistanceKm(lat: number, lon: number): number {
  let best = Infinity
  for (const [, clat, clon] of REGION_CENTERS) {
    const dLat = (lat - clat) * 111
    const dLon = (lon - clon) * 111 * Math.cos((lat * Math.PI) / 180)
    best = Math.min(best, Math.hypot(dLat, dLon))
  }
  return best
}

/* Profile-photo file gate, before decode (a huge file can OOM the tab
   in createImageBitmap). Some Android pickers report an empty or
   octet-stream type for a real photo, so fall back to the extension;
   SVG is rejected (no intrinsic size / script-bearing). HEIC passes
   here — browsers that can decode it succeed, the rest get a Burmese
   decode error from the caller. */
export const PHOTO_FILE_MAX_BYTES = 25 * 1024 * 1024
export type PhotoFileError = 'empty' | 'too_large' | 'type'
export function validatePhotoFile(f: { type: string; size: number; name: string }): PhotoFileError | null {
  if (!f.size) return 'empty'
  if (f.size > PHOTO_FILE_MAX_BYTES) return 'too_large'
  const type = f.type.toLowerCase()
  if (type === 'image/svg+xml') return 'type'
  if (type.startsWith('image/')) return null
  if (type === '' || type === 'application/octet-stream') {
    return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name) ? null : 'type'
  }
  return 'type'
}

/* Cache-busting retry URL: signed URLs already carry ?exp=&sig=, but
   never assume a query string exists. */
export function photoRetryUrl(url: string, retry: number): string {
  if (!retry) return url
  return `${url}${url.includes('?') ? '&' : '?'}r=${retry}`
}
