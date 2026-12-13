import { useEffect, useSyncExternalStore } from 'react'
import { avatarColor, type Peer, type TgClient } from './telegram'
import { avatarCacheKey, avatarRetryDue, initials, initialsScale } from './avatarcore'

/* ---------------- avatar (lazy, cached, never blocks paint) ----------------
   Keyed by peer + photo file identity: keying by peer id alone served
   the old photo for the whole session after a peer changed/removed
   theirs, and a failed download cached null forever (one offline
   moment = initials until reload). All mounted avatars subscribe, so
   the copy in a sheet/header updates when the list copy's download
   lands instead of staying initials until its parent re-rendered. */
interface AvatarEntry { url: string | null; failedAt: number | null }
const avatarCache = new Map<string, AvatarEntry>()
const avatarPending = new Set<string>()
const avatarListeners = new Set<() => void>()
const AVATAR_CACHE_CAP = 300

function notifyAvatar(): void {
  avatarListeners.forEach((fn) => fn())
}
function subscribeAvatar(fn: () => void): () => void {
  avatarListeners.add(fn)
  return () => { avatarListeners.delete(fn) }
}
function setAvatarEntry(key: string, entry: AvatarEntry): void {
  const replaced = avatarCache.get(key)
  avatarCache.delete(key)
  avatarCache.set(key, entry)
  if (replaced?.url && replaced.url !== entry.url) URL.revokeObjectURL(replaced.url)
  /* Bound the cache: every peer ever scrolled past kept its blob URL
     alive for the session. Oldest entries go first; a still-mounted
     img keeps its decoded bitmap, a remount simply re-downloads. */
  for (const [k, v] of avatarCache) {
    if (avatarCache.size <= AVATAR_CACHE_CAP) break
    if (k === key) continue
    avatarCache.delete(k)
    if (v.url) URL.revokeObjectURL(v.url)
  }
  notifyAvatar()
}
function photoIdentity(peer: Peer): string {
  try {
    return peer.photo?.small.uniqueFileId || peer.photo?.small.fileId || ''
  } catch {
    return ''
  }
}

export function Avatar({ client, peer, size = 48 }: { client: TgClient | null; peer: Peer; size?: number }) {
  const key = avatarCacheKey(peer.id, peer.photo ? photoIdentity(peer) : '')
  const url = useSyncExternalStore(
    subscribeAvatar,
    () => (peer.photo ? avatarCache.get(key)?.url ?? null : null),
  )
  useEffect(() => {
    if (!client || !peer.photo) return
    const entry = avatarCache.get(key)
    if (entry?.url || avatarPending.has(key)) return
    if (entry && !avatarRetryDue(entry.failedAt, Date.now())) return
    const small = peer.photo.small
    const t = setTimeout(() => {
      const cur = avatarCache.get(key)
      if (cur?.url || avatarPending.has(key)) return
      if (cur && !avatarRetryDue(cur.failedAt, Date.now())) return
      avatarPending.add(key)
      client.downloadAsBuffer(small)
        .then((buf) => { if (!buf?.length) throw new Error('empty avatar'); setAvatarEntry(key, {
          url: URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' })),
          failedAt: null,
        }) })
        .catch(() => setAvatarEntry(key, { url: null, failedAt: Date.now() }))
        .finally(() => { avatarPending.delete(key) })
    }, 60)
    return () => clearTimeout(t)
  }, [client, key]) // peer identity churn must not reset the timer
  if (url) {
    return (
      <img className="avatar" style={{ width: size, height: size }} src={url} alt="" loading="lazy"
        onError={() => setAvatarEntry(key, { url: null, failedAt: Date.now() })} />
    )
  }
  const text = initials(peer.displayName)
  return (
    <div className="avatar avatar-initials" style={{ width: size, height: size, background: avatarColor(peer.id), fontSize: Math.round(size * initialsScale(text)) }} aria-hidden="true">
      {text}
    </div>
  )
}
