import { useEffect, useRef, useState } from 'react'
import {
  sanitizeAutoLockMin, normalizePinInput, lockoutDelayMs, lockoutRemainingMs,
  isPasscodeRecordShape,
} from './passcodecore'
import { errorToBurmese, tl, type TgClient } from './telegram'
import {
  prettyDevice, privacyBaseVisibility, orderPrivacyRules,
  unpreservedPrivacyExceptionUsers, adjustBlockedOffset,
} from './settingscore'
import { formatDateTimeLabel } from './datecore'

/* ---------------- local passcode lock ----------------
   The PIN itself is never stored: only a salted SHA-256 hash in
   this browser's localStorage. It locks this app UI only. */
const LS_PASSCODE = 'xchat-passcode'
interface PasscodeRecord { salt: string; hash: string; autoLockMin: number }

function readPasscode(): PasscodeRecord | null {
  try {
    const raw = localStorage.getItem(LS_PASSCODE)
    if (!raw) return null
    const rec = JSON.parse(raw) as PasscodeRecord
    if (!isPasscodeRecordShape(rec.salt, rec.hash)) return null
    // Corrupt autoLockMin (NaN/string/huge) must not mean "never lock".
    return { ...rec, autoLockMin: sanitizeAutoLockMin(rec.autoLockMin) }
  } catch { return null }
}
export function hasPasscode(): boolean { return readPasscode() !== null }
export function autoLockMinutes(): number { return sanitizeAutoLockMin(readPasscode()?.autoLockMin) }

async function hashPin(salt: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export async function verifyPasscode(pin: string): Promise<boolean> {
  const rec = readPasscode()
  if (!rec) return true
  return (await hashPin(rec.salt, pin)) === rec.hash
}
async function savePasscode(pin: string, autoLockMin: number): Promise<void> {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0')).join('')
  const rec: PasscodeRecord = { salt, hash: await hashPin(salt, pin), autoLockMin }
  localStorage.setItem(LS_PASSCODE, JSON.stringify(rec))
}

/* Failed tries persist across reloads, else refreshing the page would
   reset the lockout and allow unlimited guessing. */
const LS_PASSCODE_TRIES = 'xchat-passcode-tries'
interface TriesRecord { fails: number; until: number }
function readTries(): TriesRecord {
  try {
    const rec = JSON.parse(localStorage.getItem(LS_PASSCODE_TRIES) ?? '') as TriesRecord
    return {
      fails: Number.isFinite(rec.fails) && rec.fails > 0 ? Math.floor(rec.fails) : 0,
      until: Number.isFinite(rec.until) ? rec.until : 0,
    }
  } catch { return { fails: 0, until: 0 } }
}
function writeTries(rec: TriesRecord): void {
  try {
    if (rec.fails <= 0) localStorage.removeItem(LS_PASSCODE_TRIES)
    else localStorage.setItem(LS_PASSCODE_TRIES, JSON.stringify(rec))
  } catch { /* storage unavailable: lockout still applies this session */ }
}

const IconLockThin = () => (
  <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.4}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    <circle cx="12" cy="15.2" r="1.3" fill="currentColor" stroke="none" />
  </svg>
)
const IconBackspace = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 5H9.5L3 12l6.5 7H20a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z" /><path d="m12 9.5 5 5m0-5-5 5" />
  </svg>
)

