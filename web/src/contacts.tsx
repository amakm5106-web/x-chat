import { useRef, useState, type KeyboardEvent } from 'react'
import { errorToBurmese, type TgClient, type User } from './telegram'
import { contactPhone } from './authcore'

/* Contact management: add by phone number, add/edit/delete existing contacts.
   All actions go through the real account only when the user taps them. */

type Notify = {
  setError: (s: string | null) => void
  setNotice: (s: string | null) => void
}

/* Enter submits a contact form (IME composition Enter must not). */
function enterSubmit(action: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault(); action()
    }
  }
}

function SharePhoneToggle(props: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span className="toggle-main">
        <strong>ကိုယ့်ဖုန်းနံပါတ် မျှဝေမယ်</strong>
        <span>ဖွင့်ထားရင် သူက ကိုယ့်ဖုန်းနံပါတ်ကို မြင်ရမယ်</span>
      </span>
      <input type="checkbox" className="toggle-input" checked={props.checked} disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-switch" aria-hidden="true" />
    </label>
  )
}

/* ---- add a brand-new contact by phone number (in New Chat sheet) ---- */
export function AddContactSection(props: Notify & {
  client: TgClient
  onAdded: () => void
  /* Opened straight from the + menu's "အဆက်အသွယ် ထည့်မယ်":
     the form starts open instead of behind another tap. */
  autoOpen?: boolean
}) {
  const [open, setOpen] = useState(!!props.autoOpen)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  // Synchronous latch: state-only busy let a same-tick double tap
  // (before re-render) fire the action twice.
  const busyRef = useRef(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const submit = async () => {
    if (busyRef.current) return
    const first = firstName.trim()
    if (!first) { setLocalError('နာမည် ထည့်ပေးပါ။'); return }
    const normalized = contactPhone(phone)
    if (!normalized) {
      setLocalError('ဖုန်းနံပါတ် ပုံစံ မမှန်ဘူး။ 09… (သို့) +95… ပုံစံနဲ့ ထည့်ပါ။')
      return
    }
    busyRef.current = true
    setBusy(true); setLocalError(null)
    try {
      const res = await props.client.importContacts([{
        phone: normalized, firstName: first, lastName: lastName.trim(),
      }])
      if (res.imported.length === 0) {
        if (res.retryContacts.length > 0) {
          setLocalError('အခုချိန် ထည့်လို့မရသေးဘူး။ ခဏနေမှ ထပ်စမ်းပါ။')
        } else {
          setLocalError('ဒီဖုန်းနံပါတ်နဲ့ အကောင့် ရှာမတွေ့ဘူး။ နံပါတ် မှားနေတာ (သို့) သူက ဖုန်းနံပါတ် ဖျောက်ထားတာ ဖြစ်နိုင်တယ်။')
        }
        return
      }
      props.setNotice(`${first} ကို အဆက်အသွယ်ထဲ ထည့်ပြီးပြီ။`)
      setFirstName(''); setLastName(''); setPhone(''); setOpen(false)
      props.onAdded()
    } catch (e) {
      setLocalError(errorToBurmese(e))
    } finally { busyRef.current = false; setBusy(false) }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        ဖုန်းနံပါတ်နဲ့ အဆက်အသွယ် အသစ် ထည့်မယ်
      </button>
    )
  }
  return (
    <div className="contact-form">
      <label className="sheet-label">နာမည်
        <input className="sheet-input" value={firstName} maxLength={64} disabled={busy}
          autoFocus={props.autoOpen}
          onChange={(e) => setFirstName(e.target.value)} onKeyDown={enterSubmit(() => void submit())} placeholder="နာမည်" /></label>
      <label className="sheet-label">နာမည် နောက်ပိုင်း (မထည့်လည်းရ)
        <input className="sheet-input" value={lastName} maxLength={64} disabled={busy}
          onChange={(e) => setLastName(e.target.value)} onKeyDown={enterSubmit(() => void submit())} placeholder="နာမည် နောက်ပိုင်း" /></label>
      <label className="sheet-label">ဖုန်းနံပါတ်
        <input className="sheet-input" value={phone} inputMode="tel" autoComplete="tel" disabled={busy}
          onChange={(e) => setPhone(e.target.value)} onKeyDown={enterSubmit(() => void submit())} placeholder="09… (သို့) +95…" /></label>
      {localError && <p className="field-error" role="alert">{localError}</p>}
      <div className="folder-edit-actions">
        <button type="button" className="btn-secondary" disabled={busy}
          onClick={() => { setOpen(false); setLocalError(null) }}>မလုပ်တော့ဘူး</button>
        <button type="button" className="btn-primary" disabled={busy || !firstName.trim() || !phone.trim()}
          onClick={() => void submit()}>
          {busy ? 'ထည့်နေတယ်…' : 'အဆက်အသွယ် ထည့်မယ်'}</button>
      </div>
    </div>
  )
}

