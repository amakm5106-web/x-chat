import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, tl, type Peer, type TgClient } from './telegram'
import { formatDateTimeLabel } from './datecore'
import { adminLogLabel, adminTogglesFor, type AdminToggleKey } from './adminextracore'

/* Admin extras that were missing vs official apps: channel/group
   toggles (sign messages, protect content, join-to-send,
   join-by-request), pending join requests with approve/decline, and
   recent actions (admin log). Rendered only for admins/creators. */

const TOGGLE_META: Record<AdminToggleKey, { title: string; desc: string }> = {
  signatures: { title: 'လက်မှတ်ထိုးမယ် (Sign messages)', desc: 'Channel post တိုင်းမှာ တင်တဲ့ Admin နာမည် ပါမယ်' },
  protect: { title: 'အကြောင်းအရာ ကာကွယ်မယ်', desc: 'Forward လုပ်လို့၊ သိမ်းလို့ မရအောင် ပိတ်မယ်' },
  joinToSend: { title: 'မှတ်ချက်ပေးဖို့ ဝင်ရမယ်', desc: 'Discussion group မှာ စာရေးဖို့ အရင် ဝင်ရမယ်' },
  joinRequest: { title: 'ဝင်ခွင့် တောင်းရမယ်', desc: 'အသစ်ဝင်ချင်သူကို Admin က အရင် ခွင့်ပြုရမယ်' },
}

interface JoinRequest { userId: number; name: string; about: string; date: number; accessHash: tl.Long | null }
interface LogEvent { id: string; date: number; name: string; label: string }

function rawUserName(u: tl.TypeUser | undefined): string {
  if (!u || u._ !== 'user') return 'အသုံးပြုသူ'
  const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim()
  return name || (u.username ? `@${u.username}` : 'အသုံးပြုသူ')
}

