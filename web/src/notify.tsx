import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, type Peer, type TgClient } from './telegram'
import { notifyDisabled } from './settingscore'
import { alertIsDuplicate, alertMakesNoise, chatNotifyKey, chatNotifyStore, chimeAllowed, muteUntilValue, notificationMatchesDelete, sanitizeChatNotify, sanitizeNotifyPrefs } from './notifycore'

/* Notifications + data/storage settings (local prefs only, no server state). */

export interface NotifyPrefs {
  enabled: boolean
  sound: boolean
  vibrate: boolean
  preview: boolean
}

export const DEFAULT_NOTIFY: NotifyPrefs = { enabled: true, sound: true, vibrate: false, preview: true }

export function loadNotifyPrefs(): NotifyPrefs {
  try {
    return sanitizeNotifyPrefs(JSON.parse(localStorage.getItem('xchat-notify') ?? '{}'), DEFAULT_NOTIFY)
  } catch { return DEFAULT_NOTIFY }
}

/** False when the write failed (storage full/blocked) so callers can
 * keep the old toggle instead of showing a change that never saved. */
export function saveNotifyPrefs(p: NotifyPrefs): boolean {
  try { localStorage.setItem('xchat-notify', JSON.stringify(p)); return true } catch { return false }
}

let audioCtx: AudioContext | null = null

export type ChatSound = 'default' | 'soft' | 'bright' | 'none'

/* Per-chat notification prefs (local only): custom sound + preview override. */
export interface ChatNotifyPrefs { sound: ChatSound; preview: boolean | null }

export function loadChatNotify(peerId: number, accountId?: number | null): ChatNotifyPrefs {
  try {
    const all = chatNotifyStore(JSON.parse(localStorage.getItem(chatNotifyKey(accountId)) ?? '{}'))
    return sanitizeChatNotify(all[String(peerId)])
  } catch { return { sound: 'default', preview: null } }
}

function saveChatNotify(peerId: number, prefs: ChatNotifyPrefs, accountId?: number | null): boolean {
  try {
    const key = chatNotifyKey(accountId)
    const all = chatNotifyStore(JSON.parse(localStorage.getItem(key) ?? '{}')) as Record<string, ChatNotifyPrefs>
    if (prefs.sound === 'default' && prefs.preview === null) delete all[String(peerId)]
    else all[String(peerId)] = prefs
    localStorage.setItem(key, JSON.stringify(all))
    return true
  } catch { return false }
}

/* Chime generated locally — no audio file needed. */
export function playNotifySound(variant: ChatSound = 'default') {
  if (variant === 'none') return
  try {
    const AC = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    audioCtx ??= new AC()
    if (audioCtx.state === 'suspended') void audioCtx.resume()
    const t0 = audioCtx.currentTime
    const notes = variant === 'soft' ? [659.25]
      : variant === 'bright' ? [1046.5, 1318.5, 1568]
      : [880, 1318.5]
    notes.forEach((freq, i) => {
      const osc = audioCtx!.createOscillator()
      const gain = audioCtx!.createGain()
      osc.type = variant === 'bright' ? 'triangle' : 'sine'
      osc.frequency.value = freq
      const start = t0 + i * 0.14
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(variant === 'soft' ? 0.07 : 0.12, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32)
      osc.connect(gain).connect(audioCtx!.destination)
      osc.start(start)
      osc.stop(start + 0.36)
    })
  } catch { /* sound is best-effort */ }
}

let lastChimeAt = 0

/* Live OS notifications by tag, so they can be withdrawn when the
   message is read, the passcode locks, or the account logs out —
   before this they sat in the tray with their preview text after
   logout/lock, and re-opened an already-read chat when tapped. */
interface ActiveNotification {
  n: Notification; chatId?: number; msgId?: number; isChannel?: boolean
}
const activeNotifications = new Map<string, ActiveNotification>()
/* chatId:msgId -> alerted-at, so a reconnect re-delivery of the same
   message does not chime/renotify a second time. Bounded below. */
const alertedMessages = new Map<string, number>()

export function closeNotifications(tag?: string) {
  for (const [t, a] of activeNotifications) {
    if (tag !== undefined && t !== tag) continue
    activeNotifications.delete(t)
    try { a.n.close() } catch { /* already gone */ }
  }
}

