/* Telegram links stay inside X Chat: t.me/telegram.me display as
   x.me/... and are resolved in-app, never handed to the OS (which
   would open the official Telegram app). Pure helpers, node-testable. */

export type TgLink =
  | { kind: 'username'; username: string }
  | { kind: 'message'; username: string; messageId: number }
  | { kind: 'invite'; hash: string }
  | { kind: 'internal'; chatId: string; messageId?: number }
  | { kind: 'unknown' }

const TG_HOSTS = new Set(['t.me', 'telegram.me', 'telegram.dog', 'www.t.me', 'www.telegram.me'])

function toUrl(raw: string): URL | null {
  const s = raw.trim()
  try {
    if (/^tg:\/\//i.test(s)) {
      const u = new URL(s)
      const domain = u.searchParams.get('domain')
      if (u.hostname === 'resolve' && domain) {
        const post = u.searchParams.get('post')
        return new URL(`https://t.me/${domain}${post ? `/${post}` : ''}`)
      }
      if (u.hostname === 'join') return new URL(`https://t.me/+${u.searchParams.get('invite') ?? ''}`)
      return new URL('https://t.me/')
    }
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
  } catch { return null }
}

export function isTgLink(raw: string): boolean {
  if (/^tg:\/\//i.test(raw.trim())) return true
  const u = toUrl(raw)
  return !!u && TG_HOSTS.has(u.hostname.toLowerCase())
}

export function parseTgLink(raw: string): TgLink | null {
  if (!isTgLink(raw)) return null
  const u = toUrl(raw)!
  const parts = u.pathname.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p) } catch { return p }
  })
  if (!parts.length) return { kind: 'unknown' }
  const [first, second, third] = parts
  if (first.startsWith('+') && first.length > 1) return { kind: 'invite', hash: first.slice(1) }
  if (first === 'joinchat' && second) return { kind: 'invite', hash: second }
  if (first === 'c' && second) {
    const mid = third && /^\d+$/.test(third) ? Number(third) : undefined
    return { kind: 'internal', chatId: second, messageId: mid }
  }
  if (/^[A-Za-z][A-Za-z0-9_]{3,}$/.test(first)) {
    /* t.me/name/123 and t.me/name/thread/123 */
    const idPart = second && /^\d+$/.test(second) ? second
      : third && /^\d+$/.test(third) ? third : null
    if (idPart) return { kind: 'message', username: first, messageId: Number(idPart) }
    if (!second || second === 's') return { kind: 'username', username: first }
    return { kind: 'username', username: first }
  }
  return { kind: 'unknown' }
}

/* Display/copy form: x.me/... (scheme kept only if present). */
export function xMeDisplay(raw: string): string {
  const s = raw.trim()
  const m = s.match(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me|telegram\.dog)(\/\S*)?$/i)
  if (m) return `${m[1] ?? ''}x.me${m[4] ?? ''}`
  if (/^tg:\/\//i.test(s)) {
    const p = parseTgLink(s)
    if (p?.kind === 'username') return `x.me/${p.username}`
    if (p?.kind === 'invite') return `x.me/+${p.hash}`
    if (p?.kind === 'message') return `x.me/${p.username}/${p.messageId}`
    return 'x.me'
  }
  return raw
}

/* x.me is display text only (domain not owned, does not resolve).
   Working links live on the app origin as deep-link paths. */
export const APP_ORIGIN = 'https://unofficial-telegram-web.vercel.app'

export function deepLinkPath(raw: string): string {
  const p = parseTgLink(raw)
  if (p?.kind === 'username') return `/@${p.username}`
  if (p?.kind === 'invite') return `/+${p.hash}`
  if (p?.kind === 'message') return `/${p.username}/${p.messageId}`
  if (p?.kind === 'internal') return `/c/${p.chatId}${p.messageId ? `/${p.messageId}` : ''}`
  return '/'
}

export function xMeCopy(raw: string): string {
  return `${APP_ORIGIN}${deepLinkPath(raw)}`
}

/* Parse an app deep-link path: /@name, /name, /+hash, /name/123,
   /joinchat/hash, /c/id/123. Returns null for root/other paths. */
export function parseDeepLinkPath(pathname: string): TgLink | null {
  const parts = pathname.split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p) } catch { return p }
  })
  if (!parts.length) return null
  const [first, second, third] = parts
  if (first.startsWith('+') && first.length > 1) return { kind: 'invite', hash: first.slice(1) }
  if (first === 'joinchat' && second) return { kind: 'invite', hash: second }
  if (first === 'c' && second && /^\d+$/.test(second)) {
    const mid = third && /^\d+$/.test(third) ? Number(third) : undefined
    return { kind: 'internal', chatId: second, messageId: mid }
  }
  const name = first.startsWith('@') ? first.slice(1) : first
  if (/^[A-Za-z][A-Za-z0-9_]{3,}$/.test(name)) {
    if (second && /^\d+$/.test(second)) return { kind: 'message', username: name, messageId: Number(second) }
    if (!second) return { kind: 'username', username: name }
  }
  return null
}

/* Synthetic t.me URL so openTgLink can resolve a parsed deep link. */
export function tgUrlForLink(p: TgLink): string {
  if (p.kind === 'username') return `https://t.me/${p.username}`
  if (p.kind === 'message') return `https://t.me/${p.username}/${p.messageId}`
  if (p.kind === 'invite') return `https://t.me/+${p.hash}`
  if (p.kind === 'internal') return `https://t.me/c/${p.chatId}${p.messageId ? `/${p.messageId}` : ''}`
  return 'https://t.me/'
}

/* Rewrite every Telegram link inside free text (message copy, search
   snippets, previews, bios): display mode shows x.me/... only, copy
   mode gives the working https://xchat-mm.pages.dev/... deep link. */
const TG_IN_TEXT = /(?<![\w./-])(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)(?:\/[^\s<>"')\]]*)?|tg:\/\/(?:resolve|join)\?[^\s<>"')\]]*/gi
export function rewriteTgLinksInText(text: string, mode: 'display' | 'copy'): string {
  return text.replace(TG_IN_TEXT, (m) => {
    const trail = m.match(/[.,!?;:]+$/)?.[0] ?? ''
    const core = trail ? m.slice(0, -trail.length) : m
    if (!isTgLink(core)) return m
    return (mode === 'display' ? xMeDisplay(core) : xMeCopy(core)) + trail
  })
}