/** Full-screen PIN pad shown while the app is locked. */
export function PasscodeLock(props: { onUnlock: () => void }) {
  const [pin, setPinState] = useState('')
  const pinRef = useRef('')
  const setPin = (v: string) => { pinRef.current = v; setPinState(v) }
  const [shake, setShake] = useState(false)
  const [verifyError, setVerifyError] = useState(false)
  /* Entries already verified wrong. Deleting one before the pause-check
     fires must still count as a failed try, else guessing 4 digits and
     backspacing inside the pause window bypasses the lockout forever. */
  const wrongCheckedRef = useRef<Set<string>>(new Set())
  const [, setTries] = useState(() => readTries().fails)
  /* "မှားနေတယ်" only after a failure in THIS lock session: persisted
     fails from an earlier session (or an expired lockout) otherwise
     greeted the user with a wrong-PIN message before they typed. */
  const [failedHere, setFailedHere] = useState(false)
  const [lockUntil, setLockUntil] = useState(() => readTries().until)
  const [now, setNow] = useState(() => Date.now())
  const lockRef = useRef<HTMLDivElement>(null)
  const waitMs = lockoutRemainingMs(lockUntil, now)
  const waiting = waitMs > 0

  /* The lock is not just a visual overlay: everything behind it (app
     root siblings + body-level portals) goes inert + aria-hidden so
     Tab / screen readers cannot reach chats or settings while locked. */
  useEffect(() => {
    const lockEl = lockRef.current
    if (!lockEl) return
    const root = document.getElementById('root')
    const targets = new Set<HTMLElement>()
    lockEl.parentElement?.childNodes.forEach((n) => {
      if (n instanceof HTMLElement && n !== lockEl) targets.add(n)
    })
    document.body.childNodes.forEach((n) => {
      if (n instanceof HTMLElement && n !== root && !n.contains(lockEl)) targets.add(n)
    })
    const prev = [...targets].map((el) => ({
      el, inert: el.inert, ariaHidden: el.getAttribute('aria-hidden'),
    }))
    prev.forEach(({ el }) => { el.inert = true; el.setAttribute('aria-hidden', 'true') })
    lockEl.querySelector<HTMLElement>('.passcode-key')?.focus()
    return () => prev.forEach(({ el, inert, ariaHidden }) => {
      el.inert = inert
      if (ariaHidden === null) el.removeAttribute('aria-hidden')
      else el.setAttribute('aria-hidden', ariaHidden)
    })
  }, [])

  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waiting])

  /* Lockout imposed by another tab (or Settings there) must reach this
     lock screen too; press/delete also re-read it fresh below. */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LS_PASSCODE_TRIES) return
      const rec = readTries()
      setTries(rec.fails); setLockUntil(rec.until); setNow(Date.now())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const freshWaiting = (): boolean => {
    const rec = readTries()
    if (lockoutRemainingMs(rec.until, Date.now()) <= 0) return false
    setTries(rec.fails); setLockUntil(rec.until); setNow(Date.now())
    setPin('')
    return true
  }

  const succeed = () => {
    writeTries({ fails: 0, until: 0 })
    wrongCheckedRef.current.clear()
    setPin('')
    props.onUnlock()
  }
  const countFail = (clearPin: boolean) => {
    const fails = readTries().fails + 1
    const delay = lockoutDelayMs(fails)
    const until = Date.now() + delay
    writeTries({ fails, until })
    setTries(fails); setLockUntil(until); setNow(Date.now()); setFailedHere(true)
    setShake(true)
    if (clearPin || delay > 0) setPin('')
    setTimeout(() => setShake(false), 450)
  }
  const fail = (checked: string) => {
    // A digit typed while verification was in flight must not be wiped
    // by the stale failure (and must not count as a fresh wrong try).
    if (pinRef.current !== checked) return
    wrongCheckedRef.current.delete(checked)
    countFail(true)
  }
  const deleteDigit = () => {
    if (waiting || freshWaiting()) return
    setVerifyError(false)
    const cur = pinRef.current
    // Backspacing a verified-wrong entry counts the try now; the pause
    // check would never fire for it.
    if (cur.length >= 4 && wrongCheckedRef.current.has(cur)) {
      wrongCheckedRef.current.delete(cur)
      countFail(false)
      if (pinRef.current === '') return // lockout cleared the entry
    }
    setPin(pinRef.current.slice(0, -1))
  }
  const verifyFailed = () => {
    // crypto.subtle unavailable (insecure context): a correct PIN must
    // not silently do nothing. Not counted as a wrong try.
    setVerifyError(true)
    setPin('')
  }
  const press = (d: string) => {
    if (waiting || freshWaiting() || pinRef.current.length >= 8) return
    setVerifyError(false)
    const next = pinRef.current + d
    setPin(next)
    if (next.length >= 4) {
      void verifyPasscode(next).then((ok) => {
        // Only the exact entry unlocks: typing past a correct shorter
        // PIN must not unlock on its prefix.
        if (ok && pinRef.current === next) succeed()
        else if (!ok) wrongCheckedRef.current.add(next)
      }).catch(() => { if (pinRef.current === next) verifyFailed() })
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Browser/OS shortcuts (Ctrl+1 tab switch, Cmd+Backspace…) are
      // not PIN entry.
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const d = normalizePinInput(e.key)
      if (/^[0-9]$/.test(d) && e.key.length === 1) press(d)
      else if (e.key === 'Backspace') deleteDigit()
      else if (e.key === 'Tab') {
        // Keep keyboard focus inside the pad.
        const keys = [...(lockRef.current?.querySelectorAll<HTMLElement>('.passcode-key:not(:disabled)') ?? [])]
        if (keys.length === 0) return
        const idx = keys.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        const next = e.shiftKey
          ? keys[(idx <= 0 ? keys.length : idx) - 1]
          : keys[(idx + 1) % keys.length]
        next.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])
  /* Check once the user stops typing (PIN may be 4–8 digits). The pause
     is generous so a slow 6–8 digit entry is not cleared mid-typing. */
  useEffect(() => {
    if (pin.length < 4 || waiting) return
    const checked = pin
    const t = setTimeout(() => {
      void verifyPasscode(checked).then((ok) => {
        if (ok) { if (pinRef.current === checked) succeed() }
        else fail(checked)
      }).catch(() => { if (pinRef.current === checked) verifyFailed() })
    }, pin.length >= 8 ? 60 : 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, waiting])
  return (
    <div className="passcode-lock" role="dialog" aria-modal="true" aria-label="Passcode ထည့်ပါ" ref={lockRef}>
      <div className="passcode-box">
        <span className="passcode-icon"><IconLockThin /></span>
        <strong>X Chat</strong>
        <p className="sheet-note">ဖွင့်ဖို့ passcode ထည့်ပါ</p>
        <div className={`passcode-dots ${shake ? 'shake' : ''}`} aria-live="polite"
          aria-label={pin.length ? `ဂဏန်း ${pin.length} လုံး ထည့်ပြီးပြီ` : 'ဂဏန်း မထည့်ရသေးဘူး'}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={pin.length > i ? 'filled' : ''} />
          ))}
          {pin.length > 4 && <span className="passcode-more">+{pin.length - 4}</span>}
        </div>
        {waiting ? (
          <p className="field-error" role="alert">
            Passcode မှားတာ များသွားပြီ။ {Math.ceil(waitMs / 1000)} စက္ကန့် စောင့်ပြီး ပြန်စမ်းပါ။
          </p>
        ) : verifyError ? (
          <p className="field-error" role="alert">Passcode စစ်လို့ မရဘူး။ ထပ်ထည့်ကြည့်ပါ။</p>
        ) : failedHere && <p className="field-error">Passcode မှားနေတယ်။ ပြန်စမ်းပါ။</p>}
        <div className="passcode-pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) => (
            k === '' ? <span key={i} /> : (
              <button key={i} type="button" className="passcode-key" disabled={waiting}
                aria-label={k === 'del' ? 'ဖျက်မယ်' : `ဂဏန်း ${k}`}
                onClick={() => (k === 'del' ? deleteDigit() : press(k))}>
                {k === 'del' ? <IconBackspace /> : k}
              </button>
            )
          ))}
        </div>
        <p className="sheet-note">Passcode မေ့သွားရင် browser data ရှင်းပြီး ပြန် login ဝင်ရမယ်။</p>
      </div>
    </div>
  )
}