/** A deleted message must not keep its preview in the tray. */
export function closeNotificationForDeleted(deletedIds: ReadonlySet<number>, channelId: number | null) {
  for (const [t, a] of activeNotifications) {
    if (!notificationMatchesDelete(a, deletedIds, channelId)) continue
    activeNotifications.delete(t)
    try { a.n.close() } catch { /* already gone */ }
  }
}

/** One mute write for every surface (chat header, list menu, peer
   info): preserve the chat's other server notify settings (preview,
   story mute/hide-sender) instead of resetting them, use the real
   forever value, and withdraw any tray notification when muting.
   seconds: null = unmute, Infinity = forever. */
export async function setChatMute(client: TgClient, peer: Peer, seconds: number | null) {
  const current = await client.call({
    _: 'account.getNotifySettings',
    peer: { _: 'inputNotifyPeer', peer: peer.inputPeer },
  }).catch(() => null)
  await client.call({
    _: 'account.updateNotifySettings',
    peer: { _: 'inputNotifyPeer', peer: peer.inputPeer },
    settings: {
      _: 'inputPeerNotifySettings',
      ...(current?.showPreviews !== undefined ? { showPreviews: current.showPreviews } : {}),
      ...(current?.storiesMuted !== undefined ? { storiesMuted: current.storiesMuted } : {}),
      ...(current?.storiesHideSender !== undefined ? { storiesHideSender: current.storiesHideSender } : {}),
      muteUntil: muteUntilValue(seconds, Date.now() / 1000),
      silent: seconds !== null,
    },
  })
  if (seconds !== null) closeNotifications(`xchat-${peer.id}`)
}

/* Alert for an incoming message the user is not looking at right now.
   Caller decides eligibility (not outgoing, not muted, chat not open/focused).
   quiet = silent message: notification shows, no chime/vibration.
   Chime+vibration are throttled so a burst/catch-up rings once, not
   once per message; the tagged notification still updates. */
