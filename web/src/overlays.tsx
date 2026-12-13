import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Avatar } from './avatar'
import {
  IconArchive, IconBell, IconCheck, IconClose, IconCopy, IconEdit, IconForward,
  IconGlobe, IconHeart, IconLeave, IconMute, IconPin, IconReply, IconTag,
  IconTrash, REACTION_EMOJIS, isHeartEmoji, pinMediaUrl,
} from './ui'
import type { Message, Peer, TgClient } from './telegram'
import { FORWARD_PAGE, filterForwardTargets, windowForwardTargets } from './sheetcore'
import { rewriteTgLinksInText } from './linkcore'
import { archiveToggleAction, readToggleAction } from './appcore'
import { parseFormatting } from './formatcore'

export const VIEW_ONCE_TTL = 2147483647

/* Keep a fixed-position menu fully inside the viewport (8px margin).
   The old clamp used a guessed 380px height, so a tall message menu
   overflowed the bottom on short screens and went negative (off the
   top) in landscape / with the keyboard open. Pure — unit-testable. */
export function clampMenuPos(
  x: number, y: number, w: number, h: number, vw: number, vh: number,
): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(x, vw - w - 8)),
    top: Math.max(8, Math.min(y, vh - h - 8)),
  }
}

export function ForwardPicker(props: {
  client: TgClient | null
  dialogs: { peerId: number; peer: Peer; name: string; username?: string | null }[]
  onClose: () => void
  onPick: (peer: Peer) => void
}) {
  const [query, setQuery] = useState('')
  /* Window the rows like the folder/contact pickers: every loaded
     dialog used to render at once (hundreds of avatar rows). The
     window resets when the search changes. */
  const [limit, setLimit] = useState(FORWARD_PAGE)
  /* Same-tick double tap / Enter+tap forwarded the message twice:
     the parent reads its forwardMsg state, which is still set in
     both closures. Latch on the first pick. */
  const pickedRef = useRef(false)
  const pick = (peer: Peer) => {
    if (pickedRef.current) return
    pickedRef.current = true
    props.onPick(peer)
  }
  const matched = filterForwardTargets(props.dialogs, query)
  const { shown, hasMore } = windowForwardTargets(matched, limit)
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-label="ဘယ်သူ့ဆီ ပို့မလဲ">
        <div className="sheet-head"><strong>ဘယ်သူ့ဆီ ပို့မလဲ</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {props.dialogs.length > 8 && (
          <input className="sheet-input" value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(FORWARD_PAGE) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing
                && e.nativeEvent.keyCode !== 229 && matched.length > 0) {
                e.preventDefault(); pick(matched[0].peer)
              }
            }}
            placeholder="နာမည်/username နဲ့ ရှာမယ်" aria-label="ပို့မယ့်သူ ရှာမယ်"
            autoComplete="off" autoCapitalize="off" enterKeyHint="search" />
        )}
        <div className="sheet-list forward-list">
          {shown.map((d) => (
            <button key={d.peerId} type="button" className="dialog-row" onClick={() => pick(d.peer)}>
              <Avatar client={props.client} peer={d.peer} size={42} />
              <span className="dialog-main">
                <span className="dialog-name">{d.name}</span>
                {d.username && <span className="dialog-preview">@{d.username}</span>}
              </span>
            </button>
          ))}
          {hasMore && (
            <button type="button" className="btn-ghost"
              onClick={() => setLimit((v) => v + FORWARD_PAGE)}>နောက်ထပ် ပြမယ်</button>
          )}
          {matched.length === 0 && (
            <p className="list-status">
              {props.dialogs.length === 0
                ? 'ပို့စရာ chat မရှိသေးဘူး။'
                : 'ဒီနာမည်နဲ့ chat မတွေ့ဘူး။'}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function MediaPreviewSheet(props: {
  file: File
  caption: string
  spoiler: boolean
  ttl: number | null
  /* View-once/self-destruct exists only in private chats with a
     human; elsewhere the chips must not promise what Telegram
     cannot honour. */
  allowTtl: boolean
  onCaption: (v: string) => void
  onSpoiler: (v: boolean) => void
  onTtl: (v: number | null) => void
  onClose: () => void
  onSend: () => void
  onSchedule: () => void
  /* True while the schedule picker sits over this sheet. */
  scheduleOpen?: boolean
}) {
  const { file } = props
  const isMedia = file.type.startsWith('image/') || file.type.startsWith('video/')
  /* One object URL per file. Creating it inline in render leaked a URL
     on every caption keystroke and restarted video preview playback. */
  const previewUrl = useMemo(
    () => (isMedia ? URL.createObjectURL(file) : null), [file, isMedia])
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])
  /* Marks (**bold**) are not sent characters; count the parsed
     caption or a marked-up caption near the limit was blocked
     while the same text sent fine. */
  const captionLen = parseFormatting(props.caption.trim()).text.length
  const captionTooLong = captionLen > 2048
  /* Enter key-repeat / double-tap must not send the file twice
     before the sheet unmounts. Send and schedule are mutually
     exclusive: a two-finger tap on both sent the file now AND
     opened the schedule picker for it. Scheduling latches only
     while its picker is open — cancelling the picker returns here
     and Send must work again (scheduleOpen dropping clears it;
     picking a time unmounts this sheet anyway). */
  const sentRef = useRef(false)
  const schedulingRef = useRef(false)
  const scheduleOpen = props.scheduleOpen ?? false
  useEffect(() => { if (!scheduleOpen) schedulingRef.current = false }, [scheduleOpen])
  const sendOnce = () => {
    if (sentRef.current || schedulingRef.current || captionTooLong) return
    sentRef.current = true
    props.onSend()
  }
  const scheduleOnce = () => {
    if (sentRef.current || schedulingRef.current || captionTooLong) return
    schedulingRef.current = true
    props.onSchedule()
  }
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-label="ပို့မယ်">
        <div className="sheet-head"><strong>ပို့မယ်</strong>
          <button type="button" className="clear-btn" onClick={props.onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {file.type.startsWith('image/') && previewUrl
          ? <img className="preview-media" src={previewUrl} alt="" draggable={false} />
          : file.type.startsWith('video/') && previewUrl
            ? <video className="preview-media" src={previewUrl} controls playsInline />
            : <div className="media-placeholder preview-file">
                <span className="preview-file-name">{file.name}</span>
                <span className="preview-file-size">{formatFileSize(file.size)}</span>
              </div>}
        {/* Textarea, not input: the caption is seeded from the composer
            draft, and a single-line input silently stripped the
            newlines out of a multi-line draft (words ran together).
            Enter sends, Shift+Enter breaks the line; never send
            mid-IME-composition (keyCode 229 on some Android keyboards). */}
        <textarea className="sheet-input caption-input" rows={2} value={props.caption}
          onChange={(e) => props.onCaption(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing
              && e.nativeEvent.keyCode !== 229 && !captionTooLong) {
              e.preventDefault(); sendOnce()
            }
          }}
          placeholder="စာသား ထည့်ချင်ရင် ရေးပါ" aria-label="စာသား" enterKeyHint="send" />
        {captionLen > 900 && (
          <p className={`sheet-note caption-count${captionTooLong ? ' danger-text' : ''}`}
            aria-live="polite">
            {captionTooLong
              ? `စာသား ${captionLen}/2048 — ရှည်လွန်းလို့ ပို့လို့ မရဘူး။ နည်းနည်း လျှော့ပါ။`
              : captionLen > 1024
                ? `စာသား ${captionLen}/2048 — 1024 ကျော်တဲ့ စာသားက Premium မှ ပို့လို့ ရနိုင်တယ်။`
                : `စာသား ${captionLen}/1024`}
          </p>
        )}
        {isMedia && (
          <>
            <div className="chip-row" role="group" aria-label="ပို့ပုံ ရွေးချယ်စရာ">
              <button type="button" className={props.spoiler ? 'active' : ''} aria-pressed={props.spoiler}
                onClick={() => props.onSpoiler(!props.spoiler)}>ဖုံးကွယ်ပို့မယ်</button>
              {props.allowTtl && (
                <button type="button" className={props.ttl === VIEW_ONCE_TTL ? 'active' : ''}
                  aria-pressed={props.ttl === VIEW_ONCE_TTL}
                  onClick={() => props.onTtl(props.ttl === VIEW_ONCE_TTL ? null : VIEW_ONCE_TTL)}>တစ်ခါကြည့်ပို့မယ်</button>
              )}
            </div>
            {props.allowTtl && (<>
            <div className="chip-row" role="group" aria-label="အလိုအလျောက် ပျောက်ချိန်">
              {[5, 15, 30, 60].map((sec) => (
                <button key={sec} type="button" className={props.ttl === sec ? 'active' : ''}
                  aria-pressed={props.ttl === sec}
                  onClick={() => props.onTtl(props.ttl === sec ? null : sec)}>
                  {sec === 60 ? '၁ မိနစ်အကြာ ပျောက်မယ်' : `${sec} စက္ကန့်အကြာ ပျောက်မယ်`}
                </button>
              ))}
            </div>
            {props.ttl !== null && (
              <p className="sheet-note">ကြည့်ပြီးရင် သတ်မှတ်ချိန်အကြာမှာ ဒီပုံ/ဗီဒီယို ပျောက်သွားမယ်။ တစ်ခါကြည့်ဆိုရင် တစ်ခါကြည့်ပြီးတာနဲ့ ပျောက်မယ်။</p>
            )}
            </>)}
          </>
        )}
        <button type="button" className="btn-primary" onClick={sendOnce}
          disabled={captionTooLong}>ပို့မယ်</button>
        <button type="button" className="btn-secondary" onClick={scheduleOnce}
          disabled={captionTooLong}>
          အချိန်သတ်မှတ် ပို့မယ်</button>
      </div>
    </div>
  )
}