/* ---------------- privacy visibility ---------------- */
type Visibility = 'everyone' | 'contacts' | 'nobody'
const VIS_LABELS: [Visibility, string][] = [
  ['everyone', 'လူတိုင်း'], ['contacts', 'အဆက်အသွယ်'], ['nobody', 'ဘယ်သူမှ'],
]
interface PrivacyItem {
  id: string; label: string; hint: string
  key: tl.TypeInputPrivacyKey
}
const PRIVACY_ITEMS: PrivacyItem[] = [
  { id: 'seen', label: 'နောက်ဆုံး online အချိန်', hint: 'ဘယ်သူတွေ မြင်ရမလဲ', key: { _: 'inputPrivacyKeyStatusTimestamp' } },
  { id: 'phone', label: 'ဖုန်းနံပါတ်', hint: 'ဘယ်သူတွေ မြင်ရမလဲ', key: { _: 'inputPrivacyKeyPhoneNumber' } },
  { id: 'photo', label: 'Profile ဓာတ်ပုံ', hint: 'ဘယ်သူတွေ မြင်ရမလဲ', key: { _: 'inputPrivacyKeyProfilePhoto' } },
  { id: 'bio', label: 'Bio (အကြောင်း)', hint: 'ဘယ်သူတွေ မြင်ရမလဲ', key: { _: 'inputPrivacyKeyAbout' } },
  { id: 'forwards', label: 'Forward လုပ်ရင် မူရင်းလင့်ခ်', hint: 'ကိုယ့် message ကို forward လုပ်ရင် ကိုယ့်အကောင့်ဆီ လင့်ခ် ပါမပါ', key: { _: 'inputPrivacyKeyForwards' } },
  { id: 'calls', label: 'ဖုန်းခေါ်ဆိုမှု', hint: 'ဘယ်သူတွေ ခေါ်လို့ရမလဲ', key: { _: 'inputPrivacyKeyPhoneCall' } },
  { id: 'invite', label: 'Group / Channel ဖိတ်ခေါ်မှု', hint: 'ဘယ်သူတွေ ထည့်လို့ရမလဲ', key: { _: 'inputPrivacyKeyChatInvite' } },
  { id: 'voice', label: 'အသံမက်ဆေ့ချ်', hint: 'ဘယ်သူတွေ ပို့လို့ရမလဲ', key: { _: 'inputPrivacyKeyVoiceMessages' } },
]

function baseVisibility(rules: tl.TypePrivacyRule[]): Visibility {
  return privacyBaseVisibility(rules.map((r) => r._))
}