export function alertIncoming(opts: {
  prefs: NotifyPrefs
  chat?: ChatNotifyPrefs
  title: string
  body: string
  tag: string
  quiet?: boolean
  chatId?: number
  msgId?: number
  isChannel?: boolean
  onClick: () => void
}) {
  const { prefs } = opts
  if (!prefs.enabled) return
  if (opts.chatId !== undefined && opts.msgId !== undefined) {
    const key = `${opts.chatId}:${opts.msgId}`
    const now = Date.now()
    if (alertIsDuplicate(alertedMessages, key, now)) return
    alertedMessages.set(key, now)
    if (alertedMessages.size > 200) {
      for (const [k, at] of alertedMessages) {
        if (now - at >= 10 * 60 * 1000) alertedMessages.delete(k)
      }
      while (alertedMessages.size > 200) {
        const oldest = alertedMessages.keys().next().value
        if (oldest === undefined) break
        alertedMessages.delete(oldest)
      }
    }
  }
  if (alertMakesNoise({ quiet: opts.quiet, sound: prefs.sound, vibrate: prefs.vibrate, chatSound: opts.chat?.sound })
    && chimeAllowed(lastChimeAt, Date.now())) {
    lastChimeAt = Date.now()
    if (prefs.sound) playNotifySound(opts.chat?.sound ?? 'default')
    if (prefs.vibrate) { try { navigator.vibrate?.(120) } catch { /* ignore */ } }
  }
  if (document.visibilityState === 'visible' && document.hasFocus()) return
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  try {
    const n = new Notification(opts.title, {
      body: (opts.chat?.preview ?? prefs.preview) ? opts.body : 'မက်ဆေ့ချ် အသစ် ရောက်လာတယ်',
      tag: opts.tag,
      icon: '/icons/icon-192.png',
      /* Silent message: the OS must not ding either — suppressing only
         our chime left the system notification sound. renotify so a
         second message in the same chat re-alerts instead of silently
         replacing the tagged notification. */
      silent: !!opts.quiet,
      renotify: true,
    } as NotificationOptions & { renotify: boolean })
    activeNotifications.set(opts.tag, { n, chatId: opts.chatId, msgId: opts.msgId, isChannel: opts.isChannel })
    n.onclose = () => {
      if (activeNotifications.get(opts.tag)?.n === n) activeNotifications.delete(opts.tag)
    }
    n.onclick = () => { window.focus(); n.close(); opts.onClick() }
  } catch { /* some browsers need a service worker; sound/title still work */ }
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 KB'
  const units = ['B', 'KB', 'MB', 'GB']
  let v = n
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u += 1 }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`
}

function Toggle(props: {
  title: string; desc: string; checked: boolean; disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className={`toggle-row${props.disabled ? ' toggle-disabled' : ''}`} aria-disabled={props.disabled || undefined}>
      <span className="toggle-main">
        <strong>{props.title}</strong>
        <span>{props.desc}</span>
      </span>
      <input type="checkbox" className="toggle-input" checked={props.checked} disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
  )
}

export function NotifyDataSection(props: {
  setNotice: (s: string | null) => void
  setError: (s: string | null) => void
  onClearLocalData: () => void
  part?: 'notify' | 'data'
}) {
  const [prefs, setPrefs] = useState<NotifyPrefs>(loadNotifyPrefs)
  const prefsRef = useRef(prefs)
  const [perm, setPerm] = useState<string>(() => ('Notification' in window ? Notification.permission : 'unsupported'))
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const support = notifyDisabled({
    perm,
    vibrate: typeof navigator !== 'undefined' && 'vibrate' in navigator,
    audio: typeof window !== 'undefined'
      && ('AudioContext' in window || 'webkitAudioContext' in window),
  })
  const update = (patch: Partial<NotifyPrefs>) => {
    /* Functional + write-first: two quick toggle taps must not lose
       one another via a stale closure, and a failed write keeps the
       old toggle instead of lying. */
    const next = { ...prefsRef.current, ...patch }
    if (!saveNotifyPrefs(next)) {
      props.setError('ဆက်တင် သိမ်းလို့ မရဘူး။ Browser သိုလှောင်မှု ပြည့်နေလား စစ်ပါ။')
      return
    }
    prefsRef.current = next
    setPrefs(next)
  }
  /* Permission can change in browser site settings while this page is
     open — refresh on return instead of showing the stale state. */
  useEffect(() => {
    const refresh = () => {
      if ('Notification' in window) setPerm(Notification.permission)
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const refreshUsage = () => {
    navigator.storage?.estimate?.()
      .then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 }))
      .catch(() => setUsage(null))
  }
  useEffect(refreshUsage, [])

  const requestPerm = async () => {
    if (!('Notification' in window) || busyRef.current) return
    busyRef.current = true
    try {
      const r = await Notification.requestPermission()
      setPerm(r)
      if (r === 'granted') props.setNotice('အသိပေးချက် ခွင့်ပြုပြီးပြီ။')
      else if (r === 'denied') props.setError('Browser ဆက်တင်ထဲမှာ X Chat အသိပေးချက်ကို ခွင့်ပြုပေးပါ။')
    } catch { setPerm(Notification.permission) } finally { busyRef.current = false }
  }

  const clearCache = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((k) => caches.delete(k)))
      }
      props.onClearLocalData()
      setConfirmClear(false)
      refreshUsage()
      props.setNotice('Cache နဲ့ ဒေသတွင်း အချက်အလက် (draft, ရှာဖွေမှု မှတ်တမ်း, chat အသံ ဆက်တင်) ရှင်းပြီးပြီ။ အကောင့် login မပျက်ပါဘူး။')
    } catch {
      props.setError('ရှင်းလို့ မရသေးဘူး။ ခဏနေမှ ပြန်စမ်းပါ။')
    } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <>
      {props.part !== 'data' && (<>
      <p className="sheet-section">အသိပေးချက်</p>
      <Toggle title="အသိပေးချက် ဖွင့်မယ်"
        desc="မက်ဆေ့ချ် အသစ်လာရင် အသံ/အသိပေးချက် ပြမယ် (အသံပိတ်ထားတဲ့ chat များ မပါဘူး)"
        checked={prefs.enabled} onChange={(v) => update({ enabled: v })} />
      <Toggle title="အသံ"
        desc={support.sound ? 'ဒီ Browser က အသံ မပံ့ပိုးဘူး'
          : 'မက်ဆေ့ချ် အသစ်လာရင် နူးညံ့တဲ့ အသံ မြည်မယ်'}
        checked={prefs.sound && !support.sound}
        disabled={!prefs.enabled || support.sound} onChange={(v) => update({ sound: v })} />
      <Toggle title="တုန်ခါမှု"
        desc={support.vibrate ? 'ဒီ စက်က တုန်ခါမှု မပံ့ပိုးဘူး'
          : 'ဖုန်း တုန်ခါပြီး အသိပေးမယ်'}
        checked={prefs.vibrate && !support.vibrate}
        disabled={!prefs.enabled || support.vibrate} onChange={(v) => update({ vibrate: v })} />
      <Toggle title="မက်ဆေ့ချ် အကြောင်းအရာ ပြမယ်"
        desc={support.preview ? 'Browser အသိပေးချက် မရသေးလို့ ဒီဆက်တင် အကျိုးမဝင်သေးဘူး'
          : 'ပိတ်ထားရင် အသိပေးချက်မှာ စာသား မပြဘဲ နာမည်ပဲ ပြမယ်'}
        checked={prefs.preview}
        disabled={!prefs.enabled || support.preview} onChange={(v) => update({ preview: v })} />
      {perm === 'default' && (
        <button type="button" className="btn-secondary" onClick={() => void requestPerm()}>
          Browser အသိပေးချက် ခွင့်ပြုမယ်</button>
      )}
      {perm === 'granted' && (
        <p className="sheet-note">Browser အသိပေးချက် ခွင့်ပြုထားပြီ — tab နောက်ကွယ်မှာ ရှိနေချိန် မက်ဆေ့ချ် အသစ်ကို ပြပေးမယ်။ Tab ပိတ်ထားချိန်တော့ မပြနိုင်သေးဘူး။</p>
      )}
      {perm === 'denied' && (
        <p className="sheet-note">Browser က အသိပေးချက် ပိတ်ထားတယ်။ ပြန်ဖွင့်ချင်ရင် Browser ဆက်တင် → Site settings ထဲမှာ X Chat ကို ခွင့်ပြုပေးပါ။ အသံနဲ့ tab ခေါင်းစဉ်က မဖတ်ရသေးတဲ့ အရေအတွက်တော့ ဆက်ပြပေးမယ်။</p>
      )}
      {perm === 'unsupported' && (
        <p className="sheet-note">ဒီ Browser က အသိပေးချက် မပံ့ပိုးဘူး။ အသံနဲ့ tab ခေါင်းစဉ်က မဖတ်ရသေးတဲ့ အရေအတွက်တော့ ပြပေးမယ်။</p>
      )}
      <button type="button" className="btn-secondary" disabled={support.sound}
        onClick={() => playNotifySound()}>
        {support.sound ? 'အသံ စမ်းလို့ မရဘူး' : 'အသံ စမ်းနားထောင်မယ်'}</button>
      </>)}
      {props.part !== 'notify' && (<>
      <p className="sheet-section">Data နဲ့ သိုလှောင်မှု</p>
      {usage ? (
        <p className="sheet-note">
          ဒီ Browser ထဲမှာ X Chat သုံးထားတာ {formatBytes(usage.used)}
          {usage.quota > 0 ? ` (သုံးနိုင်တာ ${formatBytes(usage.quota)} အထိ)` : ''}။
        </p>
      ) : (
        <p className="sheet-note">သိုလှောင်မှု ပမာဏကို ဒီ Browser က မပြနိုင်ဘူး။</p>
      )}
      {!confirmClear ? (
        <button type="button" className="btn-secondary" onClick={() => setConfirmClear(true)}>
          Cache ရှင်းမယ်</button>
      ) : (
        <>
          <p className="sheet-note">Cache၊ draft၊ ရှာဖွေမှု မှတ်တမ်းနဲ့ chat အသံ ဆက်တင် ရှင်းမယ်။ အကောင့် login၊ ဆက်တင်နဲ့ passcode မပျက်ပါဘူး။</p>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void clearCache()}>
            {busy ? 'ရှင်းနေတယ်…' : 'ဟုတ်ကဲ့၊ ရှင်းမယ်'}</button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => setConfirmClear(false)}>
            မရှင်းတော့ဘူး</button>
        </>
      )}
      </>)}
    </>
  )
}

const MUTE_OPTIONS: [string, number][] = [
  ['၁ နာရီ', 3600], ['၈ နာရီ', 8 * 3600], ['၂ ရက်', 2 * 86400], ['အမြဲတမ်း', Infinity],
]
const SOUND_OPTIONS: [ChatSound, string][] = [
  ['default', 'ပုံမှန်'], ['soft', 'နူးညံ့'], ['bright', 'ကြည်လင်'], ['none', 'အသံမပါ'],
]

/* Per-chat notification settings in peer info: mute duration (server),
   custom sound + preview override (local, this device only). */
export function ChatNotifySection(props: {
  client: TgClient; peer: Peer; muted: boolean; accountId?: number | null
  onMuteChange: (muted: boolean) => void
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [chatPrefs, setChatPrefs] = useState<ChatNotifyPrefs>(() => loadChatNotify(props.peer.id, props.accountId))
  const chatPrefsRef = useRef(chatPrefs)
  const updateChat = (patch: Partial<ChatNotifyPrefs>): boolean => {
    const next = { ...chatPrefsRef.current, ...patch }
    if (!saveChatNotify(props.peer.id, next, props.accountId)) {
      props.setError('ဆက်တင် သိမ်းလို့ မရဘူး။ Browser သိုလှောင်မှု ပြည့်နေလား စစ်ပါ။')
      return false
    }
    chatPrefsRef.current = next
    setChatPrefs(next)
    return true
  }
  const setMute = async (seconds: number | null) => {
    /* Synchronous latch: state-only busy let a same-tick double-tap
       fire two mute writes with different durations. */
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await setChatMute(props.client, props.peer, seconds)
      props.onMuteChange(seconds !== null)
      props.setNotice(seconds === null ? 'အသံ ပြန်ဖွင့်ပြီးပြီ။' : 'အသံ ပိတ်ပြီးပြီ။')
    } catch (e) { props.setError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }
  return (
    <>
      <p className="sheet-section">အသိပေးချက်</p>
      {props.muted ? (
        <>
          <p className="sheet-note">ဒီ chat ကို အသံ ပိတ်ထားတယ်။</p>
          <button type="button" className="btn-secondary" disabled={busy}
            onClick={() => void setMute(null)}>
            {busy ? 'ခဏစောင့်ပါ…' : 'အသံ ပြန်ဖွင့်မယ်'}</button>
        </>
      ) : (
        <>
          <p className="sheet-note">အသံ ပိတ်ထားမယ့် ကြာချိန် ရွေးပါ။</p>
          <div className="chip-row" role="group" aria-label="အသံပိတ်ချိန်">
            {MUTE_OPTIONS.map(([label, secs]) => (
              <button key={label} type="button" disabled={busy}
                onClick={() => void setMute(secs)}>{label}</button>
            ))}
          </div>
        </>
      )}
      <p className="sheet-note">ဒီ chat အတွက် သီးသန့်အသံ (ဒီ device မှာပဲ သက်ရောက်မယ်)</p>
      <div className="chip-row" role="radiogroup" aria-label="သီးသန့်အသံ">
        {SOUND_OPTIONS.map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={chatPrefs.sound === value}
            className={chatPrefs.sound === value ? 'active' : ''}
            onClick={() => { if (updateChat({ sound: value })) playNotifySound(value) }}>{label}</button>
        ))}
      </div>
      <p className="sheet-note">အသိပေးချက်မှာ မက်ဆေ့ချ် အကြောင်းအရာ ပြမလား</p>
      <div className="chip-row" role="radiogroup" aria-label="အကြောင်းအရာ ပြမလား">
        {([['default', 'ပုံမှန်အတိုင်း'], ['show', 'ပြမယ်'], ['hide', 'မပြဘူး']] as const).map(([value, label]) => {
          const active = value === 'default' ? chatPrefs.preview === null
            : chatPrefs.preview === (value === 'show')
          return (
            <button key={value} type="button" role="radio" aria-checked={active}
              className={active ? 'active' : ''}
              onClick={() => updateChat({ preview: value === 'default' ? null : value === 'show' })}>
              {label}</button>
          )
        })}
      </div>
    </>
  )
}
