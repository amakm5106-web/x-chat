/* Pure helpers for message-bubble attribution + link previews.
   Kept dependency-free so they can be unit-tested under node. */

export interface LinkPreviewInput {
  url: string
  displayUrl?: string | null
  siteName?: string | null
  title?: string | null
  description?: string | null
  author?: string | null
}

export interface LinkPreviewModel {
  url: string
  site: string
  title: string | null
  description: string | null
}

/* Only http(s) previews become tappable cards. A preview URL comes
   from the server, but a javascript:/data: href in a bubble would
   still be a stored-XSS footgun if it ever slipped through. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

const clean = (v: string | null | undefined): string | null => {
  const t = v?.replace(/\s+/g, ' ').trim()
  return t ? t : null
}

/* Normalise a WebPage preview for the card: site falls back to the
   display URL / host, empty title/description drop out, and a card
   with nothing but a bare URL is not worth rendering (the link in
   the message text already says it). */
export function linkPreviewModel(input: LinkPreviewInput): LinkPreviewModel | null {
  const url = safeHttpUrl(input.url)
  if (!url) return null
  const title = clean(input.title)
  const description = clean(input.description)
  const author = clean(input.author)
  if (!title && !description && !author) return null
  let host = ''
  try { host = new URL(url).hostname.replace(/^www\./, '') } catch { /* url already validated */ }
  const site = clean(input.siteName) ?? clean(input.displayUrl) ?? host
  return {
    url,
    site,
    title,
    description: description ?? author,
  }
}

/* Compact counts for bubble meta (views/forwards): 999, 1.2K, 3.4M.
   Negative/NaN server values render as nothing rather than "-5". */
export function compactCount(n: number | null | undefined): string | null {
  if (n == null || !Number.isFinite(n) || n < 0) return null
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

/* "via @bot" label for inline-bot messages; falls back to the bot's
   display name when it has no public username. */
export function viaBotLabel(username: string | null | undefined, displayName: string | null | undefined): string | null {
  const u = clean(username)
  if (u) return `@${u.replace(/^@/, '')}`
  return clean(displayName)
}

/* Message ids repeat across chats (each chat numbers its own), so an
   async result (reaction, poll vote, delete) must match chat + id
   before touching the open chat's bubbles — id alone replaced an
   unrelated same-id bubble after a chat switch. */
export interface MessageRef { id: number; chatId: number }
export function sameMessage(a: MessageRef | null | undefined, b: MessageRef | null | undefined): boolean {
  return !!a && !!b && a.id === b.id && a.chatId === b.chatId
}

/* Put an optimistically removed bubble back where it was when the
   server call fails; index clamps if the list shrank meanwhile. */
export function reinsertAt<T>(list: T[], item: T, index: number): T[] {
  const at = Math.max(0, Math.min(index, list.length))
  return [...list.slice(0, at), item, ...list.slice(at)]
}

/* Paid (Stars) reactions arrive as a ⭐ count with isPaid set. Tapping
   that chip must not send a plain ⭐ reaction — paid reactions go
   through a separate paid flow — so the chip is display-only. Its key
   also needs the paid flag: a paid ⭐ and a plain ⭐ can coexist and
   String(emoji) alone collided as a React key. */
export function reactionChipKey(emoji: unknown, isPaid: boolean): string {
  return `${isPaid ? 'paid' : 'plain'}:${String(emoji)}`
}
export function canToggleReaction(isPaid: boolean): boolean {
  return !isPaid
}

/* Who may pin/unpin in a chat: private chats always, creators,
   admins unless pinMessages was explicitly revoked, members whose
   own or the chat's default permissions allow it. Shared by the
   pinned bar and the message context menu — the menu used to offer
   pin to everyone, so a channel subscriber's tap only errored. */
export interface PinPeerLike {
  type: string
  isCreator?: boolean
  isAdmin?: boolean
  isMember?: boolean
  adminRights?: { pinMessages?: boolean } | null
  permissions?: { canPinMessages?: boolean } | null
  defaultPermissions?: { canPinMessages?: boolean } | null
}
export function canPinInChat(peer: PinPeerLike | null | undefined): boolean {
  if (!peer) return false
  return peer.type === 'user' || !!peer.isCreator
    || (!!peer.isAdmin && peer.adminRights?.pinMessages !== false)
    || peer.permissions?.canPinMessages === true
    || (peer.defaultPermissions?.canPinMessages === true && !!peer.isMember)
}
