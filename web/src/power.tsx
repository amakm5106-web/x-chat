import { useRef, useState } from 'react'
import { boolPrefs } from './settingscore'

/* Power saving preferences (this device only, localStorage) */
export interface PowerPrefs {
  reduceAnimations: boolean
  noAutoplay: boolean
  lowImageQuality: boolean
}
const LS_KEY = 'xchat-power'
const DEFAULTS: PowerPrefs = { reduceAnimations: false, noAutoplay: false, lowImageQuality: false }

export function loadPowerPrefs(): PowerPrefs {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return { ...DEFAULTS }
    return boolPrefs(JSON.parse(raw), DEFAULTS)
  } catch { return { ...DEFAULTS } }
}
export function savePowerPrefs(p: PowerPrefs): boolean {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)) } catch { return false }
  applyPower(p)
  return true
}
export function applyPower(p: PowerPrefs) {
  document.documentElement.classList.toggle('xchat-power-reduce', p.reduceAnimations)
}
export function initPower() { applyPower(loadPowerPrefs()) }

/* Auto-download preferences (this device only) */
export interface AutoDownloadPrefs {
  photo: boolean; video: boolean
  /* Group/channel scope, default OFF (user order 2026-12-13): opening
     a group/channel must not auto-download its media; tap instead.
     Old stored prefs lack these fields -> boolPrefs fills OFF while
     keeping the existing private-chat choices. */
  groupPhoto: boolean; groupVideo: boolean
}
const LS_DL = 'xchat-autodownload'
const DL_DEFAULTS: AutoDownloadPrefs = { photo: true, video: false, groupPhoto: false, groupVideo: false }
export function loadAutoDownload(): AutoDownloadPrefs {
  try {
    const raw = localStorage.getItem(LS_DL)
    if (!raw) return { ...DL_DEFAULTS }
    return boolPrefs(JSON.parse(raw), DL_DEFAULTS)
  } catch { return { ...DL_DEFAULTS } }
}
export function saveAutoDownload(p: AutoDownloadPrefs): boolean {
  try { localStorage.setItem(LS_DL, JSON.stringify(p)) } catch { return false }
  return true
}

function Toggle(props: {
  title: string; desc: string; checked: boolean; onChange: (v: boolean) => void
}) {
  return (
    <label className="toggle-row">
      <span className="toggle-main">
        <strong>{props.title}</strong>
        <span>{props.desc}</span>
      </span>
      <input type="checkbox" className="toggle-input" checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
  )
}

export function PowerSavingSection(props: { setError: (s: string | null) => void }) {
  const [prefs, setPrefs] = useState<PowerPrefs>(loadPowerPrefs)
  const prefsRef = useRef(prefs)
  const update = (patch: Partial<PowerPrefs>) => {
    /* Ref mirror + write-first (same as notify prefs): two-finger
       toggles in one tick must not lose one another via a stale
       closure, and a failed write keeps the old toggle instead of
       lying until the next reload reverts it. */
    const next = { ...prefsRef.current, ...patch }
    if (!savePowerPrefs(next)) {
      props.setError('ဆက်တင် သိမ်းလို့ မရဘူး။ Browser သိုလှောင်မှု ပြည့်နေလား စစ်ပါ။')
      return
    }
    prefsRef.current = next
    setPrefs(next)
  }
  return (<>
    <p className="sheet-section">ဘက်ထရီ ချွေတာရန်</p>
    <p className="sheet-note">ဒီစက်အတွက်ပဲ သက်ရောက်မယ်။ ဘက်ထရီ အားနည်းချိန်မှာ ဖွင့်ထားရင် ပိုခံမယ်။</p>
    <Toggle title="Animation လျှော့မယ်"
      desc="လှုပ်ရှားမှု effect တွေ ပိတ်ပြီး ဘက်ထရီ ချွေတာမယ်"
      checked={prefs.reduceAnimations} onChange={(v) => update({ reduceAnimations: v })} />
    <Toggle title="Media အလိုအလျောက် မဖွင့်ဘူး"
      desc="GIF/animation နဲ့ Story video တွေ အလိုအလျောက် မပွင့်ဘဲ နှိပ်မှ ပွင့်မယ်"
      checked={prefs.noAutoplay} onChange={(v) => update({ noAutoplay: v })} />
    <Toggle title="ပုံ အရည်အသွေး လျှော့မယ်"
      desc="ပုံတွေ အသေးစားနဲ့ တင်ပြီး data နဲ့ ဘက်ထရီ ချွေတာမယ်"
      checked={prefs.lowImageQuality} onChange={(v) => update({ lowImageQuality: v })} />
  </>)
}

export function AutoDownloadSection(props: { setError: (s: string | null) => void }) {
  const [prefs, setPrefs] = useState<AutoDownloadPrefs>(loadAutoDownload)
  const prefsRef = useRef(prefs)
  const update = (patch: Partial<AutoDownloadPrefs>) => {
    const next = { ...prefsRef.current, ...patch }
    if (!saveAutoDownload(next)) {
      props.setError('ဆက်တင် သိမ်းလို့ မရဘူး။ Browser သိုလှောင်မှု ပြည့်နေလား စစ်ပါ။')
      return
    }
    prefsRef.current = next
    setPrefs(next)
  }
  return (<>
    <p className="sheet-section">Media အလိုအလျောက် download</p>
    <Toggle title="တစ်ဦးချင်း chat ဓာတ်ပုံများ"
      desc="တစ်ဦးချင်း chat ဖွင့်တာနဲ့ ဓာတ်ပုံတွေ အလိုအလျောက် တင်မယ်"
      checked={prefs.photo} onChange={(v) => update({ photo: v })} />
    <Toggle title="တစ်ဦးချင်း chat ဗီဒီယိုများ"
      desc="တစ်ဦးချင်း chat ဗီဒီယိုတွေ အလိုအလျောက် တင်မယ် (data ပိုကုန်နိုင်တယ်)"
      checked={prefs.video} onChange={(v) => update({ video: v })} />
    <Toggle title="Group/Channel ဓာတ်ပုံများ"
      desc="ပိတ်ထားရင် group/channel ထဲက ဓာတ်ပုံတွေ နှိပ်မှ တင်မယ်"
      checked={prefs.groupPhoto} onChange={(v) => update({ groupPhoto: v })} />
    <Toggle title="Group/Channel ဗီဒီယိုများ"
      desc="ပိတ်ထားရင် group/channel ထဲက ဗီဒီယိုတွေ နှိပ်မှ တင်မယ်"
      checked={prefs.groupVideo} onChange={(v) => update({ groupVideo: v })} />
  </>)
}
