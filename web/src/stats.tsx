import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, tl, type Peer, type TgClient } from './telegram'
import { formatDateLabel } from './datecore'

/* Channel / supergroup statistics for admins, loaded on tap only
   (stats.getBroadcastStats / stats.getMegagroupStats, verified in the
   installed mtcute TL types). Summary cards + recent-post counters for
   channels, top posters/admins/inviters for groups. Graphs are not
   drawn; the numbers the graphs are built from are shown instead. */

type Broadcast = tl.stats.RawBroadcastStats
type Megagroup = tl.stats.RawMegagroupStats
type Value = tl.RawStatsAbsValueAndPrev

function fmt(n: number, decimals = 0): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  })
}

function deltaText(v: Value, decimals = 0): string {
  const diff = v.current - v.previous
  if (!diff) return 'အရင်ကာလနဲ့ အတူတူပဲ'
  const sign = diff > 0 ? '+' : '−'
  const pct = v.previous > 0
    ? ` (${sign}${fmt(Math.abs(diff / v.previous) * 100, 1)}%)`
    : ''
  return `အရင်ကာလနဲ့ ${sign}${fmt(Math.abs(diff), decimals)}${pct}`
}

function periodText(p: tl.RawStatsDateRangeDays): string {
  const f = (sec: number) => formatDateLabel(new Date(sec * 1000), new Date(), true)
  return `${f(p.minDate)} – ${f(p.maxDate)}`
}

function statsError(e: unknown): string {
  const t = e instanceof Error ? e.message : String(e)
  if (t.includes('CHAT_ADMIN_REQUIRED'))
    return 'စာရင်းအင်းက Admin တွေပဲ ကြည့်လို့ ရတယ်။'
  if (t.includes('BROADCAST_REQUIRED') || t.includes('MEGAGROUP_REQUIRED'))
    return 'ဒီ chat အမျိုးအစားအတွက် စာရင်းအင်း မရဘူး။'
  if (t.includes('CHANNEL_PRIVATE') || t.includes('CHANNEL_INVALID'))
    return 'ဒီ chat ကို ဝင်ရောက်ခွင့် မရှိတော့လို့ စာရင်းအင်း ကြည့်လို့ မရဘူး။'
  return errorToBurmese(e)
}

function Card(props: { label: string; value: Value; decimals?: number }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{props.label}</span>
      <strong className="stat-value">{fmt(props.value.current, props.decimals ?? 0)}</strong>
      <span className="stat-delta">{deltaText(props.value, props.decimals ?? 0)}</span>
    </div>
  )
}

function userName(users: tl.TypeUser[], id: number): string {
  const u = users.find((x) => x._ === 'user' && x.id === id)
  if (!u || u._ !== 'user') return 'အသုံးပြုသူ'
  const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim()
  if (name) return name
  return u.username ? `@${u.username}` : 'အသုံးပြုသူ'
}