export function AdminExtraSection(props: {
  client: TgClient; peer: Peer
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const { client, peer } = props
  const [busy, setBusy] = useState<string | null>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const [flags, setFlags] = useState<Record<AdminToggleKey, boolean> | null>(null)
  const [requests, setRequests] = useState<JoinRequest[] | null>(null)
  const [reqError, setReqError] = useState(false)
  const [log, setLog] = useState<LogEvent[] | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const [logError, setLogError] = useState(false)

  const chat = peer.type === 'chat' ? peer : null
  const ip = peer.inputPeer
  const isChannelPeer = ip._ === 'inputPeerChannel'
  const channel: tl.RawInputChannel | null = isChannelPeer
    ? { _: 'inputChannel', channelId: ip.channelId, accessHash: ip.accessHash }
    : null
  // Zero Long without importing the Long export (that would change
  // the vendor chunk): reuse the constructor of an existing Long.
  const zeroLong: tl.Long = isChannelPeer
    ? (ip.accessHash as unknown as { constructor: { ZERO: tl.Long } }).constructor.ZERO
    : (0 as unknown as tl.Long)

  useEffect(() => {
    if (!chat) return
    setFlags({
      signatures: chat.hasSignatures,
      protect: chat.hasContentProtection,
      joinToSend: chat.hasJoinToSend,
      joinRequest: chat.hasJoinRequests,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.id])

  const loadRequests = async () => {
    try {
      const res = await client.call({
        _: 'messages.getChatInviteImporters', requested: true,
        peer: ip, offsetDate: 0, offsetUser: { _: 'inputUserEmpty' }, limit: 50,
      })
      const users = new Map<number, tl.TypeUser>()
      for (const u of res.users) if (u._ === 'user') users.set(u.id, u)
      if (!mountedRef.current) return
      setRequests(res.importers.filter((i) => i.requested).map((i) => {
        const u = users.get(i.userId)
        return {
          userId: i.userId, name: rawUserName(u), about: i.about ?? '',
          date: i.date, accessHash: u && u._ === 'user' ? (u.accessHash ?? null) : null,
        }
      }))
      setReqError(false)
    } catch {
      if (mountedRef.current) { setRequests([]); setReqError(true) }
    }
  }

  useEffect(() => { if (peer.type === 'chat') void loadRequests() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [peer.id])

  if (!chat) return null
  const toggles = adminTogglesFor(chat.chatType, isChannelPeer)

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(key)
    try { await fn() } catch (e) { props.setError(errorToBurmese(e)) } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(null)
    }
  }

  const flip = (key: AdminToggleKey, next: boolean) => run(`toggle:${key}`, async () => {
    if (key === 'signatures') {
      if (!channel) throw new Error('no channel')
      await client.call({ _: 'channels.toggleSignatures', channel, signaturesEnabled: next })
    } else if (key === 'protect') {
      await client.call({ _: 'messages.toggleNoForwards', peer: ip, enabled: next })
    } else if (key === 'joinToSend') {
      if (!channel) throw new Error('no channel')
      await client.call({ _: 'channels.toggleJoinToSend', channel, enabled: next })
    } else {
      if (!channel) throw new Error('no channel')
      await client.call({ _: 'channels.toggleJoinRequest', channel, enabled: next, applyToInvites: true })
    }
    if (mountedRef.current) setFlags((f) => (f ? { ...f, [key]: next } : f))
    props.setNotice(next ? 'ဖွင့်ပြီးပြီ။' : 'ပိတ်ပြီးပြီ။')
  })

  const decide = (r: JoinRequest, approved: boolean) => run(`req:${r.userId}`, async () => {
    await client.call({
      _: 'messages.hideChatJoinRequest', approved, peer: ip,
      userId: { _: 'inputUser', userId: r.userId, accessHash: r.accessHash ?? zeroLong },
    })
    if (mountedRef.current) setRequests((list) => (list ?? []).filter((x) => x.userId !== r.userId))
    props.setNotice(approved ? `${r.name} ကို ဝင်ခွင့် ပေးပြီးပြီ။` : `${r.name} ရဲ့ တောင်းဆိုမှု ငြင်းပြီးပြီ။`)
  })

  const loadLog = () => run('log', async () => {
    if (!channel) { setLogError(true); return }
    try {
      const res = await client.call({
        _: 'channels.getAdminLog', channel, q: '',
        maxId: zeroLong, minId: zeroLong, limit: 50,
      })
      const users = new Map<number, tl.TypeUser>()
      for (const u of res.users) if (u._ === 'user') users.set(u.id, u)
      if (!mountedRef.current) return
      setLog(res.events.map((e) => ({
        id: String(e.id), date: e.date,
        name: rawUserName(users.get(e.userId)), label: adminLogLabel(e.action._),
      })))
      setLogError(false)
    } catch {
      if (mountedRef.current) { setLog([]); setLogError(true) }
    }
  })

  return (
    <>
      <p className="sheet-section">Admin ဆက်တင်များ</p>
      {toggles.map((key) => (
        <label key={key} className={`toggle-row${busy !== null || !flags ? ' toggle-disabled' : ''}`}>
          <span className="toggle-main">
            <strong>{TOGGLE_META[key].title}</strong>
            <span>{TOGGLE_META[key].desc}</span>
          </span>
          <input type="checkbox" className="toggle-input" disabled={busy !== null || !flags}
            checked={flags?.[key] ?? false}
            onChange={(e) => void flip(key, e.target.checked)} />
          <span className="toggle-switch" aria-hidden="true" />
        </label>
      ))}

      <p className="sheet-section">ဝင်ခွင့် တောင်းထားသူများ{requests && requests.length > 0 ? ` · ${requests.length} ယောက်` : ''}</p>
      {requests === null && <p className="sheet-note">တင်နေတယ်…</p>}
      {requests !== null && requests.length === 0 && (
        <p className="sheet-note">{reqError ? 'ဝင်ခွင့် တောင်းထားသူ စာရင်း တင်လို့ မရဘူး။' : 'စောင့်နေတဲ့ တောင်းဆိုမှု မရှိဘူး။'}</p>
      )}
      {(requests ?? []).map((r) => (
        <div key={r.userId} className="toggle-row">
          <span className="toggle-main">
            <strong>{r.name}</strong>
            <span>{r.about || formatDateTimeLabel(new Date(r.date * 1000))}</span>
          </span>
          <button type="button" className="btn-secondary" disabled={busy !== null}
            onClick={() => void decide(r, true)}>ခွင့်ပြုမယ်</button>
          <button type="button" className="btn-ghost danger-text" disabled={busy !== null}
            onClick={() => void decide(r, false)}>ငြင်းမယ်</button>
        </div>
      ))}

      {channel && (
        <>
          <p className="sheet-section">လတ်တလော လုပ်ဆောင်ချက်များ</p>
          <button type="button" className="btn-secondary" aria-expanded={logOpen}
            disabled={busy !== null}
            onClick={() => { const next = !logOpen; setLogOpen(next); if (next && log === null) void loadLog() }}>
            {logOpen ? 'မှတ်တမ်း ပိတ်မယ်' : 'မှတ်တမ်း ကြည့်မယ်'}
          </button>
          {logOpen && log === null && <p className="sheet-note">တင်နေတယ်…</p>}
          {logOpen && log !== null && log.length === 0 && (
            <p className="sheet-note">{logError ? 'မှတ်တမ်း တင်လို့ မရဘူး။ Admin အခွင့်အရေး လိုနိုင်တယ်။' : 'မှတ်တမ်း မရှိသေးဘူး။'}</p>
          )}
          {logOpen && (log ?? []).map((e) => (
            <div key={e.id} className="toggle-row">
              <span className="toggle-main">
                <strong>{e.name} — {e.label}</strong>
                <span>{formatDateTimeLabel(new Date(e.date * 1000))}</span>
              </span>
            </div>
          ))}
        </>
      )}
    </>
  )
}
