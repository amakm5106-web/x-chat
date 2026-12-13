/* Mute state has three layers in Telegram: a per-chat setting, and —
   when the chat has none (mtcute Dialog.isMuted === null) — the
   account-level default for that chat kind (users / groups /
   channels). Treating null as "unmuted" made default-muted groups
   and channels look unmuted everywhere: wrong menu label, accent
   badge, counted in the nav total, and alerts fired. These helpers
   keep one resolved `muted` per dialog row. */

export type DialogKind = 'personal' | 'group' | 'channel'

export interface DefaultMute {
  personal: boolean
  group: boolean
  channel: boolean
}

export const NO_DEFAULT_MUTE: DefaultMute = { personal: false, group: false, channel: false }

export interface NotifySettingsLike {
  muteUntil?: number
  silent?: boolean
}

/** Explicit mute from raw peerNotifySettings; null = use the default.
    Mirrors mtcute Dialog.isMuted semantics. */
export function settingsMuted(s: NotifySettingsLike, nowSec: number): boolean | null {
  if (s.muteUntil !== undefined) return s.muteUntil > nowSec
  return s.silent ?? null
}

export function resolveMuted(
  explicit: boolean | null,
  kind: DialogKind,
  defaults: DefaultMute,
): boolean {
  return explicit ?? defaults[kind]
}

export interface MuteRow {
  peerId: number
  kind: DialogKind
  muted: boolean
  muteExplicit: boolean | null
  unread: number
  manuallyUnread: boolean
  archived: boolean
}

/** Apply a per-chat mute setting (explicit null = back to default). */
export function applyMuteSetting<T extends MuteRow>(
  list: T[],
  peerId: number,
  explicit: boolean | null,
  defaults: DefaultMute,
): T[] {
  return list.map((d) => (d.peerId === peerId
    ? { ...d, muteExplicit: explicit, muted: resolveMuted(explicit, d.kind, defaults) }
    : d))
}

/** Re-resolve rows that follow the account default after it changes. */
export function reresolveMute<T extends MuteRow>(list: T[], defaults: DefaultMute): T[] {
  return list.map((d) => {
    const muted = resolveMuted(d.muteExplicit, d.kind, defaults)
    return muted === d.muted ? d : { ...d, muted }
  })
}

export function isUnreadRow(d: Pick<MuteRow, 'unread' | 'manuallyUnread'>): boolean {
  return d.unread > 0 || d.manuallyUnread
}

/** Nav / app badge total: unmuted, non-archived chats only; a
    manually-unread mark counts as one. */
export function badgeTotal(list: MuteRow[]): number {
  return list.reduce((sum, d) => (d.muted || d.archived
    ? sum
    : sum + Math.max(d.unread, d.manuallyUnread ? 1 : 0)), 0)
}

interface RawPeerLike {
  _: string
  userId?: number
  chatId?: number
  channelId?: number
}

/** mtcute marked peer id from a raw TL peer (user +, chat -, channel
    -1e12 - id), without importing mtcute values (vendor chunk). */
export function markedPeerId(peer: RawPeerLike): number | null {
  if (peer._ === 'peerUser' && peer.userId !== undefined) return peer.userId
  if (peer._ === 'peerChat' && peer.chatId !== undefined) return -peer.chatId
  if (peer._ === 'peerChannel' && peer.channelId !== undefined) return -1e12 - peer.channelId
  return null
}

export type NotifyTarget =
  | { type: 'peer'; peerId: number }
  | { type: 'default'; kind: DialogKind }
  | null

/** Who an updateNotifySettings applies to. */
export function notifyTarget(peer: { _: string; peer?: RawPeerLike }): NotifyTarget {
  switch (peer._) {
    case 'notifyPeer':
    case 'notifyForumTopic':
      return peer.peer ? (() => {
        const peerId = markedPeerId(peer.peer)
        return peerId === null ? null : { type: 'peer' as const, peerId }
      })() : null
    case 'notifyUsers': return { type: 'default', kind: 'personal' }
    case 'notifyChats': return { type: 'default', kind: 'group' }
    case 'notifyBroadcasts': return { type: 'default', kind: 'channel' }
    default: return null
  }
}

/** Peer id from a raw dialogPeer (updateDialogUnreadMark etc.). */
export function dialogPeerId(peer: { _: string; peer?: RawPeerLike }): number | null {
  return peer._ === 'dialogPeer' && peer.peer ? markedPeerId(peer.peer) : null
}
