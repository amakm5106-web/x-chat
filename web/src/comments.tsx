import { useEffect, useRef, useState } from 'react'
import { parsePeer } from '@mtcute/web'
import { Avatar } from './avatar'
import { rewriteTgLinksInText } from './linkcore'
import { formatNewsViews, newsRelativeTime } from './newscore'
import {
  errorToBurmese, mediaLabel, previewText, tl,
  type Message, type Peer, type TgClient,
} from './telegram'
import { IconClose, IconSend } from './ui'

/* Channel-post comments (discussion group thread), Telegram style:
   comment button + count on the post, tap opens the thread, post a
   comment into the linked discussion group. Reading uses
   messages.getDiscussionMessage to find the thread root, then
   messages.getReplies for the comments; sending uses mtcute
   commentText, which posts into the discussion group as a reply to
   the forwarded post. Only shown when msg.replies.hasComments. */

export const IconComment = ({ size = 17 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />
  </svg>
)

export function hasComments(msg: Message | null | undefined): boolean {
  return !!msg?.replies?.hasComments
}

export function commentCount(msg: Message): number {
  return msg.replies?.count ?? 0
}

interface CommentRow {
  id: number
  name: string
  peer: Peer | null
  text: string
  date: Date
  mine: boolean
}

function rawName(
  from: tl.TypePeer | undefined,
  users: Map<number, tl.TypeUser>,
  chats: Map<number, tl.TypeChat>,
): string {
  if (!from) return 'အသုံးပြုသူ'
  if (from._ === 'peerUser') {
    const u = users.get(from.userId)
    if (u && u._ === 'user') {
      const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim()
      return name || (u.username ? `@${u.username}` : 'အသုံးပြုသူ')
    }
  }
  if (from._ === 'peerChannel') {
    const c = chats.get(from.channelId)
    if (c && (c._ === 'channel' || c._ === 'chat')) return c.title
  }
  if (from._ === 'peerChat') {
    const c = chats.get(from.chatId)
    if (c && (c._ === 'channel' || c._ === 'chat')) return c.title
  }
  return 'အသုံးပြုသူ'
}

function rawPeer(
  from: tl.TypePeer | undefined,
  users: Map<number, tl.TypeUser>,
  chats: Map<number, tl.TypeChat>,
): Peer | null {
  if (!from) return null
  const raw = from._ === 'peerUser' ? users.get(from.userId)
    : from._ === 'peerChannel' ? chats.get(from.channelId)
    : chats.get(from.chatId)
  if (!raw) return null
  try { return parsePeer(raw as never) } catch { return null }
}

export function CommentsSheet(props: {
  client: TgClient
  msg: Message
  onClose: () => void
  setError: (s: string | null) => void
  setNotice: (s: string | null) => void
  onOpenProfile?: (peer: Peer) => void
}) {
  const { client, msg } = props
  const [rows, setRows] = useState<CommentRow[] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const rootRef = useRef<Message | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const mountedRef = useRef(true)
  const loadRunRef = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const PAGE = 50
  const fetchPage = async (root: Message, offsetId: number) => {
    const res = await client.call({
      _: 'messages.getReplies',
      peer: root.chat.inputPeer,
      msgId: root.id,
      offsetId, offsetDate: 0, addOffset: 0, limit: PAGE,
      maxId: 0, minId: 0, hash: 0 as never,
    })
    if (res._ === 'messages.messagesNotModified') return { out: [] as CommentRow[], more: false }
    const users = new Map<number, tl.TypeUser>()
    for (const u of res.users) if (u._ === 'user') users.set(u.id, u)
    const chats = new Map<number, tl.TypeChat>()
    for (const c of res.chats) if ('id' in c) chats.set(c.id, c)
    const out: CommentRow[] = []
    for (const m of res.messages) {
      if (m._ !== 'message' || m.id === root.id) continue
      const text = m.message?.trim()
      out.push({
        id: m.id,
        name: rawName(m.fromId, users, chats),
        peer: rawPeer(m.fromId, users, chats),
        text: text || (m.media ? 'မီဒီယာ' : ''),
        date: new Date(m.date * 1000),
        mine: !!m.out,
      })
    }
    out.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id)
    const total = 'count' in res && typeof res.count === 'number' ? res.count : null
    return { out, more: res.messages.length >= PAGE && (total === null || total > out.length) }
  }

  const loadMore = async () => {
    const root = rootRef.current
    if (!root || loadingMore || !rows?.length) return
    setLoadingMore(true)
    const el = listRef.current
    const prevHeight = el?.scrollHeight ?? 0
    try {
      const oldest = Math.min(...rows.map((r) => r.id))
      const { out, more } = await fetchPage(root, oldest)
      if (!mountedRef.current) return
      const seen = new Set(rows.map((r) => r.id))
      const fresh = out.filter((r) => !seen.has(r.id))
      setRows([...fresh, ...rows].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id))
      setHasMore(more && fresh.length > 0)
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight
      })
    } catch {
      if (mountedRef.current) props.setError('မှတ်ချက်အဟောင်းတွေ တင်လို့ မရဘူး။ ပြန်စမ်းပါ။')
    } finally {
      if (mountedRef.current) setLoadingMore(false)
    }
  }

  const load = async () => {
    const run = ++loadRunRef.current
    const current = () => mountedRef.current && loadRunRef.current === run
    setLoadError(false)
    try {
      const root = await client.getDiscussionMessage({ message: msg })
      if (!root) {
        if (current()) { setRows([]); setHasMore(false) }
        return
      }
      rootRef.current = root
      const { out, more } = await fetchPage(root, 0)
      if (current()) {
        setRows(out)
        setHasMore(more)
        requestAnimationFrame(() => {
          listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
        })
      }
    } catch {
      if (current()) { setRows([]); setLoadError(true) }
    }
  }

  useEffect(() => { void load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [msg.chat.id, msg.id])

  const send = async () => {
    const text = draft.trim()
    if (!text || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      const sent = await client.commentText(msg, text)
      if (!mountedRef.current) return
      setDraft('')
      setRows((prev) => [...(prev ?? []), {
        id: sent.id, name: 'ကိုယ်', peer: null, text, date: sent.date, mine: true,
      }])
      props.setNotice('မှတ်ချက် ပို့ပြီးပြီ။')
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
      })
    } catch (e) {
      if (mountedRef.current) props.setError(errorToBurmese(e))
    } finally {
      sendingRef.current = false
      if (mountedRef.current) setSending(false)
    }
  }

  const count = commentCount(msg)
  return (
    <div className="sheet-backdrop comments-backdrop" onClick={props.onClose}>
      <div className="sheet sheet-tall comments-sheet" role="dialog"
        aria-label="မှတ်ချက်များ" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <strong>မှတ်ချက်များ{count > 0 ? ` · ${formatNewsViews(count) || count}` : ''}</strong>
          <button type="button" className="icon-btn" onClick={props.onClose}
            aria-label="ပိတ်မယ်" title="ပိတ်မယ်"><IconClose /></button>
        </div>
        <div className="comments-post">
          <Avatar client={client} peer={msg.chat} size={36} />
          <span className="comments-post-main">
            <strong>{msg.chat.displayName}</strong>
            <span>{previewText(msg) || mediaLabel(msg) || 'Post'}</span>
          </span>
        </div>
        <div className="comments-list" ref={listRef}>
          {hasMore && rows !== null && rows.length > 0 && (
            <button type="button" className="btn-secondary" disabled={loadingMore}
              onClick={() => void loadMore()}>
              {loadingMore ? 'တင်နေတယ်…' : 'အရင်မှတ်ချက်တွေ ထပ်ပြမယ်'}
            </button>
          )}
          {rows === null && <p className="list-status">မှတ်ချက်တွေ တင်နေတယ်…</p>}
          {rows !== null && rows.length === 0 && (
            <p className="list-status">
              {loadError
                ? 'မှတ်ချက်တွေ တင်လို့ မရဘူး။ Discussion group ကို ဝင်ထားမှ မြင်ရနိုင်တယ်။'
                : 'မှတ်ချက် မရှိသေးဘူး။ ပထမဆုံး မှတ်ချက် ရေးလိုက်ပါ။'}
            </p>
          )}
          {loadError && rows !== null && (
            <button type="button" className="btn-secondary" onClick={() => void load()}>
              ပြန်စမ်းမယ်
            </button>
          )}
          {(rows ?? []).map((r) => (
            <div key={r.id} className="comment-row">
              {r.peer ? (
                <button type="button" className="comment-avatar"
                  aria-label={`${r.name} profile ကြည့်မယ်`}
                  onClick={() => props.onOpenProfile?.(r.peer!)}>
                  <Avatar client={client} peer={r.peer} size={38} />
                </button>
              ) : (
                <span className="comment-avatar comment-avatar-self" aria-hidden="true">
                  {r.name.slice(0, 1)}
                </span>
              )}
              <span className="comment-main">
                <span className="comment-head">
                  {r.peer ? (
                    <button type="button" className="comment-name"
                      onClick={() => props.onOpenProfile?.(r.peer!)}>
                      {r.name}
                    </button>
                  ) : <strong>{r.name}</strong>}
                  <span>{newsRelativeTime(r.date)}</span>
                </span>
                <span className="comment-text">{rewriteTgLinksInText(r.text, 'display')}</span>
              </span>
            </div>
          ))}
        </div>
        <div className="comments-composer">
          <textarea value={draft} rows={1} placeholder="မှတ်ချက် ရေးမယ်…"
            aria-label="မှတ်ချက်"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              }
            }} />
          <button type="button" className="icon-btn comments-send"
            disabled={!draft.trim() || sending}
            onClick={() => void send()} aria-label="မှတ်ချက် ပို့မယ်" title="ပို့မယ်">
            <IconSend />
          </button>
        </div>
      </div>
    </div>
  )
}

/** TG-style comment bar under a channel post: icon + count + chevron. */
export function CommentBar(props: {
  msg: Message
  onOpen: (msg: Message) => void
}) {
  if (!hasComments(props.msg)) return null
  const count = commentCount(props.msg)
  return (
    <button type="button" className="comment-bar"
      onClick={(e) => { e.stopPropagation(); props.onOpen(props.msg) }}
      aria-label={count > 0 ? `မှတ်ချက် ${count} ခု ကြည့်မယ်` : 'မှတ်ချက် ရေးမယ်'}>
      <IconComment />
      <span>{count > 0 ? `မှတ်ချက် ${formatNewsViews(count) || count} ခု` : 'မှတ်ချက် ရေးမယ်'}</span>
      <span className="comment-bar-chev" aria-hidden="true">›</span>
    </button>
  )
}