export function StatsSection(props: { client: TgClient; peer: Peer }) {
  const { client, peer } = props
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [broadcast, setBroadcast] = useState<Broadcast | null>(null)
  const [megagroup, setMegagroup] = useState<Megagroup | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  if (peer.type !== 'chat') return null
  const isChannel = peer.chatType === 'channel'
  const isSuper = peer.chatType === 'supergroup' || peer.chatType === 'gigagroup'
  if ((!isChannel && !isSuper) || !(peer.isCreator || peer.isAdmin)) return null

  const load = async () => {
    const ip = peer.inputPeer
    if (ip._ !== 'inputPeerChannel') {
      setError('ဒီ chat အတွက် စာရင်းအင်း ကြည့်လို့ မရဘူး။')
      return
    }
    const channel: tl.RawInputChannel = {
      _: 'inputChannel', channelId: ip.channelId, accessHash: ip.accessHash,
    }
    setLoading(true)
    setError(null)
    try {
      if (isChannel) {
        const res = await client.call({ _: 'stats.getBroadcastStats', channel })
        if (alive.current) setBroadcast(res)
      } else {
        const res = await client.call({ _: 'stats.getMegagroupStats', channel })
        if (alive.current) setMegagroup(res)
      }
    } catch (e) {
      if (alive.current) setError(statsError(e))
    } finally {
      if (alive.current) setLoading(false)
    }
  }

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && !broadcast && !megagroup && !loading) void load()
  }

  const notifPct = broadcast && broadcast.enabledNotifications.total > 0
    ? (broadcast.enabledNotifications.part / broadcast.enabledNotifications.total) * 100
    : null

  return (<>
    <p className="sheet-section">စာရင်းအင်း</p>
    <button type="button" className="btn-secondary" aria-expanded={open}
      onClick={toggle}>
      {open ? 'စာရင်းအင်း ပိတ်မယ်' : 'စာရင်းအင်း ကြည့်မယ်'}
    </button>
    {open && (
      loading ? <p className="sheet-note">စာရင်းအင်း တင်နေတယ်…</p>
      : error ? (<>
          <p className="sheet-note">{error}</p>
          <button type="button" className="btn-secondary" onClick={() => void load()}>
            ထပ်စမ်းမယ်
          </button>
        </>)
      : broadcast ? (<>
          <p className="sheet-note">ကာလ — {periodText(broadcast.period)}</p>
          <div className="stats-grid">
            <Card label="စာရင်းသွင်းသူ" value={broadcast.followers} />
            <Card label="Post တစ်ခုချင်း ကြည့်သူ" value={broadcast.viewsPerPost} decimals={1} />
            <Card label="Post တစ်ခုချင်း မျှဝေမှု" value={broadcast.sharesPerPost} decimals={1} />
            <Card label="Post တစ်ခုချင်း Reaction" value={broadcast.reactionsPerPost} decimals={1} />
            <Card label="Story တစ်ခုချင်း ကြည့်သူ" value={broadcast.viewsPerStory} decimals={1} />
            <Card label="Story တစ်ခုချင်း မျှဝေမှု" value={broadcast.sharesPerStory} decimals={1} />
            <Card label="Story တစ်ခုချင်း Reaction" value={broadcast.reactionsPerStory} decimals={1} />
            {notifPct !== null && (
              <div className="stat-card">
                <span className="stat-label">အသိပေးချက် ဖွင့်ထားသူ</span>
                <strong className="stat-value">{fmt(notifPct, 1)}%</strong>
                <span className="stat-delta">စာရင်းသွင်းသူတွေထဲက</span>
              </div>
            )}
          </div>
          {broadcast.recentPostsInteractions.length > 0 && (<>
            <p className="sheet-note">မကြာသေးခင် post / story များ</p>
            <div className="stats-list">
              {broadcast.recentPostsInteractions.slice(0, 10).map((it, i) => (
                <div key={i} className="stats-row">
                  <span>{it._ === 'postInteractionCountersStory' ? 'Story' : 'Post'}</span>
                  <span className="muted">
                    ကြည့်သူ {fmt(it.views)} · မျှဝေ {fmt(it.forwards)} · Reaction {fmt(it.reactions)}
                  </span>
                </div>
              ))}
            </div>
          </>)}
        </>)
      : megagroup ? (<>
          <p className="sheet-note">ကာလ — {periodText(megagroup.period)}</p>
          <div className="stats-grid">
            <Card label="အဖွဲ့ဝင်" value={megagroup.members} />
            <Card label="မက်ဆေ့ချ်" value={megagroup.messages} />
            <Card label="ကြည့်သူ" value={megagroup.viewers} />
            <Card label="ပို့သူ" value={megagroup.posters} />
          </div>
          {megagroup.topPosters.length > 0 && (<>
            <p className="sheet-note">အတက်ကြွဆုံး ပို့သူများ</p>
            <div className="stats-list">
              {megagroup.topPosters.slice(0, 5).map((t) => (
                <div key={t.userId} className="stats-row">
                  <span>{userName(megagroup.users, t.userId)}</span>
                  <span className="muted">{fmt(t.messages)} စာ · ပျမ်းမျှ {fmt(t.avgChars)} လုံး</span>
                </div>
              ))}
            </div>
          </>)}
          {megagroup.topAdmins.length > 0 && (<>
            <p className="sheet-note">အတက်ကြွဆုံး Admin များ</p>
            <div className="stats-list">
              {megagroup.topAdmins.slice(0, 5).map((t) => (
                <div key={t.userId} className="stats-row">
                  <span>{userName(megagroup.users, t.userId)}</span>
                  <span className="muted">
                    ဖျက် {fmt(t.deleted)} · ထုတ် {fmt(t.kicked)} · ပိတ် {fmt(t.banned)}
                  </span>
                </div>
              ))}
            </div>
          </>)}
          {megagroup.topInviters.length > 0 && (<>
            <p className="sheet-note">အများဆုံး ဖိတ်ခေါ်သူများ</p>
            <div className="stats-list">
              {megagroup.topInviters.slice(0, 5).map((t) => (
                <div key={t.userId} className="stats-row">
                  <span>{userName(megagroup.users, t.userId)}</span>
                  <span className="muted">{fmt(t.invitations)} ယောက် ဖိတ်ထားတယ်</span>
                </div>
              ))}
            </div>
          </>)}
        </>)
      : <p className="sheet-note">စာရင်းအင်း မရှိသေးဘူး။</p>
    )}
  </>)
}
