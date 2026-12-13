/* Pure helpers for the download manager (Settings → ဒေါင်းလုဒ်များ):
   byte/percent/elapsed formatting and list trimming. */

export type DownloadStatus = 'downloading' | 'done' | 'failed' | 'cancelled'

/** Cap the session list without ever evicting a live download: the old
    slice(0, 50) dropped the oldest row even mid-download, so its cancel
    button vanished while the task kept running (and its task/controller
    entries leaked). Finished rows beyond the cap drop oldest-first;
    if more than `max` downloads are live at once they all stay. */
export function trimDownloads<T extends { status: DownloadStatus }>(
  list: T[], max: number,
): { kept: T[]; dropped: T[] } {
  if (list.length <= max) return { kept: list, dropped: [] }
  const live = list.filter((it) => it.status === 'downloading').length
  let finishedBudget = Math.max(0, max - live)
  const kept: T[] = []
  const dropped: T[] = []
  for (const it of list) {
    if (it.status === 'downloading') { kept.push(it); continue }
    if (finishedBudget > 0) { finishedBudget -= 1; kept.push(it) } else dropped.push(it)
  }
  return { kept, dropped }
}

export function formatBytes(n?: number): string {
  if (n === undefined || !Number.isFinite(n) || n < 0) return 'အရွယ်အစား မသိဘူး'
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB']
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u += 1 }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`
}

export function progressPercent(downloaded: number, size?: number): number | null {
  if (!size || size <= 0 || !Number.isFinite(size)) return null
  // A junk progress value (NaN/Infinity from a broken stream) used to
  // render "NaN%" and a NaN-width bar; treat it as unknown instead.
  if (!Number.isFinite(downloaded) || downloaded < 0) return null
  return Math.min(100, Math.max(0, Math.floor((downloaded / size) * 100)))
}

export function formatElapsed(ms: number): string {
  const s = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0
  if (s < 60) return `${s} စက္ကန့်`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} မိနစ် ${s % 60} စက္ကန့်`
  return `${Math.floor(m / 60)} နာရီ ${m % 60} မိနစ်`
}
