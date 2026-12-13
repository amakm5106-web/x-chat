import { useEffect, useRef, useState } from 'react'
import { useBackLayer } from './backnav'
import {
  ONLINE_SCHEDULE_MS, isOnlineScheduledDate, yangonInputValue,
  schedulePresetDate, parseCustomSchedule, resolveEditScheduleDate,
  scheduledEditTextError, pruneScheduledSelection,
  type SchedulePreset,
} from './schedulecore'
import { errorToBurmese, mediaLabel, previewText, type Message, type Peer, type TgClient } from './telegram'
import { parseFormatting } from './formatcore'

export type ScheduleChoice = Date | 'online'

const IconClose = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
)
const IconClock = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
)

export { formatYangon } from './appcore'
import { formatYangon } from './appcore'

/* ---------------- schedule picker ---------------- */
export function SchedulePickerSheet(props: {
  allowOnline: boolean
  onClose: () => void
  onPick: (choice: ScheduleChoice) => void
}) {
  const pickedRef = useRef(false)
  const [picked, setPicked] = useState(false)
  const pick = (choice: ScheduleChoice) => {
    if (pickedRef.current) return
    pickedRef.current = true; setPicked(true)
    props.onPick(choice)
  }
  // Re-render each half minute so preset labels and the custom-input
  // minimum stay honest while the sheet sits open (the tap already
  // recomputed, but the displayed time went stale).
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 30000)
    return () => window.clearInterval(t)
  }, [])
  const [custom, setCustom] = useState(() => yangonInputValue(new Date(Date.now() + 60 * 60000)))
  const [customError, setCustomError] = useState<string | null>(null)
  // Labels/dates render fresh; the tap recomputes too, so a sheet left
  // open past the hour never schedules a preset into the past.
  const options: { label: string; kind: SchedulePreset }[] = [
    { label: 'နောက် ၁ နာရီ', kind: 'hour' },
    { label: 'မနက်ဖြန် မနက် ၉ နာရီ', kind: 'tomorrow' },
    { label: 'နောက်အပတ် မနက် ၉ နာရီ', kind: 'week' },
  ]
  const pickCustom = () => {
    const date = parseCustomSchedule(custom, new Date())
    if (!date) {
      setCustomError('အနာဂတ် အချိန်တစ်ခု ရွေးပေးပါ။ မြန်မာစံတော်ချိန် အခုအချိန်ထက် နောက်ကျရမယ်။')
      return
    }
    pick(date)
  }
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>အချိန်သတ်မှတ် ပို့မယ်</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <p className="sheet-note">သတ်မှတ်ထားတဲ့ အချိန်ရောက်မှ အလိုအလျောက် ပို့ပေးမယ်။ အချိန်တွေကို မြန်မာစံတော်ချိန်နဲ့ ပြထားတယ်။</p>
        <div className="schedule-options">
          {options.map((o) => (
            <button key={o.label} type="button" className="schedule-option" disabled={picked} onClick={() => pick(schedulePresetDate(o.kind, new Date()))}>
              <span className="schedule-option-icon"><IconClock /></span>
              <span className="schedule-option-main">
                <strong>{o.label}</strong>
                <span>{formatYangon(schedulePresetDate(o.kind, new Date()))}</span>
              </span>
            </button>
          ))}
          {props.allowOnline && (
            <button type="button" className="schedule-option" disabled={picked} onClick={() => pick('online')}>
              <span className="schedule-option-icon"><span className="online-dot-static" /></span>
              <span className="schedule-option-main">
                <strong>အွန်လိုင်းဖြစ်မှ ပို့မယ်</strong>
                <span>တစ်ဖက်လူ online ဖြစ်လာတာနဲ့ ပို့မယ်</span>
              </span>
            </button>
          )}
        </div>
        <p className="sheet-section">ကိုယ်တိုင် အချိန်ရွေးမယ် (မြန်မာစံတော်ချိန်)</p>
        <input className="sheet-input schedule-datetime" type="datetime-local" value={custom}
          min={yangonInputValue(new Date(Date.now() + 60000))}
          onChange={(e) => { setCustom(e.target.value); setCustomError(null) }}
          aria-label="ပို့မယ့် ရက်နဲ့ အချိန်" />
        {customError && <p className="field-error">{customError}</p>}
        <button type="button" className="btn-primary" disabled={picked} onClick={pickCustom}>ဒီအချိန်မှာ ပို့မယ်</button>
      </div>
    </div>
  )
}

/* ---------------- scheduled list ---------------- */
function isOnlineScheduled(msg: Message): boolean {
  return isOnlineScheduledDate(msg.date)
}