/** Convert existing exception rules so changing the base rule keeps them. */
function exceptionRules(
  rules: tl.TypePrivacyRule[],
  users: tl.TypeUser[],
): { rules: tl.TypeInputPrivacyRule[]; lostUsers: number } {
  const byId = new Map<number, tl.RawUser>()
  for (const u of users) if (u._ === 'user') byId.set(u.id, u)
  const toInputUsers = (ids: number[]): tl.TypeInputUser[] =>
    ids.flatMap((id) => {
      const u = byId.get(id)
      return u?.accessHash
        ? [{ _: 'inputUser' as const, userId: id, accessHash: u.accessHash }]
        : []
    })
  const resolvable = new Set<number>()
  for (const [id, u] of byId) if (u.accessHash) resolvable.add(id)
  const lostUsers = unpreservedPrivacyExceptionUsers(
    rules.flatMap((r) => (r._ === 'privacyValueAllowUsers' || r._ === 'privacyValueDisallowUsers')
      ? [r.users] : []),
    resolvable,
  )
  const out: tl.TypeInputPrivacyRule[] = []
  for (const r of rules) {
    switch (r._) {
      case 'privacyValueAllowUsers': {
        const usersIn = toInputUsers(r.users)
        if (usersIn.length) out.push({ _: 'inputPrivacyValueAllowUsers', users: usersIn })
        break
      }
      case 'privacyValueDisallowUsers': {
        const usersIn = toInputUsers(r.users)
        if (usersIn.length) out.push({ _: 'inputPrivacyValueDisallowUsers', users: usersIn })
        break
      }
      case 'privacyValueAllowChatParticipants':
        out.push({ _: 'inputPrivacyValueAllowChatParticipants', chats: r.chats }); break
      case 'privacyValueDisallowChatParticipants':
        out.push({ _: 'inputPrivacyValueDisallowChatParticipants', chats: r.chats }); break
      case 'privacyValueAllowCloseFriends':
        out.push({ _: 'inputPrivacyValueAllowCloseFriends' }); break
      case 'privacyValueAllowPremium':
        out.push({ _: 'inputPrivacyValueAllowPremium' }); break
      case 'privacyValueAllowBots':
        out.push({ _: 'inputPrivacyValueAllowBots' }); break
      case 'privacyValueDisallowBots':
        out.push({ _: 'inputPrivacyValueDisallowBots' }); break
      case 'privacyValueDisallowContacts':
        out.push({ _: 'inputPrivacyValueDisallowContacts' }); break
      default: break
    }
  }
  return { rules: out, lostUsers }
}

interface BlockedItem { id: number; name: string; username: string | null; date: number }
interface SessionItem {
  hash: tl.Long; current: boolean; device: string; app: string
  platform: string; country: string; region: string; ip: string
  dateActive: number; dateCreated: number; official: boolean
}

function formatWhen(sec: number): string {
  if (!sec) return ''
  return formatDateTimeLabel(new Date(sec * 1000))
}

