import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, type Peer, type TgClient } from './telegram'
import { canChangeAutoDelete } from './appcore'
import { sanitizeTranslateLang } from './settingscore'

const IconClose = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
)

export const TRANSLATE_LANGS: [string, string][] = [
  ['my', 'မြန်မာ'], ['en', 'English'], ['th', 'ထိုင်း'], ['zh', 'တရုတ်'],
  ['ja', 'ဂျပန်'], ['ko', 'ကိုရီးယား'], ['hi', 'ဟိန္ဒီ'], ['ru', 'ရုရှား'],
  ['ar', 'အာရဗီ'], ['vi', 'ဗီယက်နမ်'], ['id', 'အင်ဒိုနီးရှား'], ['ms', 'မလေး'],
]
export const langName = (code: string) =>
  TRANSLATE_LANGS.find(([c]) => c === code)?.[1] ?? code

export function loadTranslateLang(): string {
  try {
    return sanitizeTranslateLang(
      localStorage.getItem('xchat-translate-lang'),
      TRANSLATE_LANGS.map(([c]) => c),
    )
  } catch { return 'my' }
}

/* Language picker sheet for message translation. */
export function TranslateSheet(props: {
  current: string
  onPick: (code: string) => void
  onClose: () => void
}) {
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="ဘာသာပြန်မယ်">
        <div className="sheet-head"><strong>ဘယ်ဘာသာသို့ ပြန်မလဲ</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <div className="chip-row translate-langs">
          {TRANSLATE_LANGS.map(([code, name]) => (
            <button key={code} type="button" className={props.current === code ? 'active' : ''}
              aria-pressed={props.current === code}
              onClick={() => props.onPick(code)}>{name}</button>
          ))}
        </div>
        <p className="sheet-note">ဘာသာပြန်ပြီးသား စာသားက မက်ဆေ့ချ်အောက်မှာ ပေါ်မယ်။ မူရင်းကို ပြန်ကြည့်လို့လည်း ရတယ်။</p>
      </div>
    </div>
  )
}

/* ---------------- auto-delete (history TTL) ---------------- */
const DAY = 86400
export const TTL_OPTIONS: [number, string][] = [
  [0, 'ပိတ်ထားမယ်'], [DAY, '၁ ရက်'], [7 * DAY, '၁ ပတ်'],
  [30 * DAY, '၁ လ'], [90 * DAY, '၃ လ'], [180 * DAY, '၆ လ'], [365 * DAY, '၁ နှစ်'],
]
export const ttlLabel = (sec: number | null) =>
  sec === null ? 'တင်နေတယ်…' : (TTL_OPTIONS.find(([v]) => v === sec)?.[1] ?? `${Math.round(sec / DAY)} ရက်`)

function TtlChips(props: { value: number | null; busy: boolean; onPick: (sec: number) => void }) {
  return (
    <div className="chip-row">
      {TTL_OPTIONS.map(([sec, label]) => (
        <button key={sec} type="button" disabled={props.busy || props.value === null}
          className={props.value === sec ? 'active' : ''} aria-pressed={props.value === sec}
          onClick={() => props.onPick(sec)}>{label}</button>
      ))}
    </div>
  )
}

