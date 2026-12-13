import { useEffect, useRef, useState } from 'react'
import {
  activeSlot, addAccountAndReload, canAddAccount, hasKnownSessionFor, loadAccounts,
  removeAccount, switchAccountAndReload, type AccountSlot,
} from './accountStore'
import { initials, initialsScale } from './avatarcore'
import { isEmptySlot, maskPhone } from './accountcore'

export { recordActiveAccount, draftsKey, hasKnownSession, markKnownSession, clearKnownSession, lastKnownAccountId } from './accountStore'

const IconCheckThin = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
)
const IconPlusThin = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
)
const IconSwitchThin = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 4 3 8l4 4" /><path d="M3 8h13" /><path d="m17 12 4 4-4 4" /><path d="M21 16H8" /></svg>
)

function subLabel(a: AccountSlot): string {
  if (a.username) return `@${a.username}`
  if (a.phone) return maskPhone(a.phone)
  // Never signed into (add-account abandoned): do not claim signed in.
  if (isEmptySlot(a, hasKnownSessionFor(a.slot))) return 'မဝင်ရသေးဘူး'
  return 'ဝင်ထားပြီးသား အကောင့်'
}


/* Settings section: switch between accounts kept on this device. */
export function AccountsSection() {
  const [list, setList] = useState<AccountSlot[]>(() => loadAccounts())
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removeError, setRemoveError] = useState(false)
  const [switchError, setSwitchError] = useState(false)
  // Synchronous latch: state-only busy let a same-tick two-finger tap
  // switch AND remove/add (double add created two empty slots before
  // the reload landed).
  const busyRef = useRef(false)
  const active = activeSlot()

  // recordActiveAccount / another tab can change the list after mount;
  // a stale list hid the just-recorded label and lied about the cap.
  useEffect(() => {
    const refresh = () => {
      const next = loadAccounts()
      setList(next)
      // Slot removed / switched into from another tab: an armed confirm
      // (and its warning note) must not linger over a gone/active row.
      setConfirmRemove((cur) => (cur && next.some((a) => a.slot === cur) && cur !== activeSlot() ? cur : null))
    }
    const onVis = () => { if (document.visibilityState === 'visible') refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const doSwitch = (slot: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setSwitchError(false)
    if (!switchAccountAndReload(slot)) {
      busyRef.current = false
      setBusy(false)
      setSwitchError(true)
    }
  }

  const doAdd = () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setSwitchError(false)
    if (!addAccountAndReload()) {
      busyRef.current = false
      setBusy(false)
      setSwitchError(true)
    }
  }

  const doRemove = async (slot: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setRemoveError(false)
    try {
      const ok = await removeAccount(slot)
      setList(loadAccounts())
      if (ok) setConfirmRemove(null)
      else setRemoveError(true)
    } catch {
      setRemoveError(true)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <>
      <p className="sheet-section">အကောင့်များ</p>
      <p className="sheet-note">အကောင့် ၄ ခုအထိ ဒီ device ထဲမှာ ထားပြီး တစ်ခုနဲ့တစ်ခု ပြောင်းသုံးနိုင်တယ်။ ပြောင်းလိုက်ရင် app ပြန်ဖွင့်ပြီး အဲဒီအကောင့်နဲ့ ဝင်ပေးမယ်။</p>
      <div className="account-list">
        {list.map((a) => {
          const isActive = a.slot === active
          return (
            <div key={a.slot} className={`account-row${isActive ? ' active' : ''}`}>
              <button type="button" className="account-main" disabled={isActive || busy}
                aria-label={isActive ? `${a.label} (လက်ရှိ သုံးနေတယ်)` : `${a.label} သို့ ပြောင်းမယ်`}
                onClick={() => doSwitch(a.slot)}>
                <span className="account-avatar" aria-hidden="true" style={{ fontSize: Math.round(44 * initialsScale(initials(a.label))) }}>{initials(a.label)}</span>
                <span className="toggle-main">
                  <strong>{a.label}</strong>
                  <span>{isActive ? 'လက်ရှိ သုံးနေတယ်' : subLabel(a)}</span>
                </span>
                {isActive ? <span className="account-check"><IconCheckThin /></span>
                  : <span className="account-switch"><IconSwitchThin /></span>}
              </button>
              {!isActive && (confirmRemove === a.slot ? (
                <span className="account-confirm">
                  <button type="button" className="btn-secondary inline-btn danger-text" disabled={busy}
                    onClick={() => void doRemove(a.slot)}>ဖျက်မယ်</button>
                  <button type="button" className="btn-secondary inline-btn" disabled={busy}
                    onClick={() => setConfirmRemove(null)}>မဖျက်ဘူး</button>
                </span>
              ) : (
                <button type="button" className="btn-ghost account-remove" disabled={busy}
                  aria-label={`${a.label} ကို ဒီ device က ဖျက်မယ်`}
                  onClick={() => setConfirmRemove(a.slot)}>ဖျက်</button>
              ))}
            </div>
          )
        })}
      </div>
      {confirmRemove && (
        <p className="sheet-note">ဖျက်လိုက်ရင် အဲဒီအကောင့်ရဲ့ ဒီ device ပေါ်က ဝင်ထားမှုပဲ ပျက်မယ်။ တခြား device တွေမှာ ဝင်ထားတာ မပျက်ဘူး။</p>
      )}
      {switchError && (
        <p className="sheet-note" role="alert">အကောင့် ပြောင်း/ထည့်လို့ မရသေးဘူး။ device storage ပြည့်နေလား စစ်ပြီး ပြန်စမ်းကြည့်ပါ။</p>
      )}
      {removeError && (
        <p className="sheet-note" role="alert">ဖျက်လို့ မရသေးဘူး။ တခြား tab မှာ ဒီ app ဖွင့်ထားရင် ပိတ်ပြီး ပြန်ဖျက်ကြည့်ပါ။</p>
      )}
      {canAddAccount() ? (
        <button type="button" className="btn-secondary account-add" disabled={busy} onClick={doAdd}>
          <IconPlusThin /> အကောင့် အသစ် ထည့်မယ်
        </button>
      ) : (
        <p className="sheet-note">အကောင့် ၄ ခု ပြည့်နေပြီ။ အသစ်ထည့်ချင်ရင် မသုံးတော့တဲ့ အကောင့်တစ်ခုကို အရင် ဖျက်ပါ။</p>
      )}
    </>
  )
}

/* On the login screen: jump back to an account already kept on this device.
   Disabled mid-login (code/password/QR in flight): switching reloads the
   page and would silently throw away the flow in progress. */
export function AuthAccountSwitcher({ disabled = false }: { disabled?: boolean }) {
  const [error, setError] = useState(false)
  const latchRef = useRef(false)
  const list = loadAccounts()
  const active = activeSlot()
  // Empty never-signed-in slots are not a way back to an account.
  const others = list.filter((a) => a.slot !== active && !isEmptySlot(a, hasKnownSessionFor(a.slot)))
  if (others.length === 0) return null
  return (
    <div className="auth-accounts">
      <div className="auth-divider"><span>ဒီ device မှာ ဝင်ထားပြီးသား</span></div>
      {others.map((a) => (
        <button key={a.slot} type="button" className="auth-account-row" disabled={disabled}
          aria-label={`${a.label} သို့ ပြန်သွားမယ်`}
          onClick={() => {
            if (latchRef.current) return
            latchRef.current = true
            setError(false)
            if (!switchAccountAndReload(a.slot)) { latchRef.current = false; setError(true) }
          }}>
          <span className="account-avatar" aria-hidden="true"
            style={{ fontSize: Math.round(44 * initialsScale(initials(a.label))) }}>
            {initials(a.label)}
          </span>
          <span className="auth-account-main">
            <strong>{a.label}</strong>
            <span>{subLabel(a)}</span>
          </span>
          <span className="auth-account-chev" aria-hidden="true">›</span>
        </button>
      ))}
      {error && <p className="sheet-note" role="alert">အကောင့် ပြောင်းလို့ မရသေးဘူး။ device storage ပြည့်နေလား စစ်ပြီး ပြန်စမ်းကြည့်ပါ။</p>}
    </div>
  )
}