export function PrivacySecuritySection(props: {
  client: TgClient
  setError: (s: string | null) => void
  setNotice: (s: string | null) => void
  onLockNow: () => void
  part?: 'privacy' | 'devices'
}) {
  const [values, setValues] = useState<Record<string, Visibility | null>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [blocked, setBlocked] = useState<BlockedItem[] | null>(null)
  const [blockedError, setBlockedError] = useState(false)
  const [unblockBusy, setUnblockBusy] = useState<number | null>(null)
  const [blockedMore, setBlockedMore] = useState(false)
  const [blockedLoadingMore, setBlockedLoadingMore] = useState(false)
  const [sessions, setSessions] = useState<SessionItem[] | null>(null)
  const [sessionsError, setSessionsError] = useState(false)
  const [confirmHash, setConfirmHash] = useState<string | null>(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [passcodeOn, setPasscodeOn] = useState(hasPasscode())
  const [pinDraft, setPinDraft] = useState('')
  const [pinAgain, setPinAgain] = useState('')
  const [pinCurrent, setPinCurrent] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [autoLock, setAutoLock] = useState(autoLockMinutes())
  /* Synchronous latch: save/remove/auto-lock racing each other could
     resurrect a just-removed passcode (auto-lock writes the record back
     after remove) or report the wrong outcome. */
  const pinBusyRef = useRef(false)
  const [pinBusy, setPinBusy] = useState(false)
  const beginPinAction = () => {
    if (pinBusyRef.current) return false
    pinBusyRef.current = true; setPinBusy(true); setPinError(null)
    return true
  }
  const endPinAction = () => { pinBusyRef.current = false; setPinBusy(false) }
  /* Passcode added/removed/auto-lock changed in another tab: this
     section must not keep showing (and acting on) the stale state —
     e.g. offering "remove" for a passcode that is already gone, or
     saving a new PIN over one just set elsewhere without asking for
     its current PIN. Typed inputs are left alone. */
  useEffect(() => {
    const refresh = () => {
      if (pinBusyRef.current) return
      setPasscodeOn(hasPasscode())
      setAutoLock(autoLockMinutes())
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_PASSCODE) refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  /* Synchronous latches: busy state alone lets a same-tick double tap
     (or two fingers on two rows) fire two privacy writes / unblocks /
     session terminations that race each other. */
  const privacyBusyRef = useRef(false)
  const blockedBusyRef = useRef(false)
  const sessionBusyRef = useRef(false)
  const privacyLoadGenRef = useRef(0)
  /* Server-row offset for blocked paging (displayed rows exclude
     non-user peers, so blocked.length is the wrong offset). */
  const blockedOffsetRef = useRef(0)

  const loadPrivacy = async () => {
    const gen = ++privacyLoadGenRef.current
    setValues((prev) => Object.fromEntries(
      Object.entries(prev).filter(([, v]) => v !== null)))
    await Promise.all(PRIVACY_ITEMS.map(async (item) => {
      try {
        const res = await props.client.call({ _: 'account.getPrivacy', key: item.key })
        // A slower earlier load (or one started before a change below)
        // must not overwrite newer values.
        if (gen !== privacyLoadGenRef.current) return
        setValues((prev) => ({ ...prev, [item.id]: baseVisibility(res.rules) }))
      } catch {
        if (gen !== privacyLoadGenRef.current) return
        setValues((prev) => ({ ...prev, [item.id]: null }))
      }
    }))
  }
  const loadBlocked = async (more = false) => {
    if (blockedBusyRef.current) return
    blockedBusyRef.current = true
    const offset = more ? blockedOffsetRef.current : 0
    if (more) setBlockedLoadingMore(true)
    try {
      const res = await props.client.call({ _: 'contacts.getBlocked', offset, limit: 100 })
      const users = new Map<number, tl.RawUser>()
      for (const u of res.users) if (u._ === 'user') users.set(u.id, u)
      const items: BlockedItem[] = []
      for (const b of res.blocked) {
        if (b.peerId._ !== 'peerUser') continue
        const u = users.get(b.peerId.userId)
        const name = u
          ? [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : 'အသုံးပြုသူ')
          : 'အသုံးပြုသူ'
        items.push({ id: b.peerId.userId, name, username: u?.username ?? null, date: b.date })
      }
      blockedOffsetRef.current = offset + res.blocked.length
      setBlockedMore(res.blocked.length >= 100)
      setBlocked((prev) => offset === 0 ? items
        : [...(prev ?? []), ...items.filter((i) => !(prev ?? []).some((b) => b.id === i.id))])
      setBlockedError(false)
    } catch {
      // A failed later page keeps the pages already shown.
      if (offset === 0) { setBlocked([]); setBlockedError(true) }
      else props.setError('ပိတ်ထားသူစာရင်း နောက်ထပ် တင်လို့ မရဘူး။')
    } finally { blockedBusyRef.current = false; setBlockedLoadingMore(false) }
  }
  const loadSessions = async () => {
    try {
      const res = await props.client.call({ _: 'account.getAuthorizations' })
      setSessions(res.authorizations.map((a) => ({
        hash: a.hash, current: !!a.current,
        device: a.deviceModel || 'စက်ပစ္စည်း', app: a.appName || '',
        platform: [a.platform, a.systemVersion].filter(Boolean).join(' '),
        country: a.country || '', region: a.region || '', ip: a.ip || '',
        dateActive: a.dateActive, dateCreated: a.dateCreated, official: !!a.officialApp,
      })).sort((x, y) => Number(y.current) - Number(x.current) || y.dateActive - x.dateActive))
      setSessionsError(false)
    } catch { setSessions([]); setSessionsError(true) }
  }
  useEffect(() => {
    if (props.part === 'devices') void loadSessions()
    else { void loadPrivacy(); void loadBlocked() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const changeVisibility = async (item: PrivacyItem, v: Visibility) => {
    if (privacyBusyRef.current || values[item.id] === v) return
    privacyBusyRef.current = true
    // An in-flight load fetched the old value; it must not land after
    // this change and paint the old choice back.
    privacyLoadGenRef.current += 1
    setBusyId(item.id)
    const prev = values[item.id]
    setValues((p) => ({ ...p, [item.id]: v }))
    try {
      const current = await props.client.call({ _: 'account.getPrivacy', key: item.key })
      const base: tl.TypeInputPrivacyRule =
        v === 'everyone' ? { _: 'inputPrivacyValueAllowAll' }
          : v === 'contacts' ? { _: 'inputPrivacyValueAllowContacts' }
            : { _: 'inputPrivacyValueDisallowAll' }
      const converted = exceptionRules(current.rules, current.users)
      if (converted.lostUsers > 0) {
        // Sending the base rule without those exceptions would delete
        // them server-side. Refuse and keep the old choice.
        setValues((p) => ({ ...p, [item.id]: prev ?? null }))
        props.setError('သီးသန့်ခြွင်းချက်ထားတဲ့သူ တချို့ကို ထိန်းထားလို့ မရလို့ ဒီဆက်တင်ကို မပြောင်းဘဲ ထားလိုက်တယ်။ ခဏနေမှ ပြန်စမ်းပါ။')
        return
      }
      const exceptions = converted.rules
        // DisallowContacts only survives against an everyone base;
        // before AllowContacts/DisallowAll it would invert the choice.
        .filter((r) => v === 'everyone' || r._ !== 'inputPrivacyValueDisallowContacts')
      await props.client.call({
        _: 'account.setPrivacy', key: item.key,
        rules: orderPrivacyRules(exceptions, base),
      })
      props.setNotice(`${item.label} ဆက်တင် သိမ်းပြီးပြီ။`)
    } catch (e) {
      setValues((p) => ({ ...p, [item.id]: prev ?? null }))
      props.setError(errorToBurmese(e))
    } finally { privacyBusyRef.current = false; setBusyId(null) }
  }

  const unblock = async (item: BlockedItem) => {
    if (blockedBusyRef.current) return
    blockedBusyRef.current = true
    setUnblockBusy(item.id)
    try {
      await props.client.unblockUser(item.id)
      // Server list shifted up one; without this the next page skips
      // a blocked user. Sharing blockedBusyRef also stops an in-flight
      // page load from re-appending the just-unblocked row.
      blockedOffsetRef.current = adjustBlockedOffset(blockedOffsetRef.current, -1)
      setBlocked((prev) => (prev ?? []).filter((b) => b.id !== item.id))
      props.setNotice(`${item.name} ကို ပိတ်ထားတာ ဖြုတ်ပြီးပြီ။`)
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      blockedBusyRef.current = false; setUnblockBusy(null)
    }
  }

  const terminate = async (s: SessionItem) => {
    if (sessionBusyRef.current || s.current) return
    sessionBusyRef.current = true
    setSessionBusy(true)
    try {
      await props.client.call({ _: 'account.resetAuthorization', hash: s.hash })
      setSessions((prev) => (prev ?? []).filter((x) => x.hash !== s.hash))
      setConfirmHash((cur) => (cur === String(s.hash) ? null : cur))
      props.setNotice('အဲဒီ စက်ကနေ ထွက်ခိုင်းပြီးပြီ။')
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      sessionBusyRef.current = false; setSessionBusy(false)
    }
  }

  /* Wrong current-PIN guesses here share the lock screen's persisted
     lockout — otherwise an unlocked phone allows unlimited guessing
     to remove/change the passcode. */
  const checkCurrentPin = async (current: string): Promise<boolean> => {
    if (!passcodeOn) return true
    const wait = lockoutRemainingMs(readTries().until, Date.now())
    if (wait > 0) {
      setPinError(`Passcode မှားတာ များသွားပြီ။ ${Math.ceil(wait / 1000)} စက္ကန့် စောင့်ပြီး ပြန်စမ်းပါ။`)
      return false
    }
    let ok: boolean
    try { ok = await verifyPasscode(current) } catch {
      setPinError('Passcode စစ်လို့ မရဘူး။ ထပ်စမ်းကြည့်ပါ။')
      return false
    }
    if (ok) { writeTries({ fails: 0, until: 0 }); return true }
    const fails = readTries().fails + 1
    const delay = lockoutDelayMs(fails)
    writeTries({ fails, until: Date.now() + delay })
    setPinError(delay > 0
      ? `လက်ရှိ passcode မှားနေတယ်။ ${Math.ceil(delay / 1000)} စက္ကန့် စောင့်ပြီး ပြန်စမ်းပါ။`
      : 'လက်ရှိ passcode မှားနေတယ်။')
    return false
  }
  const savePin = async () => {
    const draft = pinDraft; const again = pinAgain; const current = pinCurrent
    if (!/^\d{4,8}$/.test(draft)) { setPinError('Passcode က ဂဏန်း ၄ လုံးကနေ ၈ လုံးအထိ ဖြစ်ရမယ်။'); return }
    if (draft !== again) { setPinError('Passcode နှစ်ခု မတူဘူး။ ပြန်စစ်ပါ။'); return }
    if (!beginPinAction()) return
    try {
      if (!(await checkCurrentPin(current))) return
      try {
        await savePasscode(draft, autoLock)
        // Verify the write landed and verifies (remove/auto-lock
        // already did; save reporting success for a record that is
        // not there would leave the app silently unlocked).
        if (!hasPasscode() || !(await verifyPasscode(draft))) {
          setPinError('Passcode သိမ်းလို့ မရဘူး။ Browser storage ကို စစ်ပါ။'); return
        }
      } catch { setPinError('Passcode သိမ်းလို့ မရဘူး။ Browser storage ကို စစ်ပါ။'); return }
      writeTries({ fails: 0, until: 0 })
      setPasscodeOn(true); setPinDraft(''); setPinAgain(''); setPinCurrent('')
      props.setNotice('Passcode သတ်မှတ်ပြီးပြီ။ App ပြန်ဖွင့်ရင် တောင်းမယ်။')
    } finally { endPinAction() }
  }
  const removePin = async () => {
    const current = pinCurrent
    if (!beginPinAction()) return
    try {
      if (!(await checkCurrentPin(current))) return
      try { localStorage.removeItem(LS_PASSCODE) } catch { /* verified below */ }
      if (hasPasscode()) {
        setPinError('Passcode ဖြုတ်လို့ မရဘူး။ Browser storage ကို စစ်ပါ။')
        return
      }
      writeTries({ fails: 0, until: 0 })
      // Reset auto-lock too: re-adding a PIN in this same section
      // otherwise silently inherited the removed passcode's delay
      // (the segmented control is hidden while no passcode is set).
      setPasscodeOn(false); setAutoLock(5)
      setPinDraft(''); setPinAgain(''); setPinCurrent('')
      props.setNotice('Passcode ဖြုတ်ပြီးပြီ။')
    } finally { endPinAction() }
  }
  const changeAutoLock = async (min: number) => {
    if (min === autoLock) return
    // Weakening auto-lock (e.g. to 30 min) needs the current PIN, same
    // as changing/removing it — an unlocked phone alone is not enough.
    const current = pinCurrent
    if (!current) { setPinError('ပြောင်းဖို့ လက်ရှိ passcode အရင် ထည့်ပါ။'); return }
    if (!beginPinAction()) return
    try {
      if (!(await checkCurrentPin(current))) return
      const rec = readPasscode()
      if (!rec) { setPasscodeOn(false); return }
      try {
        localStorage.setItem(LS_PASSCODE, JSON.stringify({ ...rec, autoLockMin: sanitizeAutoLockMin(min) }))
      } catch { setPinError('သိမ်းလို့ မရဘူး။ Browser storage ကို စစ်ပါ။'); return }
      if (autoLockMinutes() !== sanitizeAutoLockMin(min)) {
        setPinError('သိမ်းလို့ မရဘူး။ Browser storage ကို စစ်ပါ။'); return
      }
      setAutoLock(min); setPinCurrent('')
      props.setNotice('အလိုအလျောက် ပြန်ပိတ်ချိန် ပြောင်းပြီးပြီ။')
    } finally { endPinAction() }
  }

  return (
    <>
      {props.part !== 'devices' && (<>
      <p className="sheet-section">ကိုယ်ရေးကိုယ်တာ လုံခြုံရေး</p>
      <p className="sheet-note">ခြွင်းချက်အနေနဲ့ သီးသန့်ခွင့်ပြုထားတဲ့သူတွေ ရှိရင် အဲဒီစာရင်း မပျက်အောင် ထိန်းထားပေးမယ်။</p>
      {PRIVACY_ITEMS.some((i) => values[i.id] === undefined) && (
        <p className="list-status" role="status">လက်ရှိ ဆက်တင်တွေ တင်နေတယ်…</p>
      )}
      {PRIVACY_ITEMS.some((i) => values[i.id] === null) && (
        <>
          <p className="field-error">ဆက်တင်တချို့ တင်လို့ မရဘူး။ အဲဒါတွေကို ပြောင်းလို့ မရသေးဘူး။</p>
          <button type="button" className="btn-secondary" onClick={() => void loadPrivacy()}>
            ပြန်တင်မယ်</button>
        </>
      )}
      {PRIVACY_ITEMS.map((item) => (
        <div key={item.id} className="privacy-row" aria-busy={values[item.id] === undefined || busyId === item.id}>
          <span className="toggle-main">
            <strong>{item.label}</strong>
            <span>{values[item.id] === undefined ? 'တင်နေတယ်…'
              : values[item.id] === null ? 'တင်လို့ မရဘူး' : item.hint}</span>
          </span>
          <div className={`segmented privacy-segmented${values[item.id] === undefined ? ' segmented-loading' : ''}`}
            role="radiogroup" aria-label={item.label}>
            {VIS_LABELS.map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={values[item.id] === v}
                className={values[item.id] === v ? 'active' : ''}
                disabled={busyId !== null || values[item.id] === undefined || values[item.id] === null}
                onClick={() => void changeVisibility(item, v)}>{label}</button>
            ))}
          </div>
        </div>
      ))}

      <p className="sheet-section">ပိတ်ထားသူများ</p>
      {blocked === null && <p className="list-status" role="status">တင်နေတယ်…</p>}
      {blockedError && (<>
        <p className="field-error">ပိတ်ထားသူစာရင်း တင်လို့ မရဘူး။</p>
        <button type="button" className="btn-secondary"
          onClick={() => { setBlocked(null); void loadBlocked() }}>ပြန်တင်မယ်</button>
      </>)}
      {!blockedError && blocked?.length === 0 && <p className="sheet-note">ပိတ်ထားတဲ့သူ မရှိဘူး။</p>}
      {blocked?.map((b) => (
        <div key={b.id} className="privacy-row">
          <span className="toggle-main">
            <strong>{b.name}</strong>
            <span>{b.username ? `@${b.username} · ` : ''}{formatWhen(b.date)} က ပိတ်ထားတယ်</span>
          </span>
          <button type="button" className="btn-secondary inline-btn"
            disabled={unblockBusy !== null || blockedLoadingMore}
            onClick={() => void unblock(b)}>
            {unblockBusy === b.id ? 'ခဏစောင့်ပါ…' : 'ပိတ်တာ ဖြုတ်မယ်'}</button>
        </div>
      ))}
      {blockedMore && !blockedError && (
        <button type="button" className="btn-secondary"
          disabled={blockedLoadingMore || unblockBusy !== null}
          onClick={() => void loadBlocked(true)}>
          {blockedLoadingMore ? 'တင်နေတယ်…' : 'နောက်ထပ် ပြမယ်'}</button>
      )}

      </>)}
      {props.part !== 'privacy' && (<>
      <p className="sheet-section">ဝင်ထားတဲ့ စက်များ</p>
      {sessions === null && <p className="list-status" role="status">တင်နေတယ်…</p>}
      {sessionsError && (<>
        <p className="field-error">စက်စာရင်း တင်လို့ မရဘူး။</p>
        <button type="button" className="btn-secondary"
          onClick={() => { setSessions(null); void loadSessions() }}>ပြန်တင်မယ်</button>
      </>)}
      {!sessionsError && sessions?.length === 0 && <p className="sheet-note">ဝင်ထားတဲ့ စက် မတွေ့ဘူး။</p>}
      {sessions?.map((s) => {
        const label = prettyDevice(s.device, s.app, s.platform)
        const place = [s.region, s.country].filter(Boolean).join(', ')
        return (
        <div key={String(s.hash)} className="privacy-row session-row">
          <span className="toggle-main">
            <strong>{label.title}{s.current && <span className="session-current">ဒီစက်</span>}</strong>
            {(label.sub || place) && (
              <span>{[label.sub, place].filter(Boolean).join(' · ')}</span>
            )}
            <span>နောက်ဆုံး သုံးခဲ့တာ {formatWhen(s.dateActive)}</span>
          </span>
          {!s.current && (confirmHash === String(s.hash) ? (
            <span className="session-confirm">
              <button type="button" className="btn-secondary inline-btn danger-text" disabled={sessionBusy}
                onClick={() => void terminate(s)}>သေချာတယ်၊ ထွက်ခိုင်းမယ်</button>
              <button type="button" className="btn-ghost" disabled={sessionBusy}
                onClick={() => setConfirmHash(null)}>မလုပ်တော့ဘူး</button>
            </span>
          ) : (
            <button type="button" className="btn-secondary inline-btn danger-text" disabled={sessionBusy}
              onClick={() => setConfirmHash(String(s.hash))}>ထွက်ခိုင်းမယ်</button>
          ))}
        </div>
        )
      })}

      </>)}
      {props.part !== 'devices' && (<>
      <p className="sheet-section">Passcode ပိတ်ထားခြင်း</p>
      <p className="sheet-note">
        ဒီ browser ထဲက X Chat ကိုပဲ ပိတ်တာပါ။ Passcode ကို ဒီစက်ထဲမှာပဲ သိမ်းထားပြီး
        ဘယ်ကိုမှ မပို့ဘူး။
      </p>
      {passcodeOn && (
        <label className="sheet-label">လက်ရှိ passcode
          <input className="sheet-input" type="password" inputMode="numeric" autoComplete="current-password"
            maxLength={8} value={pinCurrent} disabled={pinBusy}
            onChange={(e) => setPinCurrent(normalizePinInput(e.target.value))} /></label>
      )}
      {pinError && <p className="field-error">{pinError}</p>}
      {passcodeOn ? (
        <>
          <p className="appearance-label">အလိုအလျောက် ပြန်ပိတ်ချိန်</p>
          <div className="segmented" role="radiogroup" aria-label="အလိုအလျောက် ပြန်ပိတ်ချိန်">
            {([[0, 'ချက်ချင်း'], [1, '၁ မိနစ်'], [5, '၅ မိနစ်'], [30, '၃၀ မိနစ်']] as [number, string][]).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={autoLock === v}
                className={autoLock === v ? 'active' : ''} disabled={pinBusy}
                onClick={() => void changeAutoLock(v)}>{label}</button>
            ))}
          </div>
          <button type="button" className="btn-secondary" disabled={pinBusy} onClick={props.onLockNow}>အခု ပိတ်မယ်</button>
          <p className="appearance-label">Passcode ပြောင်းမယ်</p>
        </>
      ) : null}
      <label className="sheet-label">Passcode အသစ် (ဂဏန်း ၄–၈ လုံး)
        <input className="sheet-input" type="password" inputMode="numeric" autoComplete="new-password"
          maxLength={8} value={pinDraft} disabled={pinBusy}
          onChange={(e) => setPinDraft(normalizePinInput(e.target.value))} /></label>
      <label className="sheet-label">Passcode ထပ်ရိုက်ပါ
        <input className="sheet-input" type="password" inputMode="numeric" autoComplete="new-password"
          maxLength={8} value={pinAgain} disabled={pinBusy}
          onChange={(e) => setPinAgain(normalizePinInput(e.target.value))} /></label>
      <button type="button" className="btn-primary" disabled={pinBusy || !pinDraft || !pinAgain || (passcodeOn && !pinCurrent)}
        onClick={() => void savePin()}>
        {passcodeOn ? 'Passcode ပြောင်းမယ်' : 'Passcode သတ်မှတ်မယ်'}</button>
      {passcodeOn && (
        <button type="button" className="btn-ghost danger-text" disabled={pinBusy || !pinCurrent} onClick={() => void removePin()}>Passcode ဖြုတ်မယ်</button>
      )}
      </>)}
    </>
  )
}