/* ---- edit name / delete panel under a contact row ---- */
export function ContactManagePanel(props: Notify & {
  client: TgClient
  contact: User
  onChanged: () => void
  onClose: () => void
}) {
  const [firstName, setFirstName] = useState(props.contact.firstName ?? '')
  const [lastName, setLastName] = useState(props.contact.lastName ?? '')
  const [busy, setBusy] = useState(false)
  // Synchronous latch: state-only busy let a same-tick double tap
  // (before re-render) fire the action twice.
  const busyRef = useRef(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const dirty = firstName.trim() !== (props.contact.firstName ?? '')
    || lastName.trim() !== (props.contact.lastName ?? '')

  const save = async () => {
    if (busyRef.current || !firstName.trim()) return
    busyRef.current = true
    setBusy(true); setLocalError(null)
    try {
      await props.client.addContact({
        userId: props.contact,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: props.contact.phoneNumber ?? undefined,
      })
      props.setNotice('အဆက်အသွယ် နာမည် ပြင်ပြီးပြီ။')
      props.onChanged(); props.onClose()
    } catch (e) { setLocalError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }
  const remove = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setLocalError(null)
    try {
      await props.client.deleteContacts(props.contact)
      props.setNotice(`${props.contact.displayName} ကို အဆက်အသွယ်ထဲက ဖြုတ်ပြီးပြီ။ Chat ကတော့ ကျန်နေဦးမယ်။`)
      props.onChanged(); props.onClose()
    } catch (e) { setLocalError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <div className="contact-form contact-manage">
      <label className="sheet-label">နာမည်
        <input className="sheet-input" value={firstName} maxLength={64} disabled={busy}
          onChange={(e) => setFirstName(e.target.value)}
          onKeyDown={enterSubmit(() => { if (!confirmDelete && dirty) void save() })} /></label>
      <label className="sheet-label">နာမည် နောက်ပိုင်း
        <input className="sheet-input" value={lastName} maxLength={64} disabled={busy}
          onChange={(e) => setLastName(e.target.value)}
          onKeyDown={enterSubmit(() => { if (!confirmDelete && dirty) void save() })} /></label>
      {props.contact.phoneNumber && (
        <p className="sheet-note">+{props.contact.phoneNumber}</p>
      )}
      {localError && <p className="field-error" role="alert">{localError}</p>}
      {confirmDelete ? (
        <>
          <p className="sheet-note">
            {props.contact.displayName} ကို အဆက်အသွယ်ထဲက ဖြုတ်မှာ သေချာလား။ Chat history မပျက်ဘူး။
          </p>
          <div className="folder-edit-actions">
            <button type="button" className="btn-secondary" disabled={busy}
              onClick={() => setConfirmDelete(false)}>မဖြုတ်တော့ဘူး</button>
            <button type="button" className="btn-primary contact-danger-btn" disabled={busy}
              onClick={() => void remove()}>
              {busy ? 'ဖြုတ်နေတယ်…' : 'ဖြုတ်မယ်'}</button>
          </div>
        </>
      ) : (
        <div className="folder-edit-actions">
          <button type="button" className="btn-secondary danger-text" disabled={busy}
            onClick={() => setConfirmDelete(true)}>အဆက်အသွယ် ဖြုတ်မယ်</button>
          <button type="button" className="btn-primary" disabled={busy || !firstName.trim() || !dirty}
            onClick={() => void save()}>
            {busy ? 'သိမ်းနေတယ်…' : 'နာမည် သိမ်းမယ်'}</button>
        </div>
      )}
    </div>
  )
}

/* ---- add / manage this person from their profile (Peer Info sheet) ---- */
export function PeerContactSection(props: Notify & {
  client: TgClient
  peer: User
}) {
  const peer = props.peer
  const [isContact, setIsContact] = useState(peer.isContact)
  const [open, setOpen] = useState(false)
  const [firstName, setFirstName] = useState(peer.firstName ?? '')
  const [lastName, setLastName] = useState(peer.lastName ?? '')
  const [sharePhone, setSharePhone] = useState(false)
  const [savedName, setSavedName] = useState({ first: peer.firstName ?? '', last: peer.lastName ?? '' })
  const [busy, setBusy] = useState(false)
  // Synchronous latch: state-only busy let a same-tick double tap
  // (before re-render) fire the action twice.
  const busyRef = useRef(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  if (peer.isSelf || peer.isBot || peer.isDeleted) return null

  const add = async () => {
    if (busyRef.current || !firstName.trim()) return
    // Enter key reaches here even when the save button is disabled
    // for "unchanged" — don't re-save (and re-notice) the same name.
    if (isContact && firstName.trim() === savedName.first
      && lastName.trim() === savedName.last) return
    busyRef.current = true
    setBusy(true); setLocalError(null)
    try {
      await props.client.addContact({
        userId: peer,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: peer.phoneNumber ?? undefined,
        sharePhone,
      })
      setIsContact(true); setOpen(false)
      setSavedName({ first: firstName.trim(), last: lastName.trim() })
      props.setNotice(`${firstName.trim()} ကို အဆက်အသွယ်ထဲ ထည့်ပြီးပြီ။`)
    } catch (e) { setLocalError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }
  const remove = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setLocalError(null)
    try {
      await props.client.deleteContacts(peer)
      setIsContact(false); setConfirmDelete(false); setOpen(false); setSharePhone(false)
      props.setNotice('အဆက်အသွယ်ထဲက ဖြုတ်ပြီးပြီ။ Chat ကတော့ ကျန်နေဦးမယ်။')
    } catch (e) { setLocalError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <>
      <p className="sheet-section">အဆက်အသွယ်</p>
      {isContact && !open && (
        <>
          <p className="sheet-note">
            အဆက်အသွယ်ထဲမှာ ရှိတယ်{peer.isMutualContact ? ' · နှစ်ဖက်စလုံး အဆက်အသွယ် ရှိတယ်' : ''}။
          </p>
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
            နာမည် ပြင်မယ် / ဖြုတ်မယ်
          </button>
        </>
      )}
      {!isContact && !open && (
        <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
          အဆက်အသွယ်ထဲ ထည့်မယ်
        </button>
      )}
      {open && (
        <div className="contact-form">
          <label className="sheet-label">နာမည်
            <input className="sheet-input" value={firstName} maxLength={64} disabled={busy}
              onChange={(e) => setFirstName(e.target.value)}
              onKeyDown={enterSubmit(() => { if (!confirmDelete) void add() })} /></label>
          <label className="sheet-label">နာမည် နောက်ပိုင်း (မထည့်လည်းရ)
            <input className="sheet-input" value={lastName} maxLength={64} disabled={busy}
              onChange={(e) => setLastName(e.target.value)}
              onKeyDown={enterSubmit(() => { if (!confirmDelete) void add() })} /></label>
          {!isContact && <SharePhoneToggle checked={sharePhone} disabled={busy} onChange={setSharePhone} />}
          {localError && <p className="field-error" role="alert">{localError}</p>}
          {confirmDelete ? (
            <>
              <p className="sheet-note">အဆက်အသွယ်ထဲက ဖြုတ်မှာ သေချာလား။ Chat history မပျက်ဘူး။</p>
              <div className="folder-edit-actions">
                <button type="button" className="btn-secondary" disabled={busy}
                  onClick={() => setConfirmDelete(false)}>မဖြုတ်တော့ဘူး</button>
                <button type="button" className="btn-primary contact-danger-btn" disabled={busy}
                  onClick={() => void remove()}>
                  {busy ? 'ဖြုတ်နေတယ်…' : 'ဖြုတ်မယ်'}</button>
              </div>
            </>
          ) : (
            <div className="folder-edit-actions">
              {isContact
                ? <button type="button" className="btn-secondary danger-text" disabled={busy}
                    onClick={() => setConfirmDelete(true)}>ဖြုတ်မယ်</button>
                : <button type="button" className="btn-secondary" disabled={busy}
                    onClick={() => setOpen(false)}>မလုပ်တော့ဘူး</button>}
              <button type="button" className="btn-primary"
                disabled={busy || !firstName.trim() || (isContact
                  && firstName.trim() === savedName.first
                  && lastName.trim() === savedName.last)}
                onClick={() => void add()}>
                {busy ? 'သိမ်းနေတယ်…' : isContact ? 'နာမည် သိမ်းမယ်' : 'ထည့်မယ်'}</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