/* Clamp a zoomed photo's pan so it can never be dragged fully
   off-screen: at scale s the image overhangs its layout box by
   (s-1)/2 of its size on each side. Pure — unit-testable. */
export function clampZoomPan(
  scale: number, x: number, y: number, w: number, h: number,
): { scale: number; x: number; y: number } {
  const s = Math.min(5, Math.max(1, scale))
  if (s === 1) return { scale: 1, x: 0, y: 0 }
  const maxX = (w * (s - 1)) / 2
  const maxY = (h * (s - 1)) / 2
  return {
    scale: s,
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  }
}

export function PhotoViewer(props: { url: string; onClose: () => void }) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const boxRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    startX: number; startY: number; startT: number; moved: boolean
    pinchDist: number; pinchScale: number; lastX: number; lastY: number; onImg: boolean; wasPinch: boolean
  } | null>(null)
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null)
  const { onClose } = props

  /* Pin the blob URL while open so media-cache eviction cannot
     revoke the photo being viewed. */
  useEffect(() => pinMediaUrl(props.url), [props.url])

  /* A new photo starts unzoomed with a fresh loading state. */
  useEffect(() => {
    setView({ scale: 1, x: 0, y: 0 })
    setLoadState('loading')
    pointers.current.clear()
    gesture.current = null
    lastTap.current = null
  }, [props.url])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const applyView = (scale: number, x: number, y: number) => {
    const img = imgRef.current
    setView(clampZoomPan(scale, x, y, img?.clientWidth ?? 0, img?.clientHeight ?? 0))
  }
  const moveView = (scale: number | null, dx: number, dy: number) => {
    const img = imgRef.current
    setView((v) => clampZoomPan(
      scale ?? v.scale, v.x + dx, v.y + dy,
      img?.clientWidth ?? 0, img?.clientHeight ?? 0))
  }

  /* Desktop wheel zoom toward the cursor (non-passive so the page
     behind never scrolls). */
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = box.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      setView((v) => {
        const s = Math.min(5, Math.max(1, v.scale * Math.exp(-e.deltaY * 0.0015)))
        const ratio = s / v.scale
        const img = imgRef.current
        return clampZoomPan(
          s,
          (e.clientX - cx) * (1 - ratio) + v.x * ratio,
          (e.clientY - cy) * (1 - ratio) + v.y * ratio,
          img?.clientWidth ?? 0, img?.clientHeight ?? 0)
      })
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.viewer-close')) return
    boxRef.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const pts = [...pointers.current.values()]
    gesture.current = {
      startX: e.clientX, startY: e.clientY, startT: Date.now(), moved: false,
      pinchDist: pts.length === 2
        ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
      pinchScale: view.scale,
      lastX: pts.length === 2 ? (pts[0].x + pts[1].x) / 2 : e.clientX,
      lastY: pts.length === 2 ? (pts[0].y + pts[1].y) / 2 : e.clientY,
      onImg: (e.target as HTMLElement).tagName === 'IMG', wasPinch: pts.length === 2,
    }
    setDragging(true)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (!g || !pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 8) g.moved = true
    const pts = [...pointers.current.values()]
    if (pts.length === 2 && g.pinchDist > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      const midX = (pts[0].x + pts[1].x) / 2
      const midY = (pts[0].y + pts[1].y) / 2
      moveView(g.pinchScale * (dist / g.pinchDist), midX - g.lastX, midY - g.lastY)
      g.lastX = midX; g.lastY = midY
    } else if (pts.length === 1 && view.scale > 1) {
      moveView(null, e.clientX - g.lastX, e.clientY - g.lastY)
      g.lastX = e.clientX; g.lastY = e.clientY
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current
    pointers.current.delete(e.pointerId)
    if (pointers.current.size > 0) {
      /* Pinch -> one finger: re-anchor the gesture on the remaining
         finger. lastX/lastY still held the pinch midpoint, so the
         next move panned by the midpoint-to-finger distance (the
         photo jumped), and start/moved described the lifted finger. */
      const [rest] = [...pointers.current.values()]
      if (g) {
        g.startX = rest.x; g.startY = rest.y
        g.lastX = rest.x; g.lastY = rest.y
        g.pinchDist = 0; g.moved = true
      }
      return
    }
    setDragging(false)
    gesture.current = null
    if (!g || g.moved || g.wasPinch || Date.now() - g.startT > 400) return
    const onImg = g.onImg /* capture retargets pointerup to the box */
    if (!onImg) { onClose(); return }
    /* Double-tap toggles zoom centred on the tap; a single tap on
       the photo does nothing (it used to close instantly, so the
       photo could never be inspected). */
    const prev = lastTap.current
    if (prev && Date.now() - prev.t < 320
      && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 48) {
      lastTap.current = null
      if (view.scale > 1) { applyView(1, 0, 0); return }
      const box = boxRef.current
      if (!box) return
      const rect = box.getBoundingClientRect()
      const s = 2.5
      applyView(s,
        (e.clientX - (rect.left + rect.width / 2)) * (1 - s),
        (e.clientY - (rect.top + rect.height / 2)) * (1 - s))
    } else {
      lastTap.current = { t: Date.now(), x: e.clientX, y: e.clientY }
    }
  }

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) { gesture.current = null; setDragging(false); return }
    const g = gesture.current
    const [rest] = [...pointers.current.values()]
    if (g && rest) {
      g.startX = rest.x; g.startY = rest.y
      g.lastX = rest.x; g.lastY = rest.y
      g.pinchDist = 0; g.moved = true
    }
  }

  return (
    <div ref={boxRef} className={`photo-viewer${view.scale > 1 ? ' zoomed' : ''}`}
      role="dialog" aria-modal="true" aria-label="ဓာတ်ပုံ"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      {loadState === 'loading' && (
        <div className="viewer-status" role="status" aria-label="ဓာတ်ပုံ တင်နေတယ်">
          <div className="spinner" aria-hidden="true" />
        </div>
      )}
      {loadState === 'failed' && (
        <p className="viewer-status viewer-error" role="alert">
          ဓာတ်ပုံ ဖွင့်လို့မရဘူး။ ပိတ်ပြီး ထပ်နှိပ်ကြည့်ပါ။
        </p>
      )}
      <img ref={imgRef} src={props.url} alt="ဓာတ်ပုံ" draggable={false}
        className={dragging ? 'viewer-img dragging' : 'viewer-img'}
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          opacity: loadState === 'ready' ? 1 : 0,
        }}
        onLoad={() => setLoadState('ready')}
        onError={() => setLoadState('failed')} />
      {loadState === 'ready' && view.scale === 1 && (
        <span className="viewer-hint" aria-hidden="true">နှစ်ချက်နှိပ်ရင် ချဲ့ကြည့်လို့ရတယ်</span>
      )}
      <button type="button" className="viewer-close" aria-label="ပိတ်မယ်" autoFocus
        onClick={(e) => { e.stopPropagation(); onClose() }}><IconClose /></button>
    </div>
  )
}

