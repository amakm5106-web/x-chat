/* Cache-first chat list: last seen rows per account, shown instantly on
   entry while the real list loads in the background. Preview text only;
   service-chat (login codes) preview is never stored. Cleared on logout. */
export interface CachedRow {
  peerId: number; name: string; unread: number; pinned: boolean
  muted: boolean; mentions: number; preview: string; date: number
}
const key = (accountId: number) => `xchat-dialog-cache-v1:${accountId}`
import { SERVICE_PEER_ID } from './previewcore'
export { SERVICE_PEER_ID }

export function loadDialogCache(accountId: number): CachedRow[] {
  try {
    const raw = localStorage.getItem(key(accountId))
    if (!raw) return []
    const rows = JSON.parse(raw) as CachedRow[]
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.peerId === 'number' && typeof r.name === 'string').slice(0, 60) : []
  } catch { return [] }
}
export function saveDialogCache(accountId: number, rows: CachedRow[]): void {
  try {
    localStorage.setItem(key(accountId), JSON.stringify(rows.slice(0, 60).map((r) => ({
      ...r, preview: r.peerId === SERVICE_PEER_ID ? '' : String(r.preview ?? '').slice(0, 120),
    }))))
  } catch { /* storage full/blocked: cache is best-effort */ }
}
export function clearDialogCache(accountId: number | null): void {
  try {
    if (accountId) localStorage.removeItem(key(accountId))
    else Object.keys(localStorage).filter((k) => k.startsWith('xchat-dialog-cache-v1:')).forEach((k) => localStorage.removeItem(k))
  } catch { /* ignore */ }
}
