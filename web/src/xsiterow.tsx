import { useEffect, useRef, useState } from 'react'
import { Avatar } from './avatar'
import { CustomEmoji } from './ui'
import { formatDialogTime, messagePreview, type Message, type Peer, type TgClient } from './telegram'

/* The official Xsite channel sits at the top of the main chat list as a
   normal chat row — no banner, no Join button. Members see their real
   dialog row (sorted to the top in App); non-members see this row with the
   channel's real name/avatar/last message, and tapping it opens the
   channel preview where the usual Join bar is the explicit join action.
   Nothing joins silently. If the channel cannot be resolved, no row. */
const CHANNEL_USERNAME = 'xsitemm'

export function isXsiteUsername(username: string | null | undefined): boolean {
  return username?.toLowerCase() === CHANNEL_USERNAME
}

/* Blue verified mark shown beside the Xsite channel name (chat list row,
   chat header, peer info) — Telegram-style scalloped seal, white check. */
export function XsiteVerifiedBadge() {
  return (
    <span className="verified-badge" role="img" aria-label="အတည်ပြုထားတဲ့ channel" title="အတည်ပြုထားတဲ့ channel">
      <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#3390ec" d="M12 1.7l2.5 2 3.2-.3 1 3 3 1.2-1.2 3 1.2 3-3 1.2-1 3-3.2-.3-2.5 2-2.5-2-3.2.3-1-3-3-1.2 1.2-3L2.3 7.6l3-1.2 1-3 3.2.3Z"/>
        <path fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" d="m8.6 12.4 2.4 2.4 4.4-4.8"/>
      </svg>
    </span>
  )
}

/* Telegram parity badges beside any peer name: verified seal (official
   isVerified, Xsite forced), Premium star, emoji status, scam/fake warning. */
export function PeerBadges({ peer, client }: { peer: Peer; client?: TgClient | null }) {
  const verified = peer.isVerified || isXsiteUsername(peer.username)
  const premium = peer.type === 'user' && peer.isPremium
  const statusId = peer.emojiStatus?.emoji?.toString()
  return (<>
    {verified && <XsiteVerifiedBadge />}
    {premium && <span role="img" aria-label="Telegram Premium" title="Telegram Premium" style={{display:'inline-flex',flex:'none'}}><svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true"><path fill="#a259e6" d="M12 2l2.4 6.2L21 9l-5 4.4 1.5 6.6L12 16.7 6.5 20 8 13.4 3 9l6.6-.8Z"/></svg></span>}
    {statusId && client && <CustomEmoji client={client} id={statusId} alt="" />}
    {(peer.isScam || peer.isFake) && <span role="img" aria-label={peer.isScam ? 'လိမ်လည်မှု သတိပေးချက်' : 'အတု သတိပေးချက်'} title={peer.isScam ? 'SCAM' : 'FAKE'} style={{flex:'none',fontSize:10,fontWeight:700,color:'#e53935',border:'1px solid #e53935',borderRadius:4,padding:'0 3px'}}>{peer.isScam ? 'SCAM' : 'FAKE'}</span>}
  </>)
}

export function XsiteRow(props: {
  client: TgClient
  /** true when the channel already appears in the user's dialogs */
  memberKnown: boolean
  active: boolean
  onOpenChat: (peer: Peer) => void
}) {
  const { client, memberKnown } = props
  const [peer, setPeer] = useState<Peer | null>(null)
  const [lastMessage, setLastMessage] = useState<Message | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retryTimer = useRef<number | null>(null)

  useEffect(() => {
    if (memberKnown) return
    let alive = true
    client.getPeer(CHANNEL_USERNAME)
      .then(async (p) => {
        if (!alive) return
        // Already a member (archived or beyond the loaded dialogs):
        // the real dialog row represents it, never duplicate.
        if (p.type !== 'user' && p.isMember) { setFailed(true); return }
        setPeer(p)
        const history = await client.getHistory(p, { limit: 20 })
          .catch(() => client.getHistory(p, { limit: 20 }).catch(() => []))
        // Latest real post, not a service row (photo/name change etc.)
        const latest = history.find((m) => !m.isService && messagePreview(m)) ?? history[0]
        if (alive && latest) setLastMessage(latest)
      })
      .catch(() => {
        if (!alive) return
        /* Transient network/DC errors must not hide the row for the
           whole session: retry a few times with backoff. */
        if (attempt < 4) {
          retryTimer.current = window.setTimeout(
            () => { if (alive) setAttempt((a) => a + 1) },
            3000 * (attempt + 1),
          )
        } else setFailed(true)
      })
    return () => {
      alive = false
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current)
    }
  }, [client, memberKnown, attempt])

  if (memberKnown || failed || !peer) return null

  return (
    <button type="button" className={`dialog-row ${props.active ? 'active' : ''}`}
      onClick={() => props.onOpenChat(peer)}>
      <span className="avatar-wrap">
        <Avatar client={client} peer={peer} />
      </span>
      <span className="dialog-main">
        <span className="dialog-top">
          <span className="dialog-name-wrap"><span className="dialog-name">{peer.displayName}</span><XsiteVerifiedBadge /></span>
          {lastMessage && <span className="dialog-time">{formatDialogTime(lastMessage.date)}</span>}
        </span>
        <span className="dialog-bottom">
          <span className="dialog-preview">
            {lastMessage ? (messagePreview(lastMessage) || 'မက်ဆေ့ချ် အသစ်') : 'မက်ဆေ့ချ် အသစ်'}
          </span>
        </span>
      </span>
    </button>
  )
}