export function ConfirmSheet(props: { text: string; onYes: () => void; onNo: () => void }) {
  /* A double-tap / Enter key-repeat fired the destructive action
     twice before the sheet unmounted (leave/delete/logout). Latch
     on the first answer either way. */
  const answeredRef = useRef(false)
  const answer = (yes: boolean) => {
    if (answeredRef.current) return
    answeredRef.current = true
    if (yes) props.onYes(); else props.onNo()
  }
  const { onNo } = props
  /* Escape cancels. Capture phase + stopPropagation so the sheet
     underneath (peer info, settings) does not also close. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (answeredRef.current) return
      answeredRef.current = true
      onNo()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onNo])
  return (
    <div className="sheet-backdrop" onClick={() => answer(false)}>
      <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}
        role="alertdialog" aria-modal="true" aria-label={props.text}>
        <p className="confirm-text">{props.text}</p>
        <button type="button" className="btn-primary btn-danger" onClick={() => answer(true)}>ဟုတ်ကဲ့</button>
        {/* Safe choice takes focus so a stray Enter/Space cancels
            instead of confirming a destructive action. */}
        <button type="button" className="btn-ghost" onClick={() => answer(false)} autoFocus>မလုပ်တော့ဘူး</button>
      </div>
    </div>
  )
}


