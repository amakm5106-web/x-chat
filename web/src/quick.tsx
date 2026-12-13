import { useEffect, useRef, useState } from 'react'
import { IconSend } from './ui'
import { IconMic } from './voice'
import { IconCamera } from './videonote'
import { activeSlot, MAIN_SLOT } from './accountStore'
import { IconSparkle } from './effects'
import { MAX_SAVED_TAGS, sanitizeQuickReplies, tagAddCheck } from './sheetcore'

/* Quick replies + Saved Messages tags. Both are local-only helpers kept
   per account slot in localStorage; nothing is sent anywhere. */

const slotKey = (base: string) => {
  const s = activeSlot()
  return s === MAIN_SLOT ? base : `${base}-${s}`
}
const readJson = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? null : (JSON.parse(raw) as T)
  } catch { return null }
}
const writeJson = (key: string, value: unknown): boolean => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true }
  catch { return false }
}

const svg = (path: React.ReactNode) => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
)
export const IconBolt = () => svg(<path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z" />)
const IconClose = () => svg(<path d="M18 6 6 18M6 6l12 12" />)
const IconPencil = () => svg(<><path d="M17 3.5a2.8 2.8 0 1 1 4 4L8 20.5l-5 1 1-5L17 3.5Z" /></>)
const IconTrash = () => svg(<><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6" /></>)
const IconPlus = () => svg(<path d="M12 5v14M5 12h14" />)
const IconTag = () => svg(<><path d="M3.5 12.5v-9h9L21 12l-8.5 8.5L3.5 12.5Z" /><circle cx="8" cy="8" r="1.4" /></>)
const IconSearchThin = () => svg(<><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.6-4.6" /></>)

/* ---------------- quick replies ---------------- */

export interface QuickReply { id: string; title: string; text: string }

const DEFAULT_REPLIES: QuickReply[] = [
  { id: 'd1', title: 'ကျေးဇူး', text: 'ကျေးဇူးတင်ပါတယ်။' },
  { id: 'd2', title: 'ရပါတယ်', text: 'ဟုတ်ကဲ့၊ ရပါတယ်။' },
  { id: 'd3', title: 'ခဏစောင့်', text: 'ခဏလေး စောင့်ပေးပါနော်။' },
]

export function loadQuickReplies(): QuickReply[] {
  return sanitizeQuickReplies(readJson(slotKey('xchat-quick-replies'))) ?? DEFAULT_REPLIES
}
const saveQuickReplies = (list: QuickReply[]) =>
  writeJson(slotKey('xchat-quick-replies'), list)

/* Panel above the composer while typing "/..." in a non-bot chat.
   Tapping a row inserts the text into the draft (never auto-sends). */
export function QuickReplyPanel(props: {
  query: string
  onPick: (text: string) => void
  onManage: () => void
}) {
  const q = props.query.trim().toLowerCase()
  const matches = loadQuickReplies()
    .filter((r) => !q || r.title.toLowerCase().includes(q) || r.text.toLowerCase().includes(q))
    .slice(0, 6)
  if (matches.length === 0) return null
  return (
    <div className="quick-panel" role="listbox" aria-label="အမြန်ပြန်စာများ">
      <div className="quick-panel-head">
        <span>အမြန်ပြန်စာ</span>
        <button type="button" onClick={props.onManage}>စီမံမယ်</button>
      </div>
      {matches.map((r) => (
        <button key={r.id} type="button" className="quick-row" role="option" aria-selected="false"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onPick(r.text)}>
          <span className="quick-row-icon"><IconBolt /></span>
          <span className="quick-row-main">
            {r.title && <strong>{r.title}</strong>}
            <span>{r.text}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/* Full manager sheet: tap to insert, explicit ပို့မယ် to send now,
   add / edit / delete with inline confirm. */
export function QuickReplySheet(props: {
  onInsert: (text: string) => void
  onSend: (text: string) => void
  onClose: () => void
}) {
  const [list, setList] = useState<QuickReply[]>(() => loadQuickReplies())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  /* Ref mirror: a same-tick two-finger delete + form save computed
     both next lists from the same stale closure and one change was
     lost. Write first: a storage-full failure used to update the
     UI anyway and silently revert on reload. */
  const listRef = useRef(list)
  const persist = (next: QuickReply[]): boolean => {
    if (!saveQuickReplies(next)) {
      setFormError('သိမ်းလို့မရဘူး။ ဖုန်း/ဘရောက်ဇာ သိုလှောင်ခန်း ပြည့်နေနိုင်တယ်။')
      return false
    }
    listRef.current = next
    setList(next)
    return true
  }
  const resetForm = () => { setEditingId(null); setTitle(''); setText(''); setFormError(null) }
  const saveForm = () => {
    const body = text.trim()
    if (!body) { setFormError('စာသား ထည့်ပေးပါ။'); return }
    const cur = listRef.current
    const next = editingId
      ? cur.map((r) => (r.id === editingId ? { ...r, title: title.trim(), text: body } : r))
      : [...cur, { id: `q${Date.now().toString(36)}${cur.length}`, title: title.trim(), text: body }]
    if (persist(next)) resetForm()
  }
  /* Insert and send-now both close the sheet via parent state; a
     two-finger tap fired both (text inserted into the draft AND
     sent). First pick wins. */
  const pickedRef = useRef(false)
  const pickOnce = (fn: () => void) => {
    if (pickedRef.current) return
    pickedRef.current = true
    fn()
  }

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="အမြန်ပြန်စာများ">
        <div className="sheet-head"><strong>အမြန်ပြန်စာများ</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <p className="sheet-note">တစ်ခု နှိပ်ရင် စာရိုက်တဲ့နေရာထဲ ထည့်ပေးမယ်။ ချက်ချင်း ပို့ချင်ရင် «ပို့မယ်» ကို နှိပ်ပါ။ Chat ထဲမှာ / ရိုက်ပြီးလည်း ရွေးလို့ရတယ်။</p>
        <div className="sheet-list quick-list">
          {list.length === 0 && <p className="sheet-note">အမြန်ပြန်စာ မရှိသေးဘူး။ အောက်မှာ အသစ် ထည့်လိုက်ပါ။</p>}
          {list.map((r) => (
            <div key={r.id} className="quick-item">
              <button type="button" className="quick-item-main" onClick={() => pickOnce(() => props.onInsert(r.text))}>
                {r.title && <strong>{r.title}</strong>}
                <span>{r.text}</span>
              </button>
              {confirmId === r.id ? (
                <span className="quick-item-actions">
                  <button type="button" className="quick-mini danger"
                    onClick={() => { if (persist(listRef.current.filter((x) => x.id !== r.id))) { setConfirmId(null); if (editingId === r.id) resetForm() } }}>ဖျက်မယ်</button>
                  <button type="button" className="quick-mini" onClick={() => setConfirmId(null)}>မဖျက်ဘူး</button>
                </span>
              ) : (
                <span className="quick-item-actions">
                  <button type="button" className="quick-mini send" onClick={() => pickOnce(() => props.onSend(r.text))}>ပို့မယ်</button>
                  <button type="button" className="quick-icon-btn" aria-label="ပြင်မယ်" title="ပြင်မယ်"
                    onClick={() => { setEditingId(r.id); setTitle(r.title); setText(r.text); setFormError(null) }}><IconPencil /></button>
                  <button type="button" className="quick-icon-btn" aria-label="ဖျက်မယ်" title="ဖျက်မယ်"
                    onClick={() => setConfirmId(r.id)}><IconTrash /></button>
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="sheet-section">{editingId ? 'အမြန်ပြန်စာ ပြင်မယ်' : 'အသစ် ထည့်မယ်'}</p>
        <label className="sheet-label">အမည်တို (မထည့်လည်းရ)
          <input className="sheet-input" value={title} maxLength={40}
            placeholder="ဥပမာ — ကျေးဇူး" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="sheet-label">စာသား
          <textarea className="sheet-input quick-textarea" value={text} rows={3}
            placeholder="မကြာခဏ ပို့တဲ့ စာသားကို ရေးပါ…" onChange={(e) => setText(e.target.value)} />
        </label>
        {formError && <p className="quick-error" role="alert">{formError}</p>}
        <div className="quick-form-actions">
          {editingId && (
            <button type="button" className="btn-secondary" onClick={resetForm}>မပြင်တော့ဘူး</button>
          )}
          <button type="button" className="btn-primary" onClick={saveForm}>
            {editingId ? 'သိမ်းမယ်' : 'ထည့်မယ်'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- saved messages tags ---------------- */

type SavedTags = Record<string, string[]>

export function loadSavedTags(): SavedTags {
  const raw = readJson<SavedTags>(slotKey('xchat-saved-tags'))
  if (!raw || typeof raw !== 'object') return {}
  const out: SavedTags = {}
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) {
      const tags = v.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())
      if (tags.length > 0) out[k] = [...new Set(tags)]
    }
  }
  return out
}
const saveSavedTags = (tags: SavedTags) => writeJson(slotKey('xchat-saved-tags'), tags)

export const tagsFor = (msgId: number): string[] => loadSavedTags()[String(msgId)] ?? []

export function allSavedTags(): { tag: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const tags of Object.values(loadSavedTags())) {
    for (const t of tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts.entries()].map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export interface SavedFilter { tag: string | null; query: string }
export const EMPTY_SAVED_FILTER: SavedFilter = { tag: null, query: '' }

/* Filter test for one loaded message in Saved Messages. */
export function savedMatch(
  um: { msg: { id: number; text?: string } | null; text: string },
  filter: SavedFilter,
): boolean {
  if (filter.tag) {
    if (!um.msg || !tagsFor(um.msg.id).includes(filter.tag)) return false
  }
  const q = filter.query.trim().toLowerCase()
  if (q) {
    const hay = `${um.msg?.text ?? ''} ${um.text}`.toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}

/* Tag chips shown under a tagged bubble in Saved Messages. */
export function SavedTagChips(props: { msgId: number; version: number }) {
  void props.version
  const tags = tagsFor(props.msgId)
  if (tags.length === 0) return null
  return (
    <div className="saved-tag-chips" aria-label="Tag များ">
      {tags.map((t) => <span key={t} className="saved-tag-chip"><IconTag />{t}</span>)}
    </div>
  )
}

/* Filter bar at the top of Saved Messages: tag chips + text search
   over the messages already loaded in this chat. */
export function SavedFilterBar(props: {
  version: number
  filter: SavedFilter
  onChange: (f: SavedFilter) => void
}) {
  void props.version
  const tags = allSavedTags()
  const { filter } = props
  return (
    <div className="saved-filter">
      <div className="saved-filter-search">
        <IconSearchThin />
        <input value={filter.query} placeholder="သိမ်းထားတဲ့ထဲ ရှာမယ်…"
          aria-label="သိမ်းထားတဲ့ မက်ဆေ့ချ်တွေထဲ ရှာမယ်"
          onChange={(e) => props.onChange({ ...filter, query: e.target.value })} />
        {filter.query && (
          <button type="button" className="clear-btn" aria-label="ရှာထားတာ ရှင်းမယ်"
            onClick={() => props.onChange({ ...filter, query: '' })}><IconClose /></button>
        )}
      </div>
      {tags.length > 0 ? (
        <div className="saved-filter-chips" role="group" aria-label="Tag နဲ့ စစ်မယ်">
          <button type="button" className={`saved-chip${filter.tag === null ? ' active' : ''}`}
            aria-pressed={filter.tag === null}
            onClick={() => props.onChange({ ...filter, tag: null })}>အားလုံး</button>
          {tags.map(({ tag, count }) => (
            <button key={tag} type="button"
              className={`saved-chip${filter.tag === tag ? ' active' : ''}`}
              aria-pressed={filter.tag === tag}
              onClick={() => props.onChange({ ...filter, tag: filter.tag === tag ? null : tag })}>
              {tag} · {count}
            </button>
          ))}
        </div>
      ) : (
        <p className="saved-filter-hint">မက်ဆေ့ချ်ကို ဖိထားပြီး Tag တပ်ထားရင် ဒီနေရာကနေ စစ်ကြည့်လို့ရမယ်။</p>
      )}
      {(filter.tag || filter.query.trim()) && (
        <p className="saved-filter-hint">တင်ထားပြီးသား မက်ဆေ့ချ်တွေထဲမှာပဲ စစ်ပြနေတယ်။ အပေါ်ကို ဆွဲတင်ရင် အဟောင်းတွေ ထပ်တင်မယ်။</p>
      )}
    </div>
  )
}

/* Add/remove tags for one saved message; saves immediately. */
export function TagSheet(props: {
  msgId: number
  preview: string
  onClose: () => void
  onChanged: () => void
}) {
  const [mine, setMine] = useState<string[]>(() => tagsFor(props.msgId))
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const existing = allSavedTags().map((t) => t.tag)

  /* Ref mirror: two-finger taps on two existing tags computed both
     next lists from the same stale mine and one tag was lost.
     Write first so a storage failure is reported, not painted. */
  const mineRef = useRef(mine)
  const apply = (next: string[]): boolean => {
    const clean = [...new Set(next.map((t) => t.trim()).filter(Boolean))]
      .slice(0, MAX_SAVED_TAGS)
    const all = loadSavedTags()
    if (clean.length > 0) all[String(props.msgId)] = clean
    else delete all[String(props.msgId)]
    if (!saveSavedTags(all)) {
      setError('Tag သိမ်းလို့မရဘူး။ ဖုန်း/ဘရောက်ဇာ သိုလှောင်ခန်း ပြည့်နေနိုင်တယ်။')
      return false
    }
    mineRef.current = clean
    setMine(clean)
    setError(null)
    props.onChanged()
    return true
  }
  const add = (raw: string) => {
    const tag = raw.trim().replace(/^#/, '')
    if (!tag) { setError('Tag အမည် ထည့်ပေးပါ။'); return }
    if (tag.length > 32) { setError('Tag က စာလုံး ၃၂ လုံးထက် မရှည်ရဘူး။'); return }
    const check = tagAddCheck(mineRef.current, tag)
    if (check === 'duplicate') { setError('ဒီ Tag တပ်ထားပြီးသား။'); return }
    if (check === 'full') {
      setError(`Tag ${MAX_SAVED_TAGS} ခုအထိပဲ တပ်လို့ရတယ်။ တစ်ခုခု အရင် ဖြုတ်ပါ။`)
      return
    }
    if (apply([...mineRef.current, tag])) setDraft('')
  }

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Tag တပ်မယ်">
        <div className="sheet-head"><strong>Tag တပ်မယ်</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {props.preview && <p className="sheet-note tag-preview">{props.preview}</p>}
        {mine.length > 0 ? (
          <div className="chip-row" aria-label="တပ်ထားတဲ့ Tag များ">
            {mine.map((t) => (
              <button key={t} type="button" className="active tag-remove-chip"
                aria-label={`${t} Tag ဖြုတ်မယ်`} onClick={() => apply(mineRef.current.filter((x) => x !== t))}>
                {t} ×
              </button>
            ))}
          </div>
        ) : (
          <p className="sheet-note">ဒီမက်ဆေ့ချ်မှာ Tag မတပ်ရသေးဘူး။</p>
        )}
        <div className="inline-form">
          <input className="sheet-input" value={draft} maxLength={40}
            placeholder="Tag အသစ် — ဥပမာ အလုပ်" aria-label="Tag အသစ်"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) { e.preventDefault(); add(draft) } }} />
          <button type="button" className="btn-primary inline-btn" onClick={() => add(draft)}>
            <IconPlus /> ထည့်မယ်
          </button>
        </div>
        {error && <p className="quick-error" role="alert">{error}</p>}
        {existing.length > 0 && (
          <>
            <p className="sheet-section">ရှိပြီးသား Tag များ</p>
            <div className="chip-row">
              {existing.map((t) => (
                <button key={t} type="button" className={mine.includes(t) ? 'active' : ''}
                  aria-pressed={mine.includes(t)}
                  onClick={() => (mineRef.current.includes(t) ? apply(mineRef.current.filter((x) => x !== t)) : add(t))}>
                  {t}
                </button>
              ))}
            </div>
          </>
        )}
        <p className="sheet-note">Tag တွေက ဒီဖုန်း/ဘရောက်ဇာထဲမှာပဲ သိမ်းထားတယ်။</p>
        <button type="button" className="btn-primary" onClick={props.onClose}>ပြီးပြီ</button>
      </div>
    </div>
  )
}

/* ---------------- formatting toolbar (extracted from App) ---------------- */

export function FormatBar(props: {
  draft: string
  noLinkPreview: boolean
  onFormat: (mark: string) => void
  onToggleLinkPreview: () => void
  effectEmoji?: string | null
  onOpenEffects?: () => void
}) {
  return (
    <div className="format-bar" role="toolbar" aria-label="စာသား ပုံစံပြင်မယ်">
      {([
        ['**', 'B', 'အထူ', 'fmt-bold'],
        ['*', 'I', 'စောင်း', 'fmt-italic'],
        ['__', 'U', 'အောက်မျဉ်း', 'fmt-underline'],
        ['~~', 'S', 'မျဉ်းဖြတ်', 'fmt-strike'],
        ['||', 'ဖုံးထား', 'ဖုံးကွယ်ထား (နှိပ်မှ မြင်ရမယ်)', 'fmt-spoiler'],
        ['`', '</>', 'ကုဒ်', 'fmt-code'],
      ] as const).map(([mark, label, aria, cls]) => (
        <button key={mark} type="button" className={`format-btn ${cls}`}
          aria-label={aria} title={aria}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onFormat(mark)}>{label}</button>
      ))}
      {props.onOpenEffects && (
        <button type="button" className={`effect-chip${props.effectEmoji ? ' active' : ''}`}
          aria-pressed={!!props.effectEmoji}
          aria-label={props.effectEmoji ? `Effect ${props.effectEmoji} ရွေးထားတယ်၊ ပြောင်းမယ်` : 'မက်ဆေ့ချ် effect ရွေးမယ်'}
          title="မက်ဆေ့ချ် effect"
          onMouseDown={(e) => e.preventDefault()}
          onClick={props.onOpenEffects}>
          <IconSparkle />{props.effectEmoji ? <span aria-hidden="true">{props.effectEmoji}</span> : 'Effect'}
        </button>
      )}
      {/(https?:\/\/|www\.)[^\s]+/i.test(props.draft) && (
        <button type="button" className={`link-chip${props.noLinkPreview ? ' off' : ''}`}
          aria-pressed={!props.noLinkPreview}
          onMouseDown={(e) => e.preventDefault()}
          onClick={props.onToggleLinkPreview}>
          လင့်ခ် အစမ်းပြ {props.noLinkPreview ? 'ပိတ်ထား' : 'ဖွင့်ထား'}
        </button>
      )}
    </div>
  )
}

/* ---------------- extracted composer pieces (App size) ---------------- */

/* Bar shown instead of the composer when writing is not allowed. */
export function NoWriteBar(props: {
  canJoin: boolean
  joinBusy: boolean
  reason?: string | null
  muted: boolean
  hasLinkedChat: boolean
  onJoin: () => void
  onToggleMute: () => void
  onComments: () => void
}) {
  return (
    <div className="composer no-write-bar">
      {props.canJoin ? (
        <button type="button" className="btn-primary no-write-btn" disabled={props.joinBusy} onClick={props.onJoin}>
          {props.joinBusy ? 'ဝင်နေတယ်…' : 'ဝင်မယ်'}
        </button>
      ) : props.reason === 'channel' ? (
        <>
          <button type="button" className="btn-secondary no-write-btn" onClick={props.onToggleMute}>
            {props.muted ? 'အသံဖွင့်မယ်' : 'အသံပိတ်မယ်'}
          </button>
          {props.hasLinkedChat && (
            <button type="button" className="btn-secondary no-write-btn" onClick={props.onComments}>
              မှတ်ချက်ပေးမယ်
            </button>
          )}
        </>
      ) : (
        <p className="no-write-reason">
          {props.reason === 'banned'
            ? 'ဒီ chat ကနေ ပိတ်ခံထားရလို့ စာပို့လို့မရဘူး'
            : 'ဒီ group မှာ စာရေးပို့ခွင့် မရှိဘူး'}
        </p>
      )}
    </div>
  )
}

/* Send button (long-press = schedule) or camera + mic (long-press mic
   = round video), exactly as before. */
export function SendMicButtons(props: {
  hasDraft: boolean
  editing: boolean
  onSend: () => void
  onSchedule: () => void
  onVideoNote: () => void
  onVoice: () => void
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  // Touch has no hover title, so the hold action was undiscoverable:
  // while the button is held, a hint pill above the composer says what
  // keeping the press down will do (bug #22).
  const [hint, setHint] = useState<string | null>(null)
  const stop = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    setHint(null)
  }
  useEffect(() => stop, [])
  const start = (action: () => void, hintText: string) => () => {
    longPressed.current = false
    stop()
    setHint(hintText)
    timer.current = setTimeout(() => { longPressed.current = true; setHint(null); action() }, 550)
  }
  // Pointer left/cancelled: drop the timer and forget any long-press, so
  // the next ordinary tap is not swallowed.
  const cancel = () => { stop(); longPressed.current = false }
  const tap = (action: () => void) => () => {
    stop()
    if (longPressed.current) { longPressed.current = false; return }
    action()
  }
  const hintPill = hint ? (
    <span className="press-hint" role="status">{hint}</span>
  ) : null
  if (props.hasDraft || props.editing) {
    return (
      <>
        {hintPill}
        <button type="button" className="send-btn" title="ပို့မယ် (ဖိထားရင် အချိန်သတ်မှတ်လို့ရတယ်)"
          aria-label={props.editing ? 'ပြင်ထားတာ သိမ်းမယ်' : 'ပို့မယ်။ ဖိထားရင် အချိန်သတ်မှတ် ပို့လို့ရတယ်'}
          onClick={tap(props.onSend)}
          onContextMenu={(e) => { if (!props.editing) { e.preventDefault(); props.onSchedule() } }}
          onPointerDown={props.editing ? undefined : start(props.onSchedule, 'ဖိထားရင် အချိန်သတ်မှတ် ပို့လို့ရတယ်')}
          onPointerUp={stop} onPointerLeave={cancel} onPointerCancel={cancel}
        ><IconSend /></button>
      </>
    )
  }
  return (
    <>
      {hintPill}
      <button type="button" className="icon-btn composer-icon" title="ဗီဒီယို အဝိုင်း ဖမ်းပို့မယ်" aria-label="ဗီဒီယို အဝိုင်း ဖမ်းပို့မယ်"
        onClick={props.onVideoNote}><IconCamera /></button>
      <button type="button" className="send-btn mic-btn" title="အသံဖမ်းပို့မယ် (ဖိထားရင် ဗီဒီယို အဝိုင်း)"
        aria-label="အသံဖမ်းပို့မယ်။ ဖိထားရင် ဗီဒီယို အဝိုင်း"
        onClick={tap(props.onVoice)}
        onContextMenu={(e) => { e.preventDefault(); props.onVideoNote() }}
        onPointerDown={start(props.onVideoNote, 'ဖိထားရင် ဗီဒီယို အဝိုင်း · လွှတ်ရင် အသံ')}
        onPointerUp={stop} onPointerLeave={cancel} onPointerCancel={cancel}
      ><IconMic /></button>
    </>
  )
}