/* Per-chat auto-delete timer, shown in peer info. */
export function AutoDeleteSection(props: {
  client: TgClient; peer: Peer
  /** TTL from the parent's full-object fetch; when given (even null =
   * still loading/failed) this section does not refetch the same object. */
  initialTtl?: number | null
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const [ttl, setTtl] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const busyRef = useRef(false)
  const loadGenRef = useRef(0)
  const loadOwn = () => {
    const gen = ++loadGenRef.current
    setLoadFailed(false)
    const load = props.peer.type === 'user'
      ? props.client.getFullUser(props.peer).then((f) => f.ttlPeriod)
      : props.client.getFullChat(props.peer).then((f) => f.ttlPeriod)
    load.then((v) => {
      if (gen !== loadGenRef.current) return
      setTtl(v ?? 0); setLoaded(true)
    }).catch(() => {
      if (gen !== loadGenRef.current) return
      // Unknown timer: chips stay disabled (ttl null) with a retry,
      // instead of silently dead chips or a fake "off".
      setLoaded(true); setLoadFailed(true)
    })
  }
  useEffect(() => {
    if (props.initialTtl !== undefined) {
      // Parent owns the fetch (and its error/retry row); chips stay
      // disabled while ttl is null so an unknown timer can't be
      // overwritten blind.
      loadGenRef.current += 1
      setTtl(props.initialTtl); setLoaded(true); setLoadFailed(false); return
    }
    loadOwn()
    return () => { loadGenRef.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.initialTtl])
  const pick = async (sec: number) => {
    if (sec === ttl || ttl === null || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await props.client.setChatTtl(props.peer, sec)
      setTtl(sec)
      props.setNotice(sec === 0
        ? 'အလိုအလျောက် ဖျက်တာ ပိတ်လိုက်ပြီ။'
        : `မက်ဆေ့ချ်တွေ ${ttlLabel(sec)} ကြာရင် အလိုအလျောက် ဖျက်မယ်။`)
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      busyRef.current = false; setBusy(false)
    }
  }
  if (!loaded) return null
  const canChange = canChangeAutoDelete(props.peer)
  if (!canChange) {
    // Non-admin member: no controls (tapping used to error). Only show the
    // current timer as information when one is actually set.
    if (!ttl) return null
    return (
      <>
        <p className="sheet-section">အလိုအလျောက် ဖျက်မယ်</p>
        <p className="sheet-note">မက်ဆေ့ချ်တွေ {ttlLabel(ttl)} ကြာရင် အလိုအလျောက် ဖျက်အောင် Admin က သတ်မှတ်ထားတယ်။</p>
      </>
    )
  }
  return (
    <>
      <p className="sheet-section">အလိုအလျောက် ဖျက်မယ်</p>
      {loadFailed && (<>
        <p className="field-error">လက်ရှိ ဆက်တင် တင်လို့ မရဘူး။</p>
        <button type="button" className="btn-secondary" onClick={loadOwn}>ပြန်တင်မယ်</button>
      </>)}
      <TtlChips value={ttl} busy={busy} onPick={(s) => void pick(s)} />
      <p className="sheet-note">
        ရွေးထားတဲ့ ကာလထက် ကြာတဲ့ မက်ဆေ့ချ်တွေ ဒီ chat ထဲမှာ နှစ်ဖက်လုံးဆီက အလိုအလျောက် ဖျက်သွားမယ်။
        {busy ? ' သိမ်းနေတယ်…' : ''}
      </p>
    </>
  )
}

/* Global default auto-delete for new chats, shown in Settings. */
export function GlobalAutoDeleteSection(props: {
  client: TgClient
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const [ttl, setTtl] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const busyRef = useRef(false)
  const loadGenRef = useRef(0)
  const load = () => {
    const gen = ++loadGenRef.current
    setLoadFailed(false)
    props.client.getGlobalTtl()
      .then((v) => { if (gen === loadGenRef.current) setTtl(v ?? 0) })
      .catch(() => {
        if (gen !== loadGenRef.current) return
        // A failed load used to paint "off" (ttl 0) and enable the
        // chips, so one tap blindly overwrote the real timer.
        setTtl(null); setLoadFailed(true)
      })
  }
  useEffect(() => {
    load()
    return () => { loadGenRef.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const pick = async (sec: number) => {
    if (sec === ttl || ttl === null || busyRef.current) return
    busyRef.current = true
    loadGenRef.current += 1
    setBusy(true)
    try {
      await props.client.setGlobalTtl(sec)
      setTtl(sec)
      props.setNotice(sec === 0
        ? 'Chat အသစ်တွေအတွက် အလိုအလျောက် ဖျက်တာ ပိတ်လိုက်ပြီ။'
        : `Chat အသစ်တွေမှာ မက်ဆေ့ချ်တွေ ${ttlLabel(sec)} ကြာရင် အလိုအလျောက် ဖျက်မယ်။`)
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      busyRef.current = false; setBusy(false)
    }
  }
  return (
    <>
      <p className="sheet-section">Chat အသစ်တွေအတွက် အလိုအလျောက် ဖျက်မယ်</p>
      {loadFailed ? (<>
        <p className="field-error">လက်ရှိ ဆက်တင် တင်လို့ မရဘူး။</p>
        <button type="button" className="btn-secondary" onClick={load}>ပြန်တင်မယ်</button>
      </>) : ttl === null && (
        <p className="list-status" role="status">တင်နေတယ်…</p>
      )}
      <TtlChips value={ttl} busy={busy} onPick={(s) => void pick(s)} />
      <p className="sheet-note">နောက်မှ စတဲ့ chat အသစ်တွေမှာပဲ အကျိုးသက်ရောက်မယ်။ Chat တစ်ခုချင်းစီမှာလည်း သီးသန့် ချိန်လို့ရတယ်။</p>
    </>
  )
}

/* Translation result block under a bubble (extracted from App). */
export function TranslationBlock(props: {
  translating: boolean
  translation?: { text: string; lang: string; showOriginal?: boolean }
  onToggleOriginal: (show: boolean) => void
  onCopy: (text: string) => void
}) {
  const tr = props.translation
  if (props.translating) {
    return <div className="msg-translation"><span className="msg-translation-label">ဘာသာပြန်နေတယ်…</span></div>
  }
  if (!tr) return null
  if (tr.showOriginal) {
    return (
      <div className="msg-translation">
        <span className="msg-translation-actions">
          <button type="button" onClick={() => props.onToggleOriginal(false)}>ဘာသာပြန် ပြန်ကြည့်မယ်</button>
        </span>
      </div>
    )
  }
  return (
    <div className="msg-translation">
      <span className="msg-translation-label">{langName(tr.lang)} ဘာသာပြန်</span>
      <div className="msg-text">{tr.text}</div>
      <span className="msg-translation-actions">
        <button type="button" onClick={() => props.onToggleOriginal(true)}>မူရင်း ကြည့်မယ်</button>
        <button type="button" onClick={() => props.onCopy(tr.text)}>ကူးမယ်</button>
      </span>
    </div>
  )
}