/* One menu row: thin line icon + label (bug #30 — rows were bare text
   and read as one tall block; icons let the eye find the action). */
function MenuItem(props: {
  icon: ReactNode; label: string; danger?: boolean; onClick: () => void
}) {
  return (
    <button type="button" role="menuitem" className={props.danger ? 'danger' : undefined}
      onClick={props.onClick}>
      <span className="menu-icon" aria-hidden="true">{props.icon}</span>
      <span className="menu-label">{props.label}</span>
    </button>
  )
}

export interface MenuDialog {
  pinned: boolean; muted: boolean; unread: number; kind: string
  /* Row state, not open-folder state: unread/custom folders merge
     archived rows in, and a manually-unread row has unread count 0. */
  archived?: boolean; manuallyUnread?: boolean
}

/* Long-press / right-click menu for a message or a dialog. */
export function ContextMenu(props: {
  x: number; y: number
  msg?: Message
  dialog?: MenuDialog
  ownId?: number
  /* Pin row only when the user may pin in this chat (bubblecore
     canPinInChat); offering it to channel subscribers only errored. */
  canPin?: boolean
  onClose?: () => void
  onReact: (msg: Message, emoji: string) => void
  onReply: (msg: Message) => void
  onCopy: (ok: boolean) => void
  onTranslate: (msg: Message) => void
  onEdit: (msg: Message) => void
  onForward: (msg: Message) => void
  onPin: (msg: Message) => void
  onDelete: (msg: Message, revoke: boolean) => void
  onTag?: (msg: Message) => void
  onDialogAction: (action: string) => void
}) {
  const { msg, dialog } = props
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: props.x, top: props.y })
  /* Measure the real menu and pull it back inside the viewport. */
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const next = clampMenuPos(
      props.x, props.y, el.offsetWidth, el.offsetHeight,
      window.innerWidth, window.innerHeight)
    setPos((prev) => (prev.left === next.left && prev.top === next.top ? prev : next))
  }, [props.x, props.y])
  /* A fixed menu detaches from its message when the list scrolls or
     the screen rotates — close instead of floating over wrong rows. */
  const onClose = props.onClose
  useEffect(() => {
    if (!onClose) return
    const onScroll = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  /* One action per menu: the parent closes the menu via state, so a
     same-tick two-finger tap on two rows (pin + delete, two
     reactions, copy + forward) fired both before it unmounted. */
  const actedRef = useRef(false)
  const act = (fn: () => void) => () => {
    if (actedRef.current) return
    actedRef.current = true
    fn()
  }
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      props.onCopy(true)
      return
    } catch { /* fall through to the legacy path */ }
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      props.onCopy(ok)
    } catch {
      props.onCopy(false)
    }
  }
  return (
    <div ref={ref} className="context-menu" role="menu" aria-label="ရွေးချယ်စရာ"
      style={{ left: pos.left, top: pos.top }} onClick={(e) => e.stopPropagation()}>
      {msg && (<>
        <div className="menu-reactions" role="group" aria-label="Reaction ပေးမယ်">
          {REACTION_EMOJIS.slice(0, 8).map((e) => (
            <button key={e} type="button" aria-label={`${e} reaction ပေးမယ်`}
              onClick={act(() => props.onReact(msg, e))}>{isHeartEmoji(e) ? <IconHeart size={22} /> : e}</button>
          ))}
        </div>
        <MenuItem icon={<IconReply />} label="ပြန်ဖြေမယ်" onClick={act(() => props.onReply(msg))} />
        {msg.text && <MenuItem icon={<IconCopy />} label="စာသား ကူးမယ်" onClick={act(() => void copyText(rewriteTgLinksInText(msg.text, 'copy')))} />}
        {msg.text && <MenuItem icon={<IconGlobe />} label="ဘာသာပြန်မယ်" onClick={act(() => props.onTranslate(msg))} />}
        {(msg.isOutgoing || msg.chat.id === props.ownId) && msg.text && (
          <MenuItem icon={<IconEdit />} label="ပြင်မယ်" onClick={act(() => props.onEdit(msg))} />
        )}
        <MenuItem icon={<IconForward />} label="တခြားဆီ ပို့မယ်" onClick={act(() => props.onForward(msg))} />
        {props.canPin && (
          <MenuItem icon={<IconPin size={20} />} label={msg.isPinned ? 'ပင် ဖြုတ်မယ်' : 'ပင် ထိုးမယ်'} onClick={act(() => props.onPin(msg))} />
        )}
        {props.onTag && <MenuItem icon={<IconTag />} label="Tag တပ်မယ်" onClick={act(() => props.onTag!(msg))} />}
        {/* Destructive actions sit below a separator, never flush
            against a safe row (bug #30: delete/leave adjacency). */}
        <div className="menu-sep" role="separator" />
        <MenuItem icon={<IconTrash />} danger label="ကိုယ့်ဆီက ဖျက်မယ်" onClick={act(() => props.onDelete(msg, false))} />
        {(msg.isOutgoing || msg.chat.id === props.ownId) && (
          <MenuItem icon={<IconTrash />} danger label="လူတိုင်းဆီက ဖျက်မယ်" onClick={act(() => props.onDelete(msg, true))} />
        )}
      </>)}
      {dialog && (<>
        <MenuItem icon={<IconPin size={20} />} label={dialog.pinned ? 'ပင် ဖြုတ်မယ်' : 'ပင် ထိုးမယ်'}
          onClick={act(() => props.onDialogAction(dialog.pinned ? 'unpin' : 'pin'))} />
        <MenuItem icon={dialog.muted ? <IconBell /> : <IconMute size={20} />}
          label={dialog.muted ? 'အသံ ပြန်ဖွင့်မယ်' : 'အသံ ပိတ်မယ်'}
          onClick={act(() => props.onDialogAction(dialog.muted ? 'unmute' : 'mute'))} />
        <MenuItem icon={<IconCheck double />}
          label={readToggleAction(dialog.unread, !!dialog.manuallyUnread) === 'read' ? 'ဖတ်ပြီးလို့ မှတ်မယ်' : 'မဖတ်ရသေးလို့ မှတ်မယ်'}
          onClick={act(() => props.onDialogAction(readToggleAction(dialog.unread, !!dialog.manuallyUnread)))} />
        {archiveToggleAction(!!dialog.archived) === 'unarchive'
          ? <MenuItem icon={<IconArchive />} label="သိမ်းထားရာက ထုတ်မယ်" onClick={act(() => props.onDialogAction('unarchive'))} />
          : <MenuItem icon={<IconArchive />} label="သိမ်းထားမယ်" onClick={act(() => props.onDialogAction('archive'))} />}
        <div className="menu-sep" role="separator" />
        {dialog.kind !== 'personal' && (
          <MenuItem icon={<IconLeave />} danger label="ထွက်မယ်" onClick={act(() => props.onDialogAction('leave'))} />
        )}
        <MenuItem icon={<IconTrash />} danger label="Chat ဖျက်မယ်" onClick={act(() => props.onDialogAction('delete'))} />
      </>)}
    </div>
  )
}