export function ScheduledListSheet(props: {
  client: TgClient; peer: Peer; onClose: () => void
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
  onCountChange: (peerId: number, count: number) => void
  onSentNow: () => void
}) {
  const [items, setItems] = useState<Message[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [editId, setEditId] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const [editWhen, setEditWhen] = useState('')
  const [editOnline, setEditOnline] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const loadRunRef = useRef(0)
  const itemsRef = useRef<Message[] | null>(null)
  useEffect(() => () => { mountedRef.current = false }, [])
  // Back cancels the edit/confirm first; while an action is in flight
  // Back is consumed instead of closing the sheet under it.
  useBackLayer('scheduled:edit', 46, editId !== null && busyId === null, () => setEditId(null))
  useBackLayer('scheduled:confirm', 46, confirmDeleteId !== null && busyId === null,
    () => setConfirmDeleteId(null))
  useBackLayer('scheduled:busy', 47, busyId !== null, () => { /* locked while busy */ })
  const close = () => { if (!busyRef.current) props.onClose() }

  const load = async () => {
    const run = ++loadRunRef.current
    setLoadError(null)
    try {
      const list = await props.client.getAllScheduledMessages(props.peer)
      if (!mountedRef.current || run !== loadRunRef.current) return
      const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime())
      itemsRef.current = sorted
      setItems(sorted)
      const ids = sorted.map((m) => m.id)
      setEditId((cur) => pruneScheduledSelection(cur, ids))
      setConfirmDeleteId((cur) => pruneScheduledSelection(cur, ids))
      props.onCountChange(props.peer.id, sorted.length)
    } catch (e) {
      if (!mountedRef.current || run !== loadRunRef.current) return
      // A failed refresh keeps the rows already shown (retry stays in
      // the banner); only a failed first load shows the empty list.
      if (itemsRef.current === null) { itemsRef.current = []; setItems([]) }
      setLoadError(errorToBurmese(e))
    }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A message whose time arrives (or that another device sends/deletes)
  // while this sheet sits open used to stay listed until reopened;
  // acting on it then only produced a server error. Refresh on return
  // to the tab, never mid-action.
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && !busyRef.current)
        void loadRef.current()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const act = async (msg: Message, fn: () => Promise<void>, doneNotice: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusyId(msg.id)
    try {
      await fn()
      if (!mountedRef.current) return
      props.setNotice(doneNotice)
      setConfirmDeleteId(null)
      setEditId(null)
      await load()
    } catch (e) {
      if (mountedRef.current) props.setError(errorToBurmese(e))
    } finally { busyRef.current = false; if (mountedRef.current) setBusyId(null) }
  }

  const startEdit = (msg: Message) => {
    if (busyRef.current) return
    setEditId(msg.id)
    setEditText(msg.text ?? '')
    // An online-scheduled message stays online unless the user
    // explicitly switches it to a fixed time below.
    setEditOnline(isOnlineScheduled(msg))
    setEditWhen(yangonInputValue(isOnlineScheduled(msg)
      ? new Date(Date.now() + 60 * 60000) : msg.date))
    setEditError(null)
    setConfirmDeleteId(null)
  }
  const saveEdit = (msg: Message) => {
    const textError = scheduledEditTextError(!!msg.media, editText)
    if (textError) {
      setEditError(textError)
      return
    }
    const date = editOnline ? null : resolveEditScheduleDate(editWhen, msg.date, new Date())
    if (!editOnline && !date) {
      setEditError('အနာဂတ် အချိန်တစ်ခု ရွေးပေးပါ။ မြန်မာစံတော်ချိန်နဲ့ ယူမယ်။')
      return
    }
    // Unchanged text is omitted so existing entities (bold, links,
    // custom emoji) survive a time-only edit — resending the plain
    // text stripped them. Changed text parses **bold**-style marks
    // like the composer does; media caption is editable too (empty
    // caption removes it).
    const textChanged = editText !== (msg.text ?? '')
    const snapshotText = editText
    void act(msg, async () => {
      await props.client.editMessage({
        message: msg,
        ...(textChanged ? { text: parseFormatting(snapshotText) } : {}),
        scheduleDate: editOnline ? ONLINE_SCHEDULE_MS : date!,
      })
    }, 'ပြင်ပြီးပြီ။')
  }

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>အချိန်သတ်မှတ်ထားတာများ</strong>
          <button type="button" className="clear-btn" disabled={busyId !== null} onClick={close} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <p className="sheet-note">{props.peer.displayName} ဆီ ပို့ဖို့ သတ်မှတ်ထားတာတွေ။ အချိန်ရောက်ရင် အလိုအလျောက် ပို့သွားမယ်။</p>
        <div className="sheet-list">
          {items === null && <p className="list-status">တင်နေတယ်…</p>}
          {loadError && (
            <div className="banner banner-error">{loadError}
              <button type="button" className="btn-ghost" disabled={busyId !== null}
                onClick={() => { if (!busyRef.current) void load() }}>ထပ်စမ်းမယ်</button>
            </div>
          )}
          {items !== null && items.length === 0 && !loadError && (
            <p className="list-status">အချိန်သတ်မှတ်ထားတာ မရှိသေးဘူး။<br />စာရေးပြီး ပို့ခလုတ်ကို ဖိထားရင် အချိန်သတ်မှတ်လို့ရတယ်။</p>
          )}
          {items?.map((msg) => (
            <div key={msg.id} className="scheduled-item">
              <div className="scheduled-when">
                <IconClock />
                <span>{isOnlineScheduled(msg) ? 'အွန်လိုင်းဖြစ်မှ ပို့မယ်' : formatYangon(msg.date)}</span>
              </div>
              <div className="scheduled-text">
                {previewText(msg) || 'မက်ဆေ့ချ်'}
                {msg.media && msg.text?.trim() ? <span className="muted"> · {mediaLabel(msg)}</span> : null}
              </div>
              {editId === msg.id ? (
                <div className="scheduled-edit">
                  <textarea className="sheet-input scheduled-edit-text" value={editText} rows={3}
                    disabled={busyId !== null}
                    onChange={(e) => { setEditText(e.target.value); setEditError(null) }}
                    aria-label={msg.media ? 'ပုံစာ / caption' : 'မက်ဆေ့ချ် စာသား'}
                    placeholder={msg.media ? 'Caption (အလွတ်ထားရင် caption ပျောက်မယ်)' : undefined} />
                  {isOnlineScheduled(msg) && (
                    <div className="segmented" role="group" aria-label="ပို့မယ့် အချိန် အမျိုးအစား">
                      <button type="button" aria-pressed={editOnline}
                        className={editOnline ? 'active' : ''} disabled={busyId !== null}
                        onClick={() => { setEditOnline(true); setEditError(null) }}>အွန်လိုင်းဖြစ်မှ</button>
                      <button type="button" aria-pressed={!editOnline}
                        className={!editOnline ? 'active' : ''} disabled={busyId !== null}
                        onClick={() => { setEditOnline(false); setEditError(null) }}>အချိန် သတ်မှတ်မယ်</button>
                    </div>
                  )}
                  {!editOnline && (
                    <input className="sheet-input schedule-datetime" type="datetime-local" value={editWhen}
                      min={yangonInputValue(new Date(Date.now() + 60000))}
                      disabled={busyId !== null}
                      onChange={(e) => { setEditWhen(e.target.value); setEditError(null) }}
                      aria-label="ပို့မယ့် ရက်နဲ့ အချိန် (မြန်မာစံတော်ချိန်)" />
                  )}
                  {editError && <p className="field-error">{editError}</p>}
                  <div className="scheduled-actions">
                    <button type="button" className="btn-primary scheduled-act-btn" disabled={busyId !== null}
                      onClick={() => saveEdit(msg)}>{busyId === msg.id ? 'သိမ်းနေတယ်…' : 'သိမ်းမယ်'}</button>
                    <button type="button" className="btn-secondary scheduled-act-btn" disabled={busyId !== null}
                      onClick={() => { if (!busyRef.current) setEditId(null) }}>မပြင်တော့ဘူး</button>
                  </div>
                </div>
              ) : confirmDeleteId === msg.id ? (
                <div className="scheduled-actions">
                  <span className="scheduled-confirm-text">ဖျက်လိုက်မလား?</span>
                  <button type="button" className="btn-primary btn-danger scheduled-act-btn" disabled={busyId !== null}
                    onClick={() => void act(msg, () => props.client.deleteScheduledMessages(props.peer, [msg.id]), 'ဖျက်ပြီးပြီ။')}>
                    {busyId === msg.id ? 'ဖျက်နေတယ်…' : 'ဖျက်မယ်'}</button>
                  <button type="button" className="btn-secondary scheduled-act-btn" disabled={busyId !== null}
                    onClick={() => { if (!busyRef.current) setConfirmDeleteId(null) }}>မဖျက်ဘူး</button>
                </div>
              ) : (
                <div className="scheduled-actions">
                  <button type="button" className="btn-secondary scheduled-act-btn" disabled={busyId !== null}
                    onClick={() => void act(msg, async () => {
                      await props.client.sendScheduled(props.peer, [msg.id])
                      props.onSentNow()
                    }, 'ပို့ပြီးပြီ။')}>
                    {busyId === msg.id ? 'လုပ်နေတယ်…' : 'အခုပို့မယ်'}</button>
                  <button type="button" className="btn-secondary scheduled-act-btn" disabled={busyId !== null}
                    onClick={() => startEdit(msg)}>ပြင်မယ်</button>
                  <button type="button" className="btn-secondary scheduled-act-btn danger-text" disabled={busyId !== null}
                    onClick={() => { if (!busyRef.current) setConfirmDeleteId(msg.id) }}>ဖျက်မယ်</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
