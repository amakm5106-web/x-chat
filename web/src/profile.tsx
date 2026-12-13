import { useEffect, useRef, useState } from 'react'
import { Avatar } from './avatar'
import type { Peer, TgClient, User } from './telegram'
import { maskPhone } from './settingscore'
import { rewriteTgLinksInText } from './linkcore'

const ip = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
export const IconCamPlus = () => (<svg {...ip}><path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><path d="M12 11v6M9 14h6" /></svg>)
export const IconPencil = () => (<svg {...ip}><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>)
export const IconGear2 = () => (<svg {...ip}><circle cx="12" cy="12" r="3.2" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" /></svg>)
const IconX = () => (<svg {...ip} width={20} height={20}><path d="M18 6 6 18M6 6l12 12" /></svg>)

export function onlineLabel(user: User): string {
  if (user.isBot) return 'bot'
  const s = user.status
  if (s === 'online') return 'အွန်လိုင်း'
  if (s === 'recently') return 'မကြာသေးခင်က အွန်လိုင်း'
  if (s === 'within_week') return 'ပြီးခဲ့တဲ့အပတ်က အွန်လိုင်း'
  if (s === 'within_month') return 'ပြီးခဲ့တဲ့လက အွန်လိုင်း'
  const d = user.lastOnline
  if (d && Number.isFinite(d.getTime())) {
    // Clock skew can put lastOnline in the future; clamp at 0 instead
    // of a negative minute count.
    const mins = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000))
    if (mins < 1) return 'အခုလေးတင် အွန်လိုင်း'
    if (mins < 60) return `${mins} မိနစ်အကြာက အွန်လိုင်း`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs} နာရီအကြာက အွန်လိုင်း`
    return `${Math.floor(hrs / 24)} ရက်အကြာက အွန်လိုင်း`
  }
  return 'နောက်ဆုံး အွန်လိုင်း မသိရ'
}

/* Profile photos grid (Posts). Tap-to-load thumbs, no auto heavy download. */
export function ProfilePhotos(props: { client: TgClient; peer: Peer; emptyText: string }) {
  const [urls, setUrls] = useState<(string | null)[] | null>(null)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const peerId = props.peer.id
  useEffect(() => {
    let dead = false
    const made: string[] = []
    setUrls(null); setError(false)
    props.client.getProfilePhotos(props.peer, { limit: 30 }).then(async (photos) => {
      const out: (string | null)[] = []
      for (const p of photos) {
        try {
          const thumb = p.getThumbnail('m') ?? p
          const buf = await props.client.downloadAsBuffer(thumb as never)
          const u = URL.createObjectURL(new Blob([buf as BlobPart], { type: 'image/jpeg' }))
          made.push(u); out.push(u)
        } catch { out.push(null) }
        if (dead) return
        setUrls([...out])
      }
      if (!dead) setUrls(out)
    }).catch(() => { if (!dead) setError(true) })
    return () => { dead = true; made.forEach((u) => URL.revokeObjectURL(u)) }
    // Keyed by peer: this grid is reused when the sheet swaps peers
    // (sender profile -> another sender), and the old [] deps kept
    // showing the previous person's photos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerId, reloadKey])
  if (error) return (
    <p className="muted profile-empty" role="alert">ဓာတ်ပုံများ တင်လို့မရဘူး။{' '}
      <button type="button" className="profile-phone-toggle"
        onClick={() => setReloadKey((k) => k + 1)}>ပြန်စမ်းမယ်</button></p>
  )
  if (urls === null) return <p className="muted profile-empty" role="status">တင်နေတယ်…</p>
  if (urls.length === 0) return <p className="muted profile-empty">{props.emptyText}</p>
  return (
    <div className="profile-photo-grid">
      {urls.map((u, i) => u
        ? <img key={i} src={u} alt="" loading="lazy"
            onError={() => setUrls((cur) => cur?.map((x, j) => (j === i ? null : x)) ?? cur)} />
        : <span key={i} className="profile-photo-ph" aria-hidden="true" />)}
    </div>
  )
}

export function CommonGroups(props: { client: TgClient; user: User; onOpen?: (p: Peer) => void }) {
  const [groups, setGroups] = useState<Peer[] | null>(null)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const userId = props.user.id
  useEffect(() => {
    let dead = false
    setGroups(null); setError(false)
    props.client.getCommonChats(props.user)
      .then((g) => { if (!dead) setGroups(g as Peer[]) })
      // A failed load painted as "no common groups" (section vanished)
      // with no way to retry; say so instead.
      .catch(() => { if (!dead) setError(true) })
    return () => { dead = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, reloadKey])
  if (error) return (
    <>
      <p className="sheet-section">အတူတူ ပါဝင်တဲ့ အုပ်စုများ</p>
      <p className="muted profile-empty" role="alert">တင်လို့မရဘူး။{' '}
        <button type="button" className="profile-phone-toggle"
          onClick={() => setReloadKey((k) => k + 1)}>ပြန်စမ်းမယ်</button></p>
    </>
  )
  if (!groups || groups.length === 0) return null
  return (
    <>
      <p className="sheet-section">အတူတူ ပါဝင်တဲ့ အုပ်စုများ ({groups.length})</p>
      {groups.slice(0, 20).map((g) => (
        <button key={g.id} type="button" className="dialog-row" disabled={!props.onOpen}
          onClick={() => props.onOpen?.(g)}>
          <Avatar client={props.client} peer={g} size={42} />
          <span className="dialog-main"><span className="dialog-name">{g.displayName}</span>
            <span className="dialog-preview">{g.type === 'chat' && g.membersCount ? `${g.membersCount.toLocaleString()} ယောက်` : 'အုပ်စု'}</span></span>
        </button>
      ))}
    </>
  )
}

/* Own profile — official-style layout, neutral palette, Burmese. */
export function OwnProfileSheet(props: {
  client: TgClient; me: User; onClose: () => void; onEdit: () => void
  onSettings: () => void; onSaved: () => void; onContacts?: () => void; resetSignal?: number
  setError?: (s: string | null) => void; setNotice?: (s: string | null) => void
}) {
  const [bio, setBio] = useState<string | null>(null)
  const [bioError, setBioError] = useState(false)
  const [showPhone, setShowPhone] = useState(false)
  const [tab, setTab] = useState<'posts' | 'archived'>('posts')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoKey, setPhotoKey] = useState(0)
  const [meOverride, setMeOverride] = useState<User | null>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)
  const bioRunRef = useRef(0)
  const photoBusyRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false; bioRunRef.current += 1 }
  }, [])
  const loadBio = () => {
    // Latest run wins: a slow first load landing after a retry (or
    // after close/account switch) must not paint a stale bio.
    const run = ++bioRunRef.current
    const current = () => mountedRef.current && bioRunRef.current === run
    setBioError(false)
    props.client.getFullUser(props.me)
      .then((f) => { if (current()) setBio(f.bio ?? '') })
      .catch(() => { if (current()) setBioError(true) })
  }
  useEffect(loadBio, []) // eslint-disable-line react-hooks/exhaustive-deps
  const firstReset = useRef(true)
  useEffect(() => {
    if (firstReset.current) { firstReset.current = false; return }
    sheetRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [props.resetSignal])
  const setPhoto = async (file: File | undefined) => {
    // Synchronous latch: state-only busy let the hero picker and the
    // Add-post picker (same tick, two fingers) upload two photos.
    if (!file || photoBusyRef.current) return
    photoBusyRef.current = true
    setPhotoBusy(true)
    try {
      await props.client.setMyProfilePhoto({ type: 'photo', media: file })
      /* props.me still carries the old photo identity; refetch or the
         hero keeps showing the previous avatar from cache. */
      const fresh = await props.client.getMe().catch(() => null)
      if (mountedRef.current) {
        if (fresh) setMeOverride(fresh as User)
        setPhotoKey((k) => k + 1)
        props.setNotice?.('Profile ဓာတ်ပုံ ပြောင်းပြီးပြီ။')
      }
    } catch {
      if (mountedRef.current) props.setError?.('ဓာတ်ပုံ ပြောင်းလို့ မရဘူး။ ထပ်စမ်းကြည့်ပါ။')
    } finally {
      photoBusyRef.current = false
      if (mountedRef.current) setPhotoBusy(false)
    }
  }
  const me = meOverride ?? props.me
  return (
    <div className="sheet-backdrop tab-sheet" onClick={props.onClose}>
      <div className="sheet profile-sheet" ref={sheetRef} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>ပရိုဖိုင်</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconX /></button></div>
        <div className="profile-hero">
          <Avatar key={photoKey} client={props.client} peer={me} size={104} />
          <strong className="profile-hero-name">{me.displayName}</strong>
          <span className="muted">အွန်လိုင်း</span>
        </div>
        <div className="profile-action-row">
          <label className="profile-action">
            <IconCamPlus /><span>{photoBusy ? 'တင်နေတယ်…' : 'ဓာတ်ပုံ တင်မယ်'}</span>
            <input type="file" accept="image/*" hidden disabled={photoBusy}
              onChange={(e) => { void setPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <button type="button" className="profile-action" onClick={props.onEdit}>
            <IconPencil /><span>အချက်အလက် ပြင်မယ်</span></button>
          <button type="button" className="profile-action" onClick={props.onSettings}>
            <IconGear2 /><span>ဆက်တင်</span></button>
        </div>
        <div className="profile-info-card">
          {me.phoneNumber && (
            <div className="profile-info-row">
              <span>{showPhone ? `+${me.phoneNumber}` : maskPhone(me.phoneNumber)}{' '}
                <button type="button" className="profile-phone-toggle" aria-pressed={showPhone}
                  onClick={() => setShowPhone((v) => !v)}>{showPhone ? 'ဖျက်မယ်' : 'ပြမယ်'}</button></span>
              <span className="muted">ဖုန်းနံပါတ်</span>
            </div>
          )}
          {me.username && (
            <div className="profile-info-row"><span>@{me.username}</span><span className="muted">Username</span></div>
          )}
          {bio === null && !bioError && <div className="profile-info-row"><span className="muted">Bio တင်နေတယ်…</span></div>}
          {bioError && (
            <div className="profile-info-row"><span>Bio တင်လို့မရဘူး။{' '}
              <button type="button" className="profile-phone-toggle" onClick={loadBio}>ပြန်စမ်းမယ်</button></span></div>
          )}
          {bio ? (
            <div className="profile-info-row"><span>{rewriteTgLinksInText(bio, 'display')}</span><span className="muted">Bio</span></div>
          ) : null}
        </div>
        <div className="profile-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'posts'}
            className={tab === 'posts' ? 'active' : ''} onClick={() => setTab('posts')}>Posts</button>
          <button type="button" role="tab" aria-selected={tab === 'archived'}
            className={tab === 'archived' ? 'active' : ''} onClick={() => setTab('archived')}>Archived Posts</button>
        </div>
        {tab === 'posts' ? (
          <>
            <ProfilePhotos key={photoKey} client={props.client} peer={me}
              emptyText="Post မရှိသေးဘူး။ Profile ဓာတ်ပုံတွေ ဒီမှာ ပြမယ်။" />
            <label className="btn-primary profile-add-post">
              {photoBusy ? 'တင်နေတယ်…' : 'Post ထည့်မယ်'}
              <input type="file" accept="image/*" hidden disabled={photoBusy}
                onChange={(e) => { void setPhoto(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </>
        ) : (
          <p className="muted profile-empty">Archived post မရှိသေးဘူး။ Story archive ကို Chat စာရင်းက Story အတန်းမှာ ကြည့်နိုင်တယ်။</p>
        )}
        {props.onContacts && (
          <button type="button" className="btn-secondary" onClick={props.onContacts}>အဆက်အသွယ်များ</button>
        )}
        <button type="button" className="btn-secondary" onClick={props.onSaved}>သိမ်းထားတဲ့ မက်ဆေ့ချ်များ</button>
        <p className="sheet-about">X Chat · Based on Telegram</p>
      </div>
    </div>
  )
}
