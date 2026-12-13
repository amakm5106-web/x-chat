import { useEffect, useMemo, useRef, useState } from 'react'
import { Avatar } from './avatar'
import { XsiteVerifiedBadge, isXsiteUsername } from './xsiterow'
import { IconBookmark, IconPlus } from './ui'
import { errorToBurmese, type Message, type Peer, type TgClient, type User } from './telegram'
import { SharedMediaSection } from './search'
import { AdminSection, stripBanned } from './admin'
import { AdminExtraSection } from './adminextra'
import { StatsSection } from './stats'
import { ChatNotifySection } from './notify'
import { AutoDeleteSection } from './extras'
import { AddContactSection, ContactManagePanel, PeerContactSection } from './contacts'
import type { ComposeAction } from './bottomnav'
import { contactPhone, rpcErrorText, toLatinDigits } from './authcore'

export type { ThemePref, AccentPref, WallpaperPref, FontSizePref, BubblePref, Appearance } from './appcore'
export { DEFAULT_APPEARANCE } from './appcore'
import type { AccentPref, Appearance, BubblePref, FontSizePref, ThemePref, WallpaperPref } from './appcore'
import { CONTACT_PAGE, prepareContacts, resolveMemberCount, windowList } from './appcore'
import { contactInitial, contactMatchesQuery, contactSections, usernameCheckFromError, windowForSection, type ContactSection, type UsernameCheckState } from './contactcore'
import { maskPhone, profileDirty, usernameError, type ProfileFields } from './settingscore'
import { ConfirmSheet } from './overlays'
import { rewriteTgLinksInText, xMeCopy, xMeDisplay } from './linkcore'
import { useBackLayer } from './backnav'
import { peerEditSavePlan, sharedMediaAllowed } from './sheetcore'
import { CommonGroups, ProfilePhotos, onlineLabel } from './profile'
const ACCENTS: [AccentPref, string, string][] = [
  ['graphite', 'မီးခိုးရင့်', '#55555b'], ['slate', 'မီးခိုးပြာ', '#5b7fa6'],
  ['sage', 'အစိမ်းဖျော့', '#6f8563'], ['clay', 'မြေနီ', '#a06a52'],
  ['plum', 'ခရမ်းဖျော့', '#7d6478'], ['teal', 'စိမ်းပြာ', '#4f7d7a'],
]
const WALLPAPERS: [WallpaperPref, string][] = [
  ['plain', 'ရိုးရိုး'], ['dots', 'အစက်များ'], ['lines', 'မျဉ်းစောင်း'],
  ['grid', 'ကွက်များ'], ['wash', 'အရောင်ဖျော့'],
]
const IconClose = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
)

