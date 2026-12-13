import { useEffect, useRef, useState } from 'react'
import type { TgClient, User } from './telegram'
import {
  AppearanceSection, FullscreenSection, ProfileEditSection,
  type Appearance, type ThemePref,
} from './sheets'
import { PrivacySecuritySection } from './privacy'
import { useBackLayer } from './backnav'
import { NotifyDataSection } from './notify'
import { GlobalAutoDeleteSection, TRANSLATE_LANGS, langName, loadTranslateLang } from './extras'
import { AccessibilitySection } from './a11y'
import { AccountsSection } from './accounts'
import { AutoDownloadSection, PowerSavingSection } from './power'
import { ArchiveSettingsSection } from './archive'
import { DownloadsSection, activeDownloadCount, useDownloads } from './downloads'
import { ConfirmSheet } from './overlays'
import { settingsSearchMatch } from './settingscore'

export type PageId = 'home' | 'account' | 'chat' | 'privacy' | 'notify' | 'data' | 'downloads'
  | 'devices' | 'archive' | 'power' | 'language' | 'premium' | 'stars' | 'business' | 'gift' | 'help'

const ip = {
  width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none',
  stroke: '#fff', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const I = {
  account: <svg {...ip}><circle cx="12" cy="8" r="3.6" /><path d="M5 20a7 7 0 0 1 14 0" /></svg>,
  chat: <svg {...ip}><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" /><path d="M8.5 10.5h7M8.5 13.5h4.5" /></svg>,
  privacy: <svg {...ip}><circle cx="8" cy="14" r="4.5" /><path d="M11.5 10.5 20 2M16.5 5.5l3 3M13.5 8.5l2.5 2.5" /></svg>,
  notify: <svg {...ip}><path d="M4 10v4h3l5 4.5v-13L7 10H4Z" /><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10" /></svg>,
  data: <svg {...ip}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17M12 12h8.5" /></svg>,
  downloads: <svg {...ip}><path d="M12 3.5v11" /><path d="m7.5 10.5 4.5 4.5 4.5-4.5" /><path d="M4 20.5h16" /></svg>,
  folders: <svg {...ip}><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg>,
  archive: <svg {...ip}><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5" /><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9M9.5 13h5" /></svg>,
  devices: <svg {...ip}><rect x="4" y="5" width="16" height="11" rx="2" /><path d="M2.5 20h19" /></svg>,
  power: <svg {...ip}><rect x="2.5" y="8" width="16" height="8" rx="2.5" /><path d="M21.5 11v2M6 11v2M9.5 11v2" /></svg>,
  language: <svg {...ip}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.3 3.7 5.2 3.7 8.5s-1.2 6.2-3.7 8.5c-2.5-2.3-3.7-5.2-3.7-8.5S9.5 5.8 12 3.5Z" /></svg>,
  premium: <svg {...ip}><path d="M7 4h10l3.5 5L12 20 3.5 9Z" /><path d="M3.5 9h17M12 20 8.5 9l2-5M12 20l3.5-11-2-5" /></svg>,
  stars: <svg {...ip}><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9Z" /></svg>,
  business: <svg {...ip}><path d="M4 9.5 5.5 4h13L20 9.5a3.4 3.4 0 0 1-6.8 0 3.4 3.4 0 0 1-6.4 0A3.4 3.4 0 0 1 4 9.5Z" /><path d="M5.5 12.5V20h13v-7.5M9.5 20v-5h5v5" /></svg>,
  gift: <svg {...ip}><rect x="4" y="10" width="16" height="4" /><path d="M6 14v6.5h12V14M12 10v10.5M12 10a2.8 2.8 0 1 1 2.8-2.8C14.8 9 12 10 12 10Zm0 0a2.8 2.8 0 1 0-2.8-2.8C9.2 9 12 10 12 10Z" /></svg>,
  contacts: <svg {...ip}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="10" r="3.2" /><path d="M5.8 19.2a7 7 0 0 1 12.4 0" /></svg>,
  help: <svg {...ip}><circle cx="12" cy="12" r="8.5" /><path d="M9.5 9.3A2.6 2.6 0 1 1 12 12v1.2" /><circle cx="12" cy="16.8" r="0.4" fill="#fff" /></svg>,
}
const hp = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconGrid = () => (
  <svg {...hp}><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><circle cx="16.5" cy="16.5" r="3.5" /></svg>
)
const IconSearch = () => (<svg {...hp}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-3.8-3.8" /></svg>)
const IconDots = () => (
  <svg {...hp} fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" /></svg>
)
const IconBack = () => (<svg {...hp}><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></svg>)
const IconChevron = () => (
  <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5" /></svg>
)

/** Own subscription: download progress ticks re-render only this
    label, not the whole settings page. */
function DownloadsRowSub(props: { fallback: string }) {
  const active = activeDownloadCount(useDownloads())
  return <>{active > 0 ? `${active} ခု ဒေါင်းလုဒ် လုပ်နေတယ်` : props.fallback}</>
}

interface RowDef {
  id: PageId | 'folders' | 'contacts'; title: string; sub: string; color: string
  icon: React.ReactNode; keywords: string
}
const CARD1: RowDef[] = [
  { id: 'contacts', title: 'အဆက်အသွယ်များ', sub: 'ရှာမယ်၊ ထည့်မယ်၊ ပြင်မယ်', color: '#5f5f66', icon: I.contacts, keywords: 'contacts contact အဆက်အသွယ် ဖုန်းနံပါတ် လူ' },
  { id: 'account', title: 'အကောင့်', sub: 'ဖုန်းနံပါတ်၊ @username၊ Bio', color: '#5b5b60', icon: I.account, keywords: 'account profile နာမည် bio username အကောင့်များ switch logout ထွက် ဖုန်းနံပါတ် phone' },
  { id: 'chat', title: 'Chat ဆက်တင်', sub: 'Wallpaper၊ Night Mode၊ Animation', color: '#6e6e73', icon: I.chat, keywords: 'theme အလင်း အမှောင် dark light wallpaper accent font bubble fullscreen အသုံးပြုလွယ်ကူမှု accessibility auto-delete sticker emoji reaction အမြန်ပြန် quick reply install' },
  { id: 'privacy', title: 'Privacy နှင့် လုံခြုံရေး', sub: 'Last Seen၊ Device များ၊ Passcode', color: '#48484e', icon: I.privacy, keywords: 'privacy passcode blocked ပိတ်ထား last seen လုံခြုံရေး နှစ်ဆင့် two-step password စကားဝှက် online ဖုန်း phone profile photo' },
  { id: 'notify', title: 'အသိပေးချက်များ', sub: 'အသံ၊ Badge များ', color: '#7a7a80', icon: I.notify, keywords: 'notification အသံ တုန်ခါ badge mute အသံပိတ် preview' },
  { id: 'data', title: 'Data နှင့် သိုလှောင်မှု', sub: 'Media download ဆက်တင်', color: '#5f5f66', icon: I.data, keywords: 'data storage cache သိုလှောင် download auto-download အလိုအလျောက် media ဖျက် clear' },
  { id: 'downloads', title: 'ဒေါင်းလုဒ်များ', sub: 'ဖိုင် ဒေါင်းလုဒ် မှတ်တမ်း', color: '#6b6b71', icon: I.downloads, keywords: 'downloads download ဒေါင်းလုဒ် ဖိုင် သိမ်း' },
  { id: 'folders', title: 'Chat Folder များ', sub: 'Chat တွေကို folder ခွဲရန်', color: '#55555b', icon: I.folders, keywords: 'folder ဖိုလ်ဒါ' },
  { id: 'archive', title: 'သိမ်းထားတဲ့ chat များ', sub: 'အလိုအလျောက် သိမ်းရန် ဆက်တင်', color: '#8a8a90', icon: I.archive, keywords: 'archive သိမ်း auto-archive လူသစ်' },
  { id: 'devices', title: 'Device များ', sub: 'ချိတ်ထားတဲ့ device စီမံရန်', color: '#63636a', icon: I.devices, keywords: 'device session စက် ဝင်ထားတဲ့ logout ထွက်' },
  { id: 'power', title: 'ဘက်ထရီ ချွေတာရန်', sub: 'အားနည်းချိန် သုံးစွဲမှု လျှော့ရန်', color: '#75757c', icon: I.power, keywords: 'power battery ဘက်ထရီ animation autoplay' },
  { id: 'language', title: 'ဘာသာစကား', sub: 'မြန်မာ', color: '#4f4f56', icon: I.language, keywords: 'language ဘာသာပြန် translate' },
]
const CARD2: RowDef[] = [
  { id: 'premium', title: 'Premium', sub: 'Premium အခြေအနေ', color: '#6e6e73', icon: I.premium, keywords: 'premium' },
  { id: 'stars', title: 'Stars', sub: 'Stars လက်ကျန်', color: '#5b5b60', icon: I.stars, keywords: 'stars ကြယ်' },
  { id: 'business', title: 'Business', sub: 'လုပ်ငန်းသုံး ကိရိယာများ', color: '#7a7a80', icon: I.business, keywords: 'business quick reply လုပ်ငန်း' },
  { id: 'gift', title: 'လက်ဆောင် ပို့ရန်', sub: 'သူငယ်ချင်းကို လက်ဆောင်ပေးရန်', color: '#48484e', icon: I.gift, keywords: 'gift လက်ဆောင်' },
  { id: 'help', title: 'အကူအညီ', sub: 'မေးခွန်းများနှင့် အကြောင်း', color: '#63636a', icon: I.help, keywords: 'help about အကူအညီ version' },
]
const TITLES: Record<PageId, string> = {
  home: 'ဆက်တင်', account: 'အကောင့်', chat: 'Chat ဆက်တင်', privacy: 'ကိုယ်ရေးကိုယ်တာနှင့် လုံခြုံရေး',
  notify: 'အသိပေးချက်များ', data: 'ဒေတာနှင့် သိုလှောင်မှု', downloads: 'ဒေါင်းလုဒ်များ', devices: 'စက်ပစ္စည်းများ',
  archive: 'သိမ်းထားတဲ့ chat များ', power: 'ဘက်ထရီ ချွေတာရန်', language: 'ဘာသာစကား', premium: 'Premium', stars: 'ကြယ်ပွင့် (Stars)',
  business: 'စီးပွားရေး', gift: 'လက်ဆောင် ပို့ရန်', help: 'အကူအညီ',
}

export function SettingsSheet(props: {
  client: TgClient; me: User; themePref: ThemePref
  setThemePref: (t: ThemePref) => void; onClose: () => void; onLogout: () => void
  appearance: Appearance; setAppearance: (a: Appearance) => void
  onMeUpdated: (u: User) => void; setError: (s: string | null) => void; setNotice: (s: string | null) => void
  autoFullscreen: boolean; setAutoFullscreen: (v: boolean) => void
  isFullscreen: boolean; canFullscreen: boolean; toggleFullscreen: () => void
  canInstall: boolean; onInstall: () => void; showIosInstallHint: boolean
  onLockNow: () => void
  onClearLocalData: () => void
  onOpenFolders: () => void
  onOpenSaved: () => void
  onNewChat: (fromPage: PageId) => void
  onContacts: (fromPage: PageId) => void
  onTranslateLangChange: (code: string) => void
  initialPage?: PageId
  resetSignal?: number
}) {
  const [page, setPage] = useState<PageId>(props.initialPage ?? 'home')
  const [menu, setMenu] = useState<'grid' | 'dots' | null>(null)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [translateLang, setTranslateLang] = useState(loadTranslateLang)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const pageRef = useRef<HTMLDivElement>(null)
  const homeScrollRef = useRef(0)
  const skipHomeCaptureRef = useRef(false)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const prevPageRef = useRef<PageId>(page)
  // Sub-pages start at top (was: inherited home scroll, title/back
  // off-screen); returning home restores where the user left it.
  useEffect(() => {
    const el = pageRef.current
    if (!el) return
    if (prevPageRef.current === 'home' && page !== 'home' && !skipHomeCaptureRef.current) {
      homeScrollRef.current = el.scrollTop
    }
    skipHomeCaptureRef.current = false
    prevPageRef.current = page
    el.scrollTop = page === 'home' ? homeScrollRef.current : 0
  }, [page])
  // Re-tapping the active Settings tab returns to the settings home
  // (was: settingsStart changed but the mounted page state stayed on
  // the sub-page, so the tap did nothing).
  const firstResetRef = useRef(true)
  useEffect(() => {
    if (firstResetRef.current) { firstResetRef.current = false; return }
    setPage('home'); setMenu(null); setSearching(false); setQuery(''); setConfirmLogout(false)
    homeScrollRef.current = 0
    if (pageRef.current) pageRef.current.scrollTop = 0
  }, [props.resetSignal])
  useEffect(() => {
    if ((!menu && !searching) || confirmLogout) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (menu) { setMenu(null); menuBtnRef.current?.focus() }
      else { setSearching(false); setQuery('') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, searching, confirmLogout])
  useBackLayer('settings:logout', 85, confirmLogout, () => setConfirmLogout(false))
  useBackLayer('settings:page', 50, page !== 'home', () => goPage('home'))
  useBackLayer('settings:menu', 55, !!menu, () => setMenu(null))
  useBackLayer('settings:search', 55, searching, () => { setSearching(false); setQuery('') })

  const openRow = (r: RowDef) => {
    // Opening from search results: their scroll is not the home scroll.
    if (searching && r.id !== 'folders' && r.id !== 'contacts') { skipHomeCaptureRef.current = true; homeScrollRef.current = 0 }
    setMenu(null); setSearching(false); setQuery('')
    if (r.id === 'folders') { props.onOpenFolders(); return }
    if (r.id === 'contacts') { props.onContacts(page); return }
    setPage(r.id)
  }
  /* Every page change drops menu + search state: opening Help from the
     dots menu while searching left `searching` armed invisibly on the
     sub-page, so the header search button then toggled it OFF instead
     of opening search on home. */
  const goPage = (p: PageId) => {
    setMenu(null); setSearching(false); setQuery(''); setPage(p)
  }
  const q = query.trim().toLowerCase()
  const results = q
    ? [...CARD1, ...CARD2].filter((r) =>
      settingsSearchMatch(`${r.title} ${r.sub} ${r.keywords}`, q))
    : []

  const row = (r: RowDef) => (
    <button key={r.id} type="button" className="settings-row" onClick={() => openRow(r)}>
      <span className="settings-tile" style={{ background: r.color }} aria-hidden="true">{r.icon}</span>
      <span className="settings-row-main">
        <span className="settings-row-title">{r.title}</span>
        <span className="settings-row-sub">{r.id === 'language'
          ? `မြန်မာ · ဘာသာပြန် ${langName(translateLang)}`
          : r.id === 'downloads'
            ? <DownloadsRowSub fallback={r.sub} />
            : r.sub}</span>
      </span>
      <span className="settings-row-chevron"><IconChevron /></span>
    </button>
  )

  const subContent = () => {
    switch (page) {
      case 'account': return (<>
        <ProfileEditSection client={props.client} me={props.me}
          onMeUpdated={props.onMeUpdated} setError={props.setError} setNotice={props.setNotice} />
        <AccountsSection />
        <button type="button" className="btn-ghost danger-text" onClick={() => setConfirmLogout(true)}>Logout လုပ်မယ်</button>
      </>)
      case 'chat': return (<>
        <AppearanceSection themePref={props.themePref} setThemePref={props.setThemePref}
          appearance={props.appearance} setAppearance={props.setAppearance} />
        <AccessibilitySection setError={props.setError} />
        <FullscreenSection autoFullscreen={props.autoFullscreen} setAutoFullscreen={props.setAutoFullscreen}
          isFullscreen={props.isFullscreen} canFullscreen={props.canFullscreen}
          toggleFullscreen={props.toggleFullscreen} canInstall={props.canInstall}
          onInstall={props.onInstall} showIosInstallHint={props.showIosInstallHint} />
        <GlobalAutoDeleteSection client={props.client} setError={props.setError} setNotice={props.setNotice} />
      </>)
      case 'privacy': return (
        <PrivacySecuritySection client={props.client} setError={props.setError}
          setNotice={props.setNotice} onLockNow={props.onLockNow} part="privacy" />)
      case 'devices': return (
        <PrivacySecuritySection client={props.client} setError={props.setError}
          setNotice={props.setNotice} onLockNow={props.onLockNow} part="devices" />)
      case 'notify': return (
        <NotifyDataSection setNotice={props.setNotice} setError={props.setError}
          onClearLocalData={props.onClearLocalData} part="notify" />)
      case 'data': return (<>
        <AutoDownloadSection setError={props.setError} />
        <NotifyDataSection setNotice={props.setNotice} setError={props.setError}
          onClearLocalData={props.onClearLocalData} part="data" />
      </>)
      case 'downloads': return <DownloadsSection />
      case 'archive': return (
        <ArchiveSettingsSection client={props.client} setError={props.setError}
          setNotice={props.setNotice} />)
      case 'power': return <PowerSavingSection setError={props.setError} />
      case 'language': return (<>
        <p className="sheet-section">App ဘာသာစကား</p>
        <p className="sheet-note">X Chat ရဲ့ UI က မြန်မာဘာသာနဲ့ပဲ ပြထားတယ်။ တခြားဘာသာစကား UI မရသေးဘူး။</p>
        <p className="sheet-section">မက်ဆေ့ချ် ဘာသာပြန် မူရင်းဘာသာ</p>
        <p className="sheet-note">Message ဖိထားပြီး "ဘာသာပြန်မယ်" နှိပ်ရင် ဒီဘာသာသို့ အရင် ပြန်ပေးမယ်။</p>
        <div className="chip-row translate-langs" role="radiogroup" aria-label="ဘာသာပြန် မူရင်းဘာသာ">
          {TRANSLATE_LANGS.map(([code, name]) => (
            <button key={code} type="button" role="radio" aria-checked={translateLang === code}
              className={translateLang === code ? 'active' : ''}
              onClick={() => {
                try {
                  localStorage.setItem('xchat-translate-lang', code)
                } catch {
                  props.setError('ဘာသာပြန် မူရင်းဘာသာကို သိမ်းလို့ မရဘူး။')
                  return
                }
                setTranslateLang(code)
                // App keeps its own copy for the translate sheet; without
                // this it showed the old default until reload.
                props.onTranslateLangChange(code)
                props.setNotice(`ဘာသာပြန် မူရင်းဘာသာ — ${name}`)
              }}>{name}</button>
          ))}
        </div>
      </>)
      case 'premium': return (<>
        <p className="sheet-section">Premium အခြေအနေ</p>
        <p className="sheet-note">
          {props.me.isPremium
            ? 'ဒီအကောင့်မှာ Premium ရှိတယ်။ Premium feature တွေကို ဒီ app ထဲမှာ သုံးနိုင်သလောက် သုံးလို့ရမယ်။'
            : 'ဒီအကောင့်မှာ Premium မရှိသေးဘူး။'}
        </p>
        <p className="sheet-note">Premium ဝယ်တာကို ဒီ webapp ထဲမှာ မလုပ်နိုင်သေးဘူး။ ဝယ်ချင်ရင် Telegram app အစစ်ထဲမှာ ဝယ်ပါ၊ ဒီအကောင့်မှာပဲ အလိုအလျောက် ပေါ်လာမယ်။</p>
      </>)
      case 'stars': return (<>
        <p className="sheet-section">ကြယ်ပွင့် (Stars)</p>
        <p className="sheet-note">Stars လက်ကျန်ကို ဒီ webapp ထဲမှာ မပြနိုင်သေးဘူး၊ ဝယ်တာလည်း မလုပ်နိုင်သေးဘူး။ Telegram app အစစ်ထဲမှာ ကြည့်ပါ။</p>
      </>)
      case 'business': return (<>
        <p className="sheet-section">စီးပွားရေး ကိရိယာများ</p>
        <p className="sheet-note">Quick reply နဲ့ away message လို Business feature တွေကို ဒီ webapp ထဲမှာ မရသေးဘူး။</p>
        <p className="sheet-note">အစား ဒါတွေ သုံးလို့ရတယ် — Chat folder ခွဲတာ၊ အချိန်သတ်မှတ် ပို့တာ (scheduled message)၊ auto-delete သတ်မှတ်တာ။</p>
        <button type="button" className="btn-secondary" onClick={props.onOpenFolders}>Chat Folder များ စီမံမယ်</button>
        <button type="button" className="btn-secondary" onClick={() => goPage('chat')}>Chat ဆက်တင် ဖွင့်မယ်</button>
      </>)
      case 'gift': return (<>
        <p className="sheet-section">လက်ဆောင် ပို့ရန်</p>
        <p className="sheet-note">လက်ဆောင် ဝယ်ပို့တာကို ဒီ webapp ထဲမှာ မလုပ်နိုင်သေးဘူး။ Telegram app အစစ်ထဲမှာ ပို့ပါ။</p>
        <button type="button" className="btn-secondary" onClick={() => props.onNewChat(page)}>လူရွေးပြီး chat ဖွင့်မယ်</button>
      </>)
      case 'help': return (<>
        <p className="sheet-section">အကူအညီ</p>
        <p className="sheet-note"><strong>Login ဝင်မရရင်</strong> — ဖုန်းနံပါတ် အပြည့်အစုံ (+95…) ရိုက်ပါ၊ code က Telegram app ထဲက Telegram chat ဆီ ရောက်လာမယ်။ QR နဲ့လည်း ဝင်လို့ရတယ်။</p>
        <p className="sheet-note"><strong>Message ပို့မရရင်</strong> — Channel တွေမှာ subscriber က ပို့လို့မရဘူး။ Group မှာ ပိတ်ထားရင်လည်း မရဘူး။ အကြောင်းရင်းကို bubble ထဲမှာ ပြပေးမယ်။</p>
        <p className="sheet-note"><strong>အပြည့်မျက်နှာပြင်</strong> — App ထဲ ဝင်ပြီး ပထမဆုံး နှိပ်လိုက်တာနဲ့ အပြည့်ဖြစ်မယ်။ Home screen မှာ App အဖြစ် ထည့်ထားရင် ဖွင့်တာနဲ့ အပြည့်ပဲ။</p>
        <p className="sheet-note"><strong>အသိပေးချက်</strong> — Tab ဖွင့်ထားချိန်ပဲ ပြနိုင်တယ်။ Tab ပိတ်ထားချိန် push မရသေးဘူး။</p>
        <p className="sheet-about">X Chat · Based on Telegram</p>
      </>)
      default: return null
    }
  }

  return (
    <div ref={pageRef} className={`settings-page${page === 'home' ? '' : ' settings-sub'}`} role="dialog" aria-label="ဆက်တင်">
      <div className="settings-header">
        {page === 'home' ? (
          <button type="button" className="settings-head-btn" aria-label="အမြန် menu"
            aria-expanded={menu === 'grid'}
            onClick={(e) => { menuBtnRef.current = e.currentTarget; setMenu(menu === 'grid' ? null : 'grid') }}><IconGrid /></button>
        ) : (
          <button type="button" className="settings-head-btn" aria-label="နောက်သို့"
            onClick={() => goPage('home')}><IconBack /></button>
        )}
        <strong className="settings-title" title={TITLES[page]}>{TITLES[page]}</strong>
        <span className="settings-head-pill">
          <button type="button" className="settings-head-btn plain" aria-label="ဆက်တင် ရှာမယ်"
            onClick={() => {
              setMenu(null)
              if (page !== 'home') { setPage('home'); setSearching(true) }
              else { setSearching(!searching); if (searching) setQuery('') }
            }}><IconSearch /></button>
          <button type="button" className="settings-head-btn plain" aria-label="နောက်ထပ် ရွေးစရာများ"
            aria-expanded={menu === 'dots'}
            onClick={(e) => { menuBtnRef.current = e.currentTarget; setMenu(menu === 'dots' ? null : 'dots') }}><IconDots /></button>
        </span>
        {menu && (
          <>
            <button type="button" className="settings-menu-backdrop" aria-label="Menu ပိတ်မယ်"
              onClick={() => setMenu(null)} />
            <div className={`settings-menu ${menu === 'grid' ? 'left' : 'right'}`} role="menu">
              {menu === 'grid' ? (<>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSearching(false); setQuery(''); props.onOpenSaved() }}>
                  သိမ်းထားတဲ့ မက်ဆေ့ချ်များ</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSearching(false); setQuery(''); props.onNewChat(page) }}>
                  Group / Channel အသစ်</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSearching(false); setQuery(''); props.onContacts(page) }}>
                  အဆက်အသွယ်များ</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSearching(false); setQuery(''); props.onOpenFolders() }}>
                  Chat Folder များ</button>
                <button type="button" role="menuitem" className="danger-text"
                  onClick={() => { setMenu(null); setConfirmLogout(true) }}>Logout လုပ်မယ်</button>
              </>) : (<>
                {props.canInstall && (
                  <button type="button" role="menuitem" onClick={() => { setMenu(null); props.onInstall() }}>
                    App အဖြစ် ထည့်မယ်</button>
                )}
                <button type="button" role="menuitem" onClick={() => goPage('help')}>
                  X Chat အကြောင်း</button>
                <button type="button" role="menuitem" className="danger-text"
                  onClick={() => { setMenu(null); setConfirmLogout(true) }}>Logout လုပ်မယ်</button>
              </>)}
            </div>
          </>
        )}
      </div>

      <div className="settings-body">
        {page === 'home' ? (<>
          {searching && (
            <div className="settings-search-wrap">
              <input className="sheet-input settings-search" autoFocus value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (results[0]) { e.preventDefault(); openRow(results[0]) }
                }}
                placeholder="ဆက်တင် ရှာမယ် (ဥပမာ အမှောင်၊ passcode)" aria-label="ဆက်တင် ရှာမယ်" />
              {query && (
                <button type="button" className="settings-search-clear" aria-label="ရှာထားတာ ရှင်းမယ်"
                  onClick={() => setQuery('')}>
                  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
              )}
            </div>
          )}
          {q ? (
            <div className="settings-card">
              {results.length ? results.map(row)
                : <p className="sheet-note settings-empty">ရှာမတွေ့ဘူး။ တခြားစကားလုံးနဲ့ စမ်းကြည့်ပါ။</p>}
            </div>
          ) : (<>
            <div className="settings-card">{CARD1.map(row)}</div>
            <div className="settings-card">{CARD2.map(row)}</div>
            <p className="sheet-about">X Chat · Based on Telegram</p>
          </>)}
        </>) : (
          <div className="settings-card settings-subcard">{subContent()}</div>
        )}
      </div>
      {confirmLogout && (
        <ConfirmSheet text="Logout လုပ်မလား? ပြန်ဝင်ဖို့ login code လိုမယ်။"
          onYes={() => { setConfirmLogout(false); props.onLogout() }}
          onNo={() => setConfirmLogout(false)} />
      )}
    </div>
  )
}