/* ---------------- settings sections (used by settings.tsx) ---------------- */
export function ProfileEditSection(props: {
  client: TgClient; me: User
  onMeUpdated: (u: User) => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const [firstName, setFirstName] = useState(props.me.firstName ?? '')
  const [lastName, setLastName] = useState(props.me.lastName ?? '')
  const [bio, setBio] = useState('')
  const [orig, setOrig] = useState<ProfileFields | null>(null)
  const [bioState, setBioState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [showPhone, setShowPhone] = useState(false)
  const [birthday, setBirthday] = useState('')
  const [birthdayBusy, setBirthdayBusy] = useState(false)
  const birthdayBusyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const bioRunRef = useRef(0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const loadBio = () => {
    if (busyRef.current) return
    const run = ++bioRunRef.current
    setBioState('loading')
    props.client.getFullUser(props.me)
      .then((f) => {
        /* Overlapping retries / a load landing after unmount (or
           after a save) must not rewrite the baseline under the
           user's edits: only the latest run applies. */
        if (!mountedRef.current || bioRunRef.current !== run) return
        const loaded = f.bio ?? ''
        setBio(loaded)
        const bd = f.birthday
        if (bd) setBirthday(`${bd.year ?? 2000}-${String(bd.month).padStart(2, '0')}-${String(bd.day).padStart(2, '0')}`)
        setOrig({ firstName: props.me.firstName ?? '', lastName: props.me.lastName ?? '', bio: loaded })
        setBioState('ready')
      })
      .catch(() => {
        if (mountedRef.current && bioRunRef.current === run) setBioState('error')
      })
  }
  useEffect(loadBio, []) // eslint-disable-line react-hooks/exhaustive-deps
  const draft: ProfileFields = { firstName, lastName, bio }
  const dirty = orig !== null && profileDirty(orig, draft)
  const canSave = dirty && !busy && bioState === 'ready' && firstName.trim().length > 0
  const save = async () => {
    /* Synchronous latch + snapshot: canSave reads busy state, so a
       same-tick double tap saved twice, and edits typed while the
       save was in flight were marked as the saved baseline. */
    if (!canSave || busyRef.current) return
    const snap = { firstName: firstName.trim(), lastName: lastName.trim(), bio: bio.trim() }
    busyRef.current = true
    setBusy(true)
    try {
      const u = await props.client.updateProfile(snap)
      if (!mountedRef.current) return
      setOrig(snap)
      props.onMeUpdated(u)
      props.setNotice('Profile သိမ်းပြီးပြီ။')
    } catch (e) {
      if (mountedRef.current) props.setError(errorToBurmese(e))
    } finally {
      busyRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }
  return (<>
    <div className="profile-head">
      <Avatar client={props.client} peer={props.me} size={72} />
      <div className="profile-head-main">
        <strong>{props.me.displayName}</strong>
        {props.me.username && <div className="muted">@{props.me.username}</div>}
        {props.me.phoneNumber && (
          <div className="muted profile-phone">
            <span>{showPhone ? `+${props.me.phoneNumber}` : maskPhone(props.me.phoneNumber)}</span>
            <button type="button" className="profile-phone-toggle" aria-pressed={showPhone}
              onClick={() => setShowPhone(!showPhone)}>
              {showPhone ? 'ဖျက်မယ်' : 'ပြမယ်'}</button>
          </div>
        )}
      </div>
    </div>
    <label className="sheet-label">နာမည်
      <input className="sheet-input" value={firstName} autoComplete="given-name" disabled={busy}
        onChange={(e) => setFirstName(e.target.value)} /></label>
    {!firstName.trim() && <p className="field-error">နာမည် အလွတ်ထားလို့ မရဘူး။</p>}
    <label className="sheet-label">နာမည် နောက်ပိုင်း
      <input className="sheet-input" value={lastName} autoComplete="family-name" disabled={busy}
        onChange={(e) => setLastName(e.target.value)} /></label>
    <label className="sheet-label">Bio
      <input className="sheet-input" value={bio} disabled={busy || bioState !== 'ready'}
        placeholder={bioState === 'loading' ? 'တင်နေတယ်…' : bioState === 'error' ? 'တင်လို့ မရဘူး' : ''}
        onChange={(e) => setBio(e.target.value)} /></label>
    {bioState === 'error' && (<>
      <p className="field-error">Bio တင်လို့ မရသေးလို့ သိမ်းလို့ မရဘူး။ Bio ပျက်မသွားအောင် ပိတ်ထားတယ်။</p>
      <button type="button" className="btn-secondary" disabled={busy} onClick={loadBio}>Bio ပြန်တင်မယ်</button>
    </>)}
    <label className="sheet-label">မွေးနေ့
      <input type="date" className="sheet-input" value={birthday} disabled={busy || birthdayBusy}
        onChange={(e) => setBirthday(e.target.value)} /></label>
    <div className="chip-row">
      <button type="button" className="btn-secondary" disabled={!birthday || birthdayBusy}
        onClick={() => {
          if (birthdayBusyRef.current || !birthday) return
          const [y, m, d] = birthday.split('-').map(Number)
          if (!y || !m || !d) return
          birthdayBusyRef.current = true; setBirthdayBusy(true)
          props.client.call({ _: 'account.updateBirthday', birthday: { _: 'birthday', day: d, month: m, year: y } })
            .then(() => { if (mountedRef.current) props.setNotice('မွေးနေ့ သိမ်းပြီးပြီ။') })
            .catch((e) => { if (mountedRef.current) props.setError(errorToBurmese(e)) })
            .finally(() => { birthdayBusyRef.current = false; if (mountedRef.current) setBirthdayBusy(false) })
        }}>မွေးနေ့ သိမ်းမယ်</button>
      <button type="button" className="btn-ghost danger-text" disabled={birthdayBusy}
        onClick={() => {
          if (birthdayBusyRef.current) return
          birthdayBusyRef.current = true; setBirthdayBusy(true)
          props.client.call({ _: 'account.updateBirthday' })
            .then(() => { if (mountedRef.current) { setBirthday(''); props.setNotice('မွေးနေ့ ဖျက်ပြီးပြီ။') } })
            .catch((e) => { if (mountedRef.current) props.setError(errorToBurmese(e)) })
            .finally(() => { birthdayBusyRef.current = false; if (mountedRef.current) setBirthdayBusy(false) })
        }}>မွေးနေ့ ဖျက်မယ်</button>
    </div>
    <button type="button" className="btn-primary" disabled={!canSave} onClick={() => void save()}>
      {busy ? 'သိမ်းနေတယ်…'
        : bioState === 'loading' ? 'တင်နေတယ်…'
        : dirty ? 'Profile သိမ်းမယ်' : 'ပြောင်းလဲမှု မရှိသေးဘူး'}</button>
  </>)
}

export function AppearanceSection(props: {
  themePref: ThemePref; setThemePref: (t: ThemePref) => void
  appearance: Appearance; setAppearance: (a: Appearance) => void
}) {
  return (<>
    <p className="sheet-section">အသွင်အပြင်</p>
    <div className="segmented" role="group" aria-label="အလင်း အမှောင် ရွေးချယ်မှု">
      {([['auto', 'အလိုအလျောက်'], ['light', 'အလင်း'], ['dark', 'အမှောင်'], ['schedule', 'ညအချိန်']] as [ThemePref, string][]).map(([v, label]) => (
        <button key={v} type="button" aria-pressed={props.themePref === v} className={props.themePref === v ? 'active' : ''}
          onClick={() => props.setThemePref(v)}>{label}</button>
      ))}
    </div>
    {props.themePref === 'schedule' && (<>
      <div className="night-times">
        <label className="sheet-label">အမှောင် စတင်ချိန်
          <input type="time" className="sheet-input night-time" aria-label="အမှောင် စတင်ချိန်" value={props.appearance.nightStart}
            onChange={(e) => e.target.value && props.setAppearance({ ...props.appearance, nightStart: e.target.value })} /></label>
        <label className="sheet-label">အလင်း ပြန်စချိန်
          <input type="time" className="sheet-input night-time" aria-label="အလင်း ပြန်စချိန်" value={props.appearance.nightEnd}
            onChange={(e) => e.target.value && props.setAppearance({ ...props.appearance, nightEnd: e.target.value })} /></label>
      </div>
      <p className="sheet-note">သတ်မှတ်ထားတဲ့ အချိန်ရောက်ရင် အမှောင်၊ ပြန်စချိန်ရောက်ရင် အလင်း အလိုအလျောက် ပြောင်းပေးမယ်။</p>
    </>)}
    <p className="appearance-label">အဓိက အရောင်</p>
    <div className="accent-row" role="radiogroup" aria-label="အဓိက အရောင်">
      {ACCENTS.map(([v, label, swatch]) => (
        <button key={v} type="button" role="radio" aria-checked={props.appearance.accent === v}
          aria-label={label} title={label}
          className={`accent-swatch ${props.appearance.accent === v ? 'active' : ''}`}
          style={{ background: swatch }}
          onClick={() => props.setAppearance({ ...props.appearance, accent: v, accentChosen: true })}>
          {props.appearance.accent === v && (
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
          )}
        </button>
      ))}
    </div>
    <p className="appearance-label">Chat နောက်ခံ ပုံစံ</p>
    <div className="chip-row" role="radiogroup" aria-label="Chat နောက်ခံ ပုံစံ">
      {WALLPAPERS.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={props.appearance.wallpaper === v}
          className={props.appearance.wallpaper === v ? 'active' : ''}
          onClick={() => props.setAppearance({ ...props.appearance, wallpaper: v })}>{label}</button>
      ))}
    </div>
    <p className="appearance-label">စာလုံး အရွယ်အစား</p>
    <div className="segmented" role="group" aria-label="စာလုံး အရွယ်အစား">
      {([['small', 'သေး'], ['normal', 'ပုံမှန်'], ['large', 'ကြီး']] as [FontSizePref, string][]).map(([v, label]) => (
        <button key={v} type="button" aria-pressed={props.appearance.fontSize === v} className={props.appearance.fontSize === v ? 'active' : ''}
          onClick={() => props.setAppearance({ ...props.appearance, fontSize: v })}>{label}</button>
      ))}
    </div>
    <p className="appearance-label">Message bubble ပုံစံ</p>
    <div className="segmented" role="group" aria-label="Message bubble ပုံစံ">
      {([['round', 'အဝိုင်း'], ['normal', 'ပုံမှန်'], ['sharp', 'ထောင့်တုံး']] as [BubblePref, string][]).map(([v, label]) => (
        <button key={v} type="button" aria-pressed={props.appearance.bubble === v} className={props.appearance.bubble === v ? 'active' : ''}
          onClick={() => props.setAppearance({ ...props.appearance, bubble: v })}>{label}</button>
      ))}
    </div>
    <div className="appearance-preview" aria-hidden="true">
      <div className="msg-row in"><div className="msg-bubble"><div className="msg-text">မင်္ဂလာပါ၊ နေကောင်းလား</div></div></div>
      <div className="msg-row out"><div className="msg-bubble"><div className="msg-text">နေကောင်းပါတယ်၊ ကျေးဇူးပါ</div></div></div>
    </div>
  </>)
}

export function FullscreenSection(props: {
  autoFullscreen: boolean; setAutoFullscreen: (v: boolean) => void
  isFullscreen: boolean; canFullscreen: boolean; toggleFullscreen: () => void
  canInstall: boolean; onInstall: () => void; showIosInstallHint: boolean
}) {
  return (<>
    <p className="sheet-section">အပြည့်မျက်နှာပြင်</p>
    <label className="toggle-row">
      <span className="toggle-main">
        <strong>အလိုအလျောက် အပြည့်မျက်နှာပြင်</strong>
        <span>App ထဲ ဝင်ပြီး ပထမဆုံး နှိပ်လိုက်တာနဲ့ အပြည့်မျက်နှာပြင် ဖြစ်သွားမယ်</span>
      </span>
      <input type="checkbox" className="toggle-input" checked={props.autoFullscreen}
        onChange={(e) => props.setAutoFullscreen(e.target.checked)} />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
    {props.canFullscreen && (
      <button type="button" className="btn-secondary" onClick={props.toggleFullscreen}>
        {props.isFullscreen ? 'အပြည့်မျက်နှာပြင် ထွက်မယ်' : 'အခု အပြည့်မျက်နှာပြင် ဝင်မယ်'}
      </button>
    )}
    {props.canInstall && (
      <button type="button" className="btn-primary" onClick={props.onInstall}>
        App အဖြစ် ထည့်မယ် — ဖွင့်တာနဲ့ အပြည့်မျက်နှာပြင်</button>
    )}
    {props.showIosInstallHint && (
      <p className="sheet-note">
        iPhone/iPad မှာ App အဖြစ် ထည့်ချင်ရင် Safari အောက်က Share ခလုတ်ကို နှိပ်ပြီး
        "Add to Home Screen" ကို ရွေးပါ။ အဲဒီ icon ကနေ ဖွင့်ရင် အပြည့်မျက်နှာပြင်နဲ့ ပွင့်မယ်။
      </p>
    )}
  </>)
}

/* ---------------- new chat / contacts / group ---------------- */
export function NewChatSheet(props: {
  client: TgClient; me: User | null; onClose: () => void; onOpen: (p: Peer) => void
  setError: (s: string | null) => void; setNotice: (s: string | null) => void; onCreated: () => void
  resetSignal?: number
  /* Which section the + menu / Settings / Profile asked for. 'all'
     keeps the old everything-in-one sheet (Settings grid entry);
     a specific mode shows just that flow instead of making the
     user scroll past channel + group forms to reach contacts. */
  mode?: ComposeAction | 'all'
}) {
  const mode = props.mode ?? 'all'
  const sheetTitle = mode === 'channel' ? 'Channel အသစ်'
    : mode === 'group' ? 'Group အသစ်'
    : mode === 'add-contact' ? 'အဆက်အသွယ် ထည့်မယ်'
    : mode === 'contacts' ? 'အဆက်အသွယ်များ'
    : 'Chat အသစ်'
  const [contacts, setContacts] = useState<User[] | null>(null)
  const [contactsError, setContactsError] = useState(false)
  const contactsRunRef = useRef(0)
  const [manageContactId, setManageContactId] = useState<number | null>(null)
  const [contactQuery, setContactQuery] = useState('')
  const [contactVisible, setContactVisible] = useState(CONTACT_PAGE)
  const contactSentinelRef = useRef<HTMLDivElement | null>(null)
  const [username, setUsername] = useState('')
  const [groupTitle, setGroupTitle] = useState('')
  const [groupMembers, setGroupMembers] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  // Synchronous latches: state-only busy let a same-tick double tap
  // create two groups/channels before the disabled state rendered.
  const busyRef = useRef(false)
  /* create channel */
  const [chTitle, setChTitle] = useState('')
  const [chDesc, setChDesc] = useState('')
  const [chPhoto, setChPhoto] = useState<File | null>(null)
  const [chPublic, setChPublic] = useState(false)
  const [chUsername, setChUsername] = useState('')
  const [chNameState, setChNameState] = useState<UsernameCheckState>('idle')
  const [chBusy, setChBusy] = useState(false)
  const chBusyRef = useRef(false)
  const [chError, setChError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ peer: Peer; link: string | null; warning: string | null } | null>(null)
  const chPhotoUrl = useMemo(() => (chPhoto ? URL.createObjectURL(chPhoto) : null), [chPhoto])
  useEffect(() => () => { if (chPhotoUrl) URL.revokeObjectURL(chPhotoUrl) }, [chPhotoUrl])
  const nameCheckRef = useRef(0)
  /* Closing (backdrop/X/Back) or opening a contact while a group/
     channel/open-by-username request is in flight lost the created
     channel's link screen (inviting a duplicate create) or let the
     late onOpen hijack the chat the user had just opened. Lock the
     sheet while either request runs, like peer info. */
  const anyBusy = busy || chBusy
  useBackLayer('newchat:busy', 86, anyBusy, () => { /* locked while busy */ })
  const tryClose = () => { if (!busyRef.current && !chBusyRef.current) props.onClose() }
  const tryOpen = (peer: Peer) => { if (!busyRef.current && !chBusyRef.current) props.onOpen(peer) }

  const cleanUsername = (v: string) => v.trim().replace(/^@/, '').toLowerCase()
  const usernameValid = (v: string) => /^[a-z][a-z0-9_]{4,31}$/.test(v) && !v.endsWith('_')
  useEffect(() => {
    const name = cleanUsername(chUsername)
    // Bump the run counter on every early exit too: an in-flight probe
    // for the previous name must not overwrite idle/invalid with its
    // stale taken/free verdict.
    if (!chPublic || !name) { nameCheckRef.current++; setChNameState('idle'); return }
    if (!usernameValid(name)) { nameCheckRef.current++; setChNameState('invalid'); return }
    setChNameState('checking')
    const run = ++nameCheckRef.current
    const t = setTimeout(() => {
      props.client.getPeer(name)
        .then(() => { if (nameCheckRef.current === run) setChNameState('taken') })
        .catch((e) => {
          if (nameCheckRef.current === run) {
            setChNameState(usernameCheckFromError(rpcErrorText(e)))
          }
        })
    }, 650)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chUsername, chPublic])

  const createChannel = async () => {
    if (chBusyRef.current) return
    // Snapshot everything the multi-step create reads: editing the
    // form mid-create used to change the photo/username/public choice
    // applied to the already-created channel.
    const title = chTitle.trim()
    const name = cleanUsername(chUsername)
    const isPublic = chPublic
    const photo = chPhoto
    const desc = chDesc.trim()
    if (!title) { setChError('Channel နာမည် ထည့်ပေးပါ။'); return }
    if (isPublic && !usernameValid(name)) {
      setChError('Username ပုံစံ မမှန်ဘူး။ အင်္ဂလိပ်စာလုံးနဲ့ စပြီး ၅ လုံးကနေ ၃၂ လုံးအထိ၊ စာလုံး/ဂဏန်း/underscore ပဲ ရမယ်။')
      return
    }
    chBusyRef.current = true
    setChBusy(true); setChError(null)
    try {
      const peer = await props.client.createChannel({ title, description: desc || undefined })
      let warning: string | null = null
      let link: string | null = null
      if (photo) {
        try { await props.client.setChatPhoto({ chatId: peer, type: 'photo', media: photo }) }
        catch { warning = 'Channel ဖန်တီးပြီးပြီ၊ ဒါပေမဲ့ ဓာတ်ပုံ တင်လို့မရခဲ့ဘူး။ နောက်မှ ပြန်တင်လို့ရတယ်။' }
      }
      if (isPublic) {
        try {
          await props.client.setChatUsername(peer, name)
          link = `https://t.me/${name}`
        } catch (e) {
          warning = `Channel ဖန်တီးပြီးပြီ၊ ဒါပေမဲ့ username သတ်မှတ်လို့မရခဲ့ဘူး — ${errorToBurmese(e)} အောက်မှာ တခြား username နဲ့ ထပ်စမ်းလို့ရတယ်။`
        }
      }
      if (!link) {
        try { link = (await props.client.getPrimaryInviteLink(peer)).link } catch { /* link optional */ }
      }
      props.onCreated()
      setCreated({ peer, link, warning })
    } catch (e) {
      setChError(errorToBurmese(e))
    } finally { chBusyRef.current = false; setChBusy(false) }
  }
  const retryUsername = async () => {
    if (!created || chBusyRef.current) return
    const name = cleanUsername(chUsername)
    if (!usernameValid(name)) { setChError('Username ပုံစံ မမှန်ဘူး။ ၅ လုံးကနေ ၃၂ လုံးအထိ ဖြစ်ရမယ်။'); return }
    chBusyRef.current = true
    setChBusy(true); setChError(null)
    try {
      await props.client.setChatUsername(created.peer, name)
      setCreated({ ...created, link: `https://t.me/${name}`, warning: null })
      props.onCreated()
    } catch (e) { setChError(errorToBurmese(e)) } finally { chBusyRef.current = false; setChBusy(false) }
  }
  const copyLink = async (link: string) => {
    try { await navigator.clipboard.writeText(xMeCopy(link)); props.setNotice('လင့်ခ် ကူးထားပြီ။') }
    catch { props.setError('လင့်ခ် ကူးလို့မရဘူး။ စာသားကို ဖိပြီး ကူးပါ။') }
  }
  const reloadContacts = () => {
    const run = ++contactsRunRef.current
    props.client.getContacts().then((list) => {
      if (contactsRunRef.current !== run) return
      setContacts(list); setContactsError(false)
      // A deleted/removed contact must not stay counted as a group
      // member the create call then silently drops.
      setGroupMembers((prev) => {
        const ids = new Set(list.map((c) => c.id))
        const next = new Set([...prev].filter((id) => ids.has(id)))
        return next.size === prev.size ? prev : next
      })
      // Same for the open manage panel: a contact deleted elsewhere
      // left its id armed, so re-adding that person later popped the
      // edit panel open unasked.
      setManageContactId((prev) => (
        prev !== null && list.some((c) => c.id === prev) ? prev : null
      ))
    }).catch(() => {
      // Failure is not an empty address book: keep any shown rows and
      // offer retry instead of painting 'no contacts'.
      if (contactsRunRef.current === run) setContactsError(true)
    })
  }
  useEffect(() => {
    reloadContacts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const openByUsername = async () => {
    const raw = username.trim()
    if (!raw || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const phone = contactPhone(raw)
      if (phone && /^[+\d\s\-()]+$/.test(toLatinDigits(raw))) {
        const input = await props.client.resolvePhoneNumber(phone)
        const peer = await props.client.getPeer(input as never)
        props.onOpen(peer)
      } else {
        const peer = await props.client.getPeer(raw.replace(/^@/, ''))
        props.onOpen(peer)
      }
    } catch { props.setError('ရှာမတွေ့ဘူး။ username (သို့) ဖုန်းနံပါတ် ပြန်စစ်ပါ။') } finally { busyRef.current = false; setBusy(false) }
  }
  const createGroup = async () => {
    if (busyRef.current || !groupTitle.trim() || groupMembers.size === 0) return
    const members = (contacts ?? []).filter((c) => groupMembers.has(c.id))
    if (members.length === 0) {
      props.setError('ရွေးထားတဲ့ အဆက်အသွယ်တွေ မရှိတော့ဘူး။ ပြန်ရွေးပါ။')
      return
    }
    const title = groupTitle.trim()
    busyRef.current = true
    setBusy(true)
    try {
      const res = await props.client.createGroup({ title, users: members })
      props.onCreated()
      props.onOpen(res.chat)
    } catch (e) { props.setError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }
  const filteredContacts = useMemo(() => {
    if (!contacts) return null
    const base = prepareContacts(contacts)
    if (!contactQuery.trim()) return base
    return base.filter((c) => contactMatchesQuery(c, contactQuery))
  }, [contacts, contactQuery])
  const contactWindow = windowList(filteredContacts ?? [], contactVisible)
  useEffect(() => {
    const el = contactSentinelRef.current
    if (!el || !contactWindow.hasMore) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setContactVisible((n) => n + CONTACT_PAGE)
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [contactWindow.hasMore, contactVisible])
  /* A-Z index rail (bug #31): sections over the full sorted list; a rail
     tap grows the render window to that section, then scrolls its
     sticky header to the top of the list scroller. Hidden while
     searching (results are short, jumps meaningless). */
  const sections = useMemo(
    () => contactSections(filteredContacts ?? []),
    [filteredContacts],
  )
  const showIndex = !contactQuery.trim() && sections.length >= 3
    && (filteredContacts?.length ?? 0) > CONTACT_PAGE
  const showSectionHeads = (filteredContacts?.length ?? 0) > 20 && sections.length >= 2
  const contactListRef = useRef<HTMLDivElement | null>(null)
  // Re-tapping the active Contacts tab clears the search and scrolls
  // back to the top (group/channel drafts below are kept).
  const firstResetRef = useRef(true)
  useEffect(() => {
    if (firstResetRef.current) { firstResetRef.current = false; return }
    setContactQuery(''); setContactVisible(CONTACT_PAGE)
    contactListRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [props.resetSignal])
  const pendingSectionRef = useRef<string | null>(null)
  const scrollToSection = (letter: string) => {
    const list = contactListRef.current
    if (!list) return false
    const head = [...list.querySelectorAll<HTMLElement>('[data-contact-section]')]
      .find((el) => el.dataset.contactSection === letter)
    if (!head) return false
    const top = list.scrollTop + head.getBoundingClientRect().top
      - list.getBoundingClientRect().top
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' })
    return true
  }
  const jumpToSection = (section: ContactSection) => {
    pendingSectionRef.current = section.letter
    setContactVisible((n) => windowForSection(
      section, n, CONTACT_PAGE, filteredContacts?.length ?? 0,
    ))
    // Already-rendered section: window size may not change, so no
    // effect fires — scroll on the next frame either way.
    requestAnimationFrame(() => {
      if (pendingSectionRef.current === section.letter
        && scrollToSection(section.letter)) {
        pendingSectionRef.current = null
      }
    })
  }
  useEffect(() => {
    const letter = pendingSectionRef.current
    if (!letter) return
    requestAnimationFrame(() => {
      if (scrollToSection(letter)) pendingSectionRef.current = null
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactVisible])
  return (
    <div className="sheet-backdrop tab-sheet" onClick={tryClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>{sheetTitle}</strong>
          <button type="button" className="clear-btn" onClick={tryClose} disabled={anyBusy} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {(mode === 'all' || mode === 'chat') && props.me && (
          <button type="button" className="dialog-row" disabled={anyBusy} onClick={() => tryOpen(props.me!)}>
            <span className="avatar avatar-initials saved-avatar" style={{ width: 42, height: 42 }}><IconBookmark /></span>
            <span className="dialog-main"><span className="dialog-name">သိမ်းထားတဲ့ မက်ဆေ့ချ်များ</span></span>
          </button>
        )}
        {(mode === 'all' || mode === 'chat') && (
        <div className="inline-form">
          <input className="sheet-input" value={username} disabled={busy}
            autoFocus={mode === 'chat'}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void openByUsername() }}
            placeholder="@username (သို့) ဖုန်းနံပါတ် ဖြင့် ရှာမယ်" aria-label="username" />
          <button type="button" className="btn-secondary inline-btn" disabled={busy} onClick={() => void openByUsername()}>ဖွင့်မယ်</button>
        </div>
        )}
        {(mode === 'all' || mode === 'channel') && (<>
        {mode === 'all' && <p className="sheet-section">Channel အသစ် ဖန်တီးမယ်</p>}
        {created ? (
          <div className="channel-created">
            <p className="channel-created-title">Channel ဖန်တီးပြီးပြီ</p>
            <p className="sheet-note">{created.peer.displayName}</p>
            {created.warning && <p className="field-error">{created.warning}</p>}
            {chError && <p className="field-error">{chError}</p>}
            {created.warning && chPublic && (
              <div className="inline-form">
                <input className="sheet-input" value={chUsername} disabled={chBusy} onChange={(e) => setChUsername(e.target.value)}
                  placeholder="username အသစ်" aria-label="username အသစ်" autoCapitalize="none" autoCorrect="off" />
                <button type="button" className="btn-secondary inline-btn" disabled={chBusy}
                  onClick={() => void retryUsername()}>ထပ်စမ်းမယ်</button>
              </div>
            )}
            {created.link && (
              <div className="invite-link-row">
                <span className="invite-link-text">{xMeDisplay(created.link)}</span>
                <button type="button" className="btn-secondary inline-btn" onClick={() => void copyLink(created.link!)}>ကူးမယ်</button>
              </div>
            )}
            <button type="button" className="btn-primary" disabled={anyBusy} onClick={() => tryOpen(created.peer)}>
              Channel ဖွင့်ပြီး စတင်မယ်</button>
          </div>
        ) : (
          <>
            <input className="sheet-input" value={chTitle} disabled={chBusy} autoFocus={mode === 'channel'} onChange={(e) => setChTitle(e.target.value)}
              placeholder="Channel နာမည်" aria-label="Channel နာမည်" maxLength={128} />
            <input className="sheet-input" value={chDesc} disabled={chBusy} onChange={(e) => setChDesc(e.target.value)}
              placeholder="ဖော်ပြချက် (မထည့်လည်းရ)" aria-label="Channel ဖော်ပြချက်" maxLength={255} />
            <div className="channel-photo-row">
              {chPhotoUrl
                ? <img className="channel-photo-preview" src={chPhotoUrl} alt="" />
                : <span className="channel-photo-placeholder" aria-hidden="true"><IconPlus /></span>}
              <label className="btn-secondary channel-photo-btn">
                {chPhoto ? 'ဓာတ်ပုံ ပြောင်းမယ်' : 'ဓာတ်ပုံ ရွေးမယ်'}
                <input type="file" accept="image/*" hidden disabled={chBusy}
                  onChange={(e) => { setChPhoto(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              {chPhoto && (
                <button type="button" className="btn-ghost" disabled={chBusy} onClick={() => setChPhoto(null)}>ဖြုတ်မယ်</button>
              )}
            </div>
            <div className="segmented" role="group" aria-label="Channel အမျိုးအစား">
              <button type="button" className={!chPublic ? 'active' : ''} aria-pressed={!chPublic} disabled={chBusy} onClick={() => setChPublic(false)}>သီးသန့်</button>
              <button type="button" className={chPublic ? 'active' : ''} aria-pressed={chPublic} disabled={chBusy} onClick={() => setChPublic(true)}>အများသုံး</button>
            </div>
            <p className="sheet-note">
              {chPublic
                ? 'ဘယ်သူမဆို username နဲ့ ရှာပြီး ဝင်လို့ရမယ်။'
                : 'ဖိတ်ခေါ်လင့်ခ် ရတဲ့သူပဲ ဝင်လို့ရမယ်။ ဖန်တီးပြီးရင် လင့်ခ် ပြပေးမယ်။'}
            </p>
            {chPublic && (
              <>
                <div className="username-field">
                  <span className="username-prefix">x.me/</span>
                  <input className="sheet-input username-input" value={chUsername} disabled={chBusy}
                    onChange={(e) => setChUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                    placeholder="username" aria-label="Channel username"
                    autoCapitalize="none" autoCorrect="off" maxLength={32} />
                </div>
                <p className={`username-state state-${chNameState}`} aria-live="polite">
                  {chNameState === 'checking' && 'ရနိုင်မရ စစ်နေတယ်…'}
                  {chNameState === 'free' && 'ဒီ username ရနိုင်ခြေ ရှိတယ်'}
                  {chNameState === 'taken' && 'ဒီ username ကို သုံးထားပြီးပြီ'}
                  {chNameState === 'invalid' && 'အင်္ဂလိပ်စာလုံးနဲ့ စပြီး ၅–၃၂ လုံး၊ စာလုံး/ဂဏန်း/underscore ပဲ ရမယ်'}
                  {chNameState === 'idle' && 'Username ထည့်ပါ'}
                  {chNameState === 'unknown' && 'အခုချိန် စစ်လို့မရသေးဘူး — ဖန်တီးချိန်မှာ သိရမယ်'}
                </p>
              </>
            )}
            {chError && <p className="field-error">{chError}</p>}
            <button type="button" className="btn-primary"
              disabled={chBusy || !chTitle.trim() || (chPublic && (chNameState === 'taken' || chNameState === 'invalid' || chNameState === 'checking'))}
              onClick={() => void createChannel()}>
              {chBusy ? 'ဖန်တီးနေတယ်…' : 'Channel ဖန်တီးမယ်'}</button>
          </>
        )}
        </>)}
        {(mode === 'all' || mode === 'group') && (<>
        {mode === 'all' && <p className="sheet-section">Group အသစ်</p>}
        <input className="sheet-input" value={groupTitle} disabled={busy} maxLength={128} autoFocus={mode === 'group'} onChange={(e) => setGroupTitle(e.target.value)}
          placeholder="Group နာမည်" aria-label="Group နာမည်" />
        <p className="sheet-note">အောက်က အဆက်အသွယ်တွေထဲက ထည့်ချင်သူကို ရွေးပြီး Group ဖန်တီးပါ။</p>
        <button type="button" className="btn-primary" disabled={busy || !groupTitle.trim() || groupMembers.size === 0}
          onClick={() => void createGroup()}>Group ဖန်တီးမယ် ({groupMembers.size} ယောက်)</button>
        </>)}
        {mode !== 'channel' && (<>
        <p className="sheet-section">{mode === 'group' ? 'အဖွဲ့ဝင် ရွေးမယ်' : 'အဆက်အသွယ်များ'}{filteredContacts ? ` (${filteredContacts.length})` : ''}</p>
        {mode !== 'group' && (
          <AddContactSection client={props.client} autoOpen={mode === 'add-contact'}
            setError={props.setError} setNotice={props.setNotice}
            onAdded={reloadContacts} />
        )}
        <input className="sheet-input" value={contactQuery} onChange={(e) => { setContactQuery(e.target.value); setContactVisible(CONTACT_PAGE); if (contactListRef.current) contactListRef.current.scrollTop = 0 }}
          placeholder="နာမည် / @username / ဖုန်းနံပါတ် ရှာမယ်" aria-label="အဆက်အသွယ် ရှာမယ်"
          autoCapitalize="none" autoCorrect="off" />
        <div className={`contacts-wrap${showIndex ? ' has-index' : ''}`}>
        <div className="sheet-list" ref={contactListRef}>
          {contacts === null && !contactsError && <p className="list-status">တင်နေတယ်…</p>}
          {contactsError && (
            <div className="list-status">
              <p>အဆက်အသွယ်တွေ တင်လို့မရဘူး။</p>
              <button type="button" className="btn-secondary" onClick={reloadContacts}>ပြန်စမ်းမယ်</button>
            </div>
          )}
          {filteredContacts?.length === 0 && !contactsError && (
            <p className="list-status">{contactQuery.trim() ? 'ရှာမတွေ့ဘူး' : 'အဆက်အသွယ် မရှိသေးဘူး'}</p>
          )}
          {contactWindow.visible.map((c, idx) => {
            const letter = contactInitial(c.displayName)
            const prev = contactWindow.visible[idx - 1]
            const head = showSectionHeads
              && (!prev || contactInitial(prev.displayName) !== letter)
            return (
            <div key={c.id}>
            {head && (
              <div className="contact-section-head" data-contact-section={letter}
                role="separator" aria-label={`${letter} နဲ့ စတဲ့ အဆက်အသွယ်များ`}>
                {letter}
              </div>
            )}
            <div className="dialog-row contact-row">
              <button type="button" className="contact-main" disabled={anyBusy} onClick={() => tryOpen(c)}>
                <Avatar client={props.client} peer={c} size={42} />
                <span className="dialog-main">
                  <span className="dialog-name">{c.displayName}</span>
                  {c.username && <span className="dialog-preview">@{c.username}</span>}
                </span>
              </button>
              {mode !== 'group' && (
              <button type="button" className="contact-manage-btn" disabled={anyBusy}
                aria-expanded={manageContactId === c.id}
                aria-label={`${c.displayName} အဆက်အသွယ် ပြင်မယ်`}
                onClick={() => setManageContactId(manageContactId === c.id ? null : c.id)}>
                ပြင်/ဖျက်
              </button>
              )}
              {(mode === 'all' || mode === 'group') && (
              <label className="member-check">
                <input type="checkbox" checked={groupMembers.has(c.id)} disabled={busy}
                  onChange={(e) => setGroupMembers((prev) => {
                    const next = new Set(prev)
                    if (e.target.checked) next.add(c.id); else next.delete(c.id)
                    return next
                  })} />
                <span>အုပ်စု</span>
              </label>
              )}
            </div>
            {manageContactId === c.id && (
              <ContactManagePanel client={props.client} contact={c}
                setError={props.setError} setNotice={props.setNotice}
                onChanged={reloadContacts}
                onClose={() => setManageContactId(null)} />
            )}
            </div>
            )
          })}
          {contactWindow.hasMore && (
            <div ref={contactSentinelRef} className="contacts-more">
              <button type="button" className="btn-secondary"
                onClick={() => setContactVisible((n) => n + CONTACT_PAGE)}>
                နောက်ထပ် ပြမယ် (ကျန် {contactWindow.remaining})
              </button>
            </div>
          )}
        </div>
        {showIndex && (
          <nav className="contacts-index" aria-label="အက္ခရာ အညွှန်း">
            {sections.map((s) => (
              <button key={s.letter} type="button"
                aria-label={`${s.letter} နဲ့ စတဲ့ အဆက်အသွယ်များသို့ သွားမယ် (${s.count} ယောက်)`}
                onClick={() => jumpToSection(s)}>
                {s.letter}
              </button>
            ))}
          </nav>
        )}
        </div>
        </>)}
      </div>
    </div>
  )
}

/* ---------------- peer info ---------------- */
export function PeerInfoSheet(props: {
  client: TgClient; peer: Peer; onClose: () => void; accountId?: number | null
  muted?: boolean; onMuteChange?: (muted: boolean) => void
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
  onJump?: (m: Message) => void
  onMessage?: (p: Peer) => void; onOpenPeer?: (p: Peer) => void; isSelf?: boolean
  onCall?: (p: Peer, video: boolean) => void
}) {
  const [bio, setBio] = useState('')
  const [members, setMembers] = useState<number | null>(null)
  const [online, setOnline] = useState(0)
  const [busy, setBusy] = useState(false)
  const [editTitle, setEditTitle] = useState(props.peer.displayName)
  const [editBio, setEditBio] = useState('')
  const [editUsername, setEditUsername] = useState(props.peer.username ?? '')
  const [editPhoto, setEditPhoto] = useState<File | null>(null)
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [slowmode, setSlowmode] = useState<number | null>(null)
  // Fresh default permissions from the full-chat fetch (undefined =
  // not landed yet); AdminSection seeds from the possibly-stale
  // dialog-row peer and adopts this until edited there.
  const [fullPerms, setFullPerms] = useState<ReturnType<typeof stripBanned> | null | undefined>(undefined)
  const [fullState, setFullState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [ttl, setTtl] = useState<number | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [confirmClearName, setConfirmClearName] = useState(false)
  const [showPhone, setShowPhone] = useState(false)
  const [birthday, setBirthday] = useState('')
  const [birthdayBusy, setBirthdayBusy] = useState(false)
  const birthdayBusyRef = useRef(false)
  const [confirmBlock, setConfirmBlock] = useState(false)
  // null = not loaded yet. This used to start false and never load the
  // server state, so an already-blocked user showed "Block လုပ်မယ်"
  // again and there was no unblock path from their profile.
  const [blocked, setBlocked] = useState<boolean | null>(null)
  const [confirmReport, setConfirmReport] = useState(false)
  // Baselines of what the server already has, updated after each saved
  // step so a partial-failure retry does not re-send finished steps.
  const [savedTitle, setSavedTitle] = useState(props.peer.displayName)
  const [savedUsername, setSavedUsername] = useState(props.peer.username ?? '')
  const bioDirtyRef = useRef(false)
  const mountedRef = useRef(true)
  const loadRunRef = useRef(0)
  const busyRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false; loadRunRef.current += 1 }
  }, [])
  // busyRef latches synchronously so a double-tap cannot start two
  // overlapping saves/joins before the busy state renders.
  const setBusyBoth = (v: boolean) => {
    busyRef.current = v
    if (mountedRef.current) setBusy(v)
  }
  const peer = props.peer
  const canEdit = peer.type === 'chat' && (peer.isCreator || peer.isAdmin)
  const nonMember = peer.type === 'chat' && !peer.isMember
  const loadFull = () => {
    // A retry landing mid-save rewrote the bio baseline under the
    // running save; the retry button is disabled while busy and this
    // guard covers any other caller. Latest run wins.
    if (busyRef.current) return
    const run = ++loadRunRef.current
    const current = () => mountedRef.current && loadRunRef.current === run
    setFullState('loading')
    const done = (f: { bio?: string | null; ttlPeriod?: number | null; isBlocked?: boolean }) => {
      if (!current()) return
      setBio(f.bio ?? '')
      // A late load must not wipe a description typed while waiting.
      if (!bioDirtyRef.current) setEditBio(f.bio ?? '')
      setTtl(f.ttlPeriod ?? 0)
      if (typeof f.isBlocked === 'boolean') setBlocked(f.isBlocked)
      setFullState('ready')
    }
    const fail = () => {
      if (!current()) return
      // A failed reload must not keep showing the previous load's
      // counts/bio as if they were current.
      setBio(''); setMembers(null); setOnline(0); setSlowmode(null); setBlocked(null)
      setFullPerms(undefined)
      setFullState('error')
    }
    if (peer.type === 'user') {
      props.client.getFullUser(peer).then(done).catch(fail)
    } else {
      props.client.getFullChat(peer).then((f) => {
        if (!current()) return
        done(f)
        setMembers(resolveMemberCount(f.membersCount, peer.membersCount))
        setOnline(f.onlineCount); setSlowmode(f.slowmodeSeconds)
        setFullPerms(f.defaultPermissions ? stripBanned(f.defaultPermissions.raw) : null)
      }).catch(fail)
    }
  }
  useEffect(loadFull, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Confirm layer steps aside while busy; the busy layer (86, above
  // the confirm 85 and App's sheet layer 45) locks Back mid-request
  // so a late onClose cannot close a different sheet opened after.
  useBackLayer('peerinfo:confirm', 85,
    (confirmLeave || confirmClearName || confirmBlock || confirmReport) && !busy,
    () => { setConfirmLeave(false); setConfirmClearName(false); setConfirmBlock(false); setConfirmReport(false) })
  useBackLayer('peerinfo:busy', 86, busy, () => { /* locked while busy */ })
  // Preview URL once per picked file, revoked on change/unmount (was a
  // fresh createObjectURL every render, leaking on each keystroke).
  const editPhotoUrl = useMemo(
    () => (editPhoto ? URL.createObjectURL(editPhoto) : null), [editPhoto])
  useEffect(() => () => { if (editPhotoUrl) URL.revokeObjectURL(editPhotoUrl) }, [editPhotoUrl])
  const nameError = usernameError(editUsername)
  const copyLink = async (link: string) => {
    setInviteLink(link)
    try {
      await navigator.clipboard.writeText(xMeCopy(link))
      if (mountedRef.current) props.setNotice('လင့်ခ် ကူးထားပြီ။')
    } catch {
      if (mountedRef.current) props.setError('လင့်ခ် ကူးလို့ မရဘူး။ အောက်က လင့်ခ်ကို ဖိပြီး ကူးပါ။')
    }
  }
  const saveEdits = async () => {
    if (busyRef.current) return
    // Snapshot everything at save start: the steps must not read live
    // edit state across awaits (inputs are also disabled while busy).
    const snap = {
      title: editTitle.trim(), description: editBio.trim(),
      username: editUsername.trim().replace(/^@/, '').toLowerCase(),
      photo: editPhoto,
    }
    const plan = peerEditSavePlan({
      ...snap, hasPhoto: snap.photo !== null,
      savedTitle, savedDescription: bio, savedUsername, fullState,
    })
    setBusyBoth(true)
    try {
      if (plan.title) {
        await props.client.setChatTitle(peer, snap.title)
        if (mountedRef.current) setSavedTitle(snap.title)
      }
      if (plan.description) {
        await props.client.setChatDescription(peer, snap.description)
        if (mountedRef.current) { setBio(snap.description); bioDirtyRef.current = false }
      }
      if (plan.username) {
        await props.client.setChatUsername(peer, snap.username || null)
        if (mountedRef.current) setSavedUsername(snap.username)
      }
      if (plan.photo && snap.photo) {
        await props.client.setChatPhoto({ chatId: peer, type: 'photo', media: snap.photo })
        if (mountedRef.current) setEditPhoto((cur) => (cur === snap.photo ? null : cur))
      }
      // onClose is an unconditional setSheet(null) in App: firing it
      // after unmount could close a different sheet opened since.
      if (mountedRef.current) { props.setNotice('သိမ်းပြီးပြီ။'); props.onClose() }
    } catch (e) {
      if (mountedRef.current) props.setError(errorToBurmese(e))
    } finally { setBusyBoth(false) }
  }
  const joinLeave = async (join: boolean) => {
    if (busyRef.current) return
    setBusyBoth(true)
    try {
      if (join) await props.client.joinChat(peer)
      else await props.client.leaveChat(peer)
      if (mountedRef.current) {
        props.setNotice(join ? 'ဝင်ပြီးပြီ။' : 'ထွက်ပြီးပြီ။')
        props.onClose()
      }
    } catch (e) {
      if (mountedRef.current) props.setError(errorToBurmese(e))
    } finally { setBusyBoth(false) }
  }
  const tryClose = () => { if (!busyRef.current) props.onClose() }
  return (
    <div className="sheet-backdrop" onClick={tryClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>အချက်အလက်</strong>
          <button type="button" className="clear-btn" onClick={tryClose} disabled={busy} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <div className="profile-head">
          <Avatar client={props.client} peer={peer} size={88} />
          <div>
            <strong className="peer-info-name"><span>{peer.displayName}</span>{isXsiteUsername(peer.username) && <XsiteVerifiedBadge />}</strong>
            {peer.type === 'user' && <div className="muted">{onlineLabel(peer)}</div>}
            {peer.username && <div className="muted">@{peer.username}</div>}
            {peer.type === 'user' && peer.phoneNumber && (
              <div className="muted">{showPhone ? `+${peer.phoneNumber}` : maskPhone(peer.phoneNumber)}{' '}
                <button type="button" className="inline-btn" onClick={() => setShowPhone((v) => !v)}>
                  {showPhone ? 'ဖျက်မယ်' : 'ပြမယ်'}</button></div>
            )}
            {peer.type === 'chat' && (
              <div className="muted">
                {peer.chatType === 'channel' ? 'ချန်နယ်' : 'အုပ်စု'}
                {(() => { const n = resolveMemberCount(members, peer.membersCount); return n !== null ? ` · ${n.toLocaleString()} ${peer.chatType === 'channel' ? 'စာရင်းသွင်းသူ' : 'ယောက်'}` : '' })()}
                {online > 0 && peer.chatType !== 'channel' ? ` · အွန်လိုင်း ${online.toLocaleString()} ယောက်` : ''}
              </div>
            )}
          </div>
        </div>
        {bio && !canEdit && <p className="peer-bio">{rewriteTgLinksInText(bio, 'display')}</p>}
        {fullState === 'error' && (
          <p className="sheet-note" role="alert">အချက်အလက် အပြည့်အစုံ တင်လို့ မရဘူး။{' '}
            <button type="button" className="inline-btn" onClick={loadFull} disabled={busy}>ပြန်စမ်းမယ်</button></p>
        )}
        {peer.type === 'user' && !props.isSelf && (
          <div className="profile-action-row">
            <button type="button" className="profile-action" disabled={busy} onClick={() => props.onMessage?.(peer)}>
              <span>စာပို့မယ်</span></button>
            <button type="button" className="profile-action" disabled={busy || peer.isBot}
              onClick={() => props.onCall?.(peer, false)}>
              <span>အသံ ခေါ်မယ်</span></button>
            <button type="button" className="profile-action" disabled={busy || peer.isBot}
              onClick={() => props.onCall?.(peer, true)}>
              <span>ဗီဒီယို ခေါ်မယ်</span></button>
            <button type="button" className="profile-action"
              onClick={() => void copyLink(peer.username ? `https://t.me/${peer.username}` : '')}
              disabled={busy || !peer.username}>
              <span>မျှဝေမယ်</span></button>
          </div>
        )}
        {peer.type === 'user' && (
          <ProfilePhotos client={props.client} peer={peer} emptyText="Profile ဓာတ်ပုံ မရှိသေးဘူး။" />
        )}
        {!canEdit && peer.username && (
          <button type="button" className="btn-secondary" disabled={busy}
            onClick={() => void copyLink(`https://t.me/${peer.username}`)}>
            x.me/{peer.username} လင့်ခ် ကူးမယ်</button>
        )}
        {!canEdit && inviteLink && (
          <div className="invite-link-row"><span className="invite-link-text">{xMeDisplay(inviteLink)}</span></div>
        )}
        {canEdit && (
          <>
            <p className="sheet-section">{peer.chatType === 'channel' ? 'ချန်နယ်' : 'အုပ်စု'} ဆက်တင် ပြင်မယ်</p>
            <label className="sheet-label">နာမည်
              <input className="sheet-input" value={editTitle} maxLength={128} disabled={busy}
                onChange={(e) => setEditTitle(e.target.value)} /></label>
            <label className="sheet-label">ဖော်ပြချက်
              <textarea className="sheet-input" value={editBio} maxLength={255} rows={3}
                disabled={busy || fullState !== 'ready'}
                placeholder={fullState === 'loading' ? 'ဖော်ပြချက် တင်နေတယ်…'
                  : fullState === 'error' ? 'ဖော်ပြချက် တင်လို့ မရသေးဘူး — ပြန်စမ်းပြီးမှ ပြင်လို့ ရမယ်' : undefined}
                onChange={(e) => { bioDirtyRef.current = true; setEditBio(e.target.value) }} /></label>
            <label className="sheet-label">Username (အလွတ်ထားရင် သီးသန့် ဖြစ်သွားမယ်)
              <input className="sheet-input" value={editUsername} maxLength={32} disabled={busy}
                autoCapitalize="none" autoCorrect="off"
                onChange={(e) => setEditUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} /></label>
            {nameError && <p className="sheet-note" role="alert">{nameError}</p>}
            <div className="channel-photo-row">
              {editPhoto
                ? <img className="channel-photo-preview" src={editPhotoUrl ?? undefined} alt="" />
                : <span className="channel-photo-placeholder" aria-hidden="true"><IconPlus /></span>}
              <label className="btn-secondary channel-photo-btn">
                {editPhoto ? 'ဓာတ်ပုံ ပြောင်းမယ်' : 'ဓာတ်ပုံအသစ် ရွေးမယ်'}
                <input type="file" accept="image/*" hidden disabled={busy}
                  onChange={(e) => { setEditPhoto(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              {editPhoto && (
                <button type="button" className="btn-secondary" disabled={busy}
                  onClick={() => setEditPhoto(null)}>ဓာတ်ပုံ မပြောင်းတော့ဘူး</button>
              )}
            </div>
            <button type="button" className="btn-primary"
              disabled={busy || !editTitle.trim() || !!nameError || fullState === 'loading'}
              onClick={() => {
                // Clearing a public username makes the chat private and
                // kills the t.me link — confirm before saving that.
                if (!editUsername.trim() && savedUsername) setConfirmClearName(true)
                else void saveEdits()
              }}>
              {busy ? 'သိမ်းနေတယ်…' : fullState === 'loading' ? 'တင်နေတယ်…' : 'သိမ်းမယ်'}</button>
            <button type="button" className="btn-secondary" disabled={busy}
              onClick={() => void (async () => {
                if (busyRef.current) return
                const username = peer.username
                setBusyBoth(true)
                try {
                  const link = username
                    ? `https://t.me/${username}`
                    : (await props.client.getPrimaryInviteLink(peer)).link
                  if (mountedRef.current) await copyLink(link)
                } catch (e) {
                  if (mountedRef.current) props.setError(errorToBurmese(e))
                } finally { setBusyBoth(false) }
              })()}>
              ဖိတ်ခေါ်လင့်ခ် ကူးမယ်</button>
            {inviteLink && (
              <div className="invite-link-row"><span className="invite-link-text">{xMeDisplay(inviteLink)}</span></div>
            )}
          </>
        )}
        {peer.type === 'user' && (
          <PeerContactSection key={peer.id} client={props.client} peer={peer}
            setError={props.setError} setNotice={props.setNotice} />
        )}
{!nonMember && (<>
        <ChatNotifySection key={peer.id} client={props.client} peer={peer} muted={props.muted ?? false} accountId={props.accountId}
          onMuteChange={props.onMuteChange ?? (() => {})}
          setError={props.setError} setNotice={props.setNotice} />
        <AutoDeleteSection client={props.client} peer={peer} initialTtl={ttl}
          setError={props.setError} setNotice={props.setNotice} />
        </>)}
{!nonMember && (<>
        {peer.type === 'chat' && (
          <AdminSection client={props.client} peer={peer} canManage={canEdit}
            slowmodeSeconds={slowmode} freshPermissions={fullPerms}
            setError={props.setError} setNotice={props.setNotice} />
        )}
        {peer.type === 'chat' && canEdit && (
          <AdminExtraSection client={props.client} peer={peer}
            setError={props.setError} setNotice={props.setNotice} />
        )}
        {peer.type === 'chat' && (
          <StatsSection client={props.client} peer={peer} />
        )}
        </>)}
        {props.onJump && sharedMediaAllowed(peer) && (
          <SharedMediaSection client={props.client} peer={peer} onJump={props.onJump} />
        )}
        {peer.type === 'user' && !props.isSelf && (
          <CommonGroups client={props.client} user={peer} onOpen={props.onOpenPeer} />
        )}
        {peer.type === 'user' && !props.isSelf && !peer.isBot && (
          <>
            <button type="button" className="btn-ghost danger-text" disabled={busy || blocked === null}
              onClick={() => setConfirmBlock(true)}>{blocked === null ? 'Block အခြေအနေ တင်နေတယ်…' : blocked ? 'Block ဖြုတ်မယ်' : 'Block လုပ်မယ်'}</button>
            <button type="button" className="btn-ghost danger-text" disabled={busy}
              onClick={() => setConfirmReport(true)}>တိုင်ကြားမယ် (Report)</button>
          </>
        )}
        {peer.type === 'chat' && (
          peer.isMember
            ? <button type="button" className="btn-ghost danger-text" disabled={busy} onClick={() => setConfirmLeave(true)}>ထွက်မယ်</button>
            : <button type="button" className="btn-primary" disabled={busy} onClick={() => void joinLeave(true)}>ဝင်မယ်</button>
        )}
      </div>
      {confirmBlock && peer.type === 'user' && (
        <ConfirmSheet
          text={blocked ? 'Block ဖြုတ်မလား?' : 'ဒီလူကို Block လုပ်မလား? သူ့ဆီက စာ မရောက်တော့ဘူး။'}
          onYes={() => { if (busyRef.current) return; setConfirmBlock(false); void (async () => {
            const wasBlocked = blocked === true
            setBusyBoth(true)
            try {
              if (wasBlocked) await props.client.unblockUser(peer)
              else await props.client.blockUser(peer)
              if (mountedRef.current) {
                setBlocked(!wasBlocked)
                props.setNotice(wasBlocked ? 'Block ဖြုတ်ပြီးပြီ။' : 'Block လုပ်ပြီးပြီ။')
              }
            } catch (e) {
              if (mountedRef.current) props.setError(errorToBurmese(e))
            } finally { setBusyBoth(false) }
          })() }}
          onNo={() => setConfirmBlock(false)} />
      )}
      {confirmReport && peer.type === 'user' && (
        <ConfirmSheet
          text="ဒီလူကို spam အဖြစ် တိုင်ကြားမလား?"
          onYes={() => { if (busyRef.current) return; setConfirmReport(false); void (async () => {
            setBusyBoth(true)
            try {
              await props.client.call({ _: 'messages.reportSpam', peer: peer.inputPeer } as never)
              if (mountedRef.current) props.setNotice('တိုင်ကြားပြီးပြီ။')
            } catch (e) {
              if (mountedRef.current) props.setError(errorToBurmese(e))
            } finally { setBusyBoth(false) }
          })() }}
          onNo={() => setConfirmReport(false)} />
      )}
      {confirmLeave && (
        <ConfirmSheet
          text={peer.type === 'chat' && peer.isCreator
            ? `ဒီ${peer.type === 'chat' && peer.chatType === 'channel' ? 'ချန်နယ်' : 'အုပ်စု'}က ထွက်မလား? ကိုယ်က ဖန်တီးသူဖြစ်လို့ ထွက်ပြီးရင် ပြန်ဝင်ဖို့ ခက်နိုင်တယ်။`
            : `ဒီ${peer.type === 'chat' && peer.chatType === 'channel' ? 'ချန်နယ်' : 'အုပ်စု'}က ထွက်မလား? သီးသန့်ဖြစ်ရင် ပြန်ဝင်လို့ မရနိုင်ဘူး။`}
          onYes={() => { if (busyRef.current) return; setConfirmLeave(false); void joinLeave(false) }}
          onNo={() => setConfirmLeave(false)} />
      )}
      {confirmClearName && (
        <ConfirmSheet
          text={`Username ဖျက်လိုက်ရင် x.me/${savedUsername} လင့်ခ် ပျက်ပြီး သီးသန့် ဖြစ်သွားမယ်။ သိမ်းမလား?`}
          onYes={() => { if (busyRef.current) return; setConfirmClearName(false); void saveEdits() }}
          onNo={() => setConfirmClearName(false)} />
      )}
    </div>
  )
}
