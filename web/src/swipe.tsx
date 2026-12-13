import { useEffect, useRef, useState, type ReactNode } from 'react'
import { swipeSettle } from './appcore'

/* Swipe gestures: chat-list swipe actions, message swipe-to-reply.
   Pointer Events with axis locking so vertical scrolling stays native
   (touch-action: pan-y in CSS). Only one chat row stays open at a time. */

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconArchive = () => (
  <svg {...ip}><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" /><path d="M10 13h4" /></svg>
)
export const IconReply = () => (
  <svg {...ip}><path d="M9 17 4 12l5-5" /><path d="M4 12h9a7 7 0 0 1 7 7v1" /></svg>
)
export const IconRead = () => (
  <svg {...ip}><path d="m2 13 4 4L14 9" /><path d="m10 17 2 2 8-8" transform="translate(0 -2)" /></svg>
)
export const IconUnread = () => (
  <svg {...ip}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" /></svg>
)
export const IconSound = () => (
  <svg {...ip}><path d="M11 5 6 9H3v6h3l5 4Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>
)
export const IconPinBig = () => (
  <svg {...ip}><path d="M12 17v5" /><path d="M9 3h6l-1 7 3 3H7l3-3Z" /></svg>
)
export const IconMuteBig = () => (
  <svg {...ip}><path d="M11 5 6 9H3v6h3l5 4Z" /><path d="m16 9 5 6M21 9l-5 6" /></svg>
)

export interface SwipeAction {
  id: string
  label: string
  icon: ReactNode
  tone?: 'neutral' | 'accent' | 'archive'
  onAction: () => void
}

const ACTION_W = 76
const OPEN_EVENT = 'xchat-swipe-open'

export function SwipeRow({ rowId, leading, trailing, fullLeading, fullTrailing, children }: {
  rowId: string
  leading?: SwipeAction[]
  trailing?: SwipeAction[]
  fullLeading?: SwipeAction
  fullTrailing?: SwipeAction
  children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ id: number; x: number; y: number; base: number; axis: '' | 'x' | 'y'; t: number; moved: boolean } | null>(null)
  const dxRef = useRef(0)
  const suppressClickUntil = useRef(0)
  dxRef.current = dx
  const leadW = (leading?.length ?? 0) * ACTION_W
  const trailW = (trailing?.length ?? 0) * ACTION_W

  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== rowId && dxRef.current !== 0) setDx(0)
    }
    window.addEventListener(OPEN_EVENT, onOther)
    return () => window.removeEventListener(OPEN_EVENT, onOther)
  }, [rowId])

  const clamp = (v: number) => {
    const maxR = leadW ? Math.max(leadW, 240) : 0
    const maxL = trailW ? Math.max(trailW, 240) : 0
    if (v > maxR) return maxR + (v - maxR) * 0.25
    if (v < -maxL) return -maxL + (v + maxL) * 0.25
    return v
  }

  const wrapRef = useRef<HTMLDivElement>(null)
  const settle = (v: number, velocity: number) => {
    // Full-swipe threshold follows the real row width (320 was wrong
    // on wide sidebars/landscape — archive fired at ~40% of the row).
    const width = wrapRef.current?.clientWidth ?? 320
    const where = swipeSettle(v, velocity, leadW, trailW, width)
    if (where === 'full-trailing' && fullTrailing) { setDx(0); fullTrailing.onAction(); return }
    if (where === 'full-leading' && fullLeading) { setDx(0); fullLeading.onAction(); return }
    if ((where === 'trailing' || where === 'full-trailing') && trailW) {
      setDx(-trailW); window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: rowId })); return
    }
    if ((where === 'leading' || where === 'full-leading') && leadW) {
      setDx(leadW); window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: rowId })); return
    }
    setDx(0)
  }

  return (
    <div className="swipe-wrap" ref={wrapRef}>
      {leading && leading.length > 0 && (
        <div className="swipe-actions swipe-leading" aria-hidden={dx <= 0}>
          {leading.map((a) => (
            <button key={a.id} type="button" tabIndex={dx > 0 ? 0 : -1}
              className={`swipe-action tone-${a.tone ?? 'neutral'}`}
              onClick={() => { setDx(0); a.onAction() }}>
              {a.icon}<span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      {trailing && trailing.length > 0 && (
        <div className="swipe-actions swipe-trailing" aria-hidden={dx >= 0}>
          {trailing.map((a) => (
            <button key={a.id} type="button" tabIndex={dx < 0 ? 0 : -1}
              className={`swipe-action tone-${a.tone ?? 'neutral'}`}
              onClick={() => { setDx(0); a.onAction() }}>
              {a.icon}<span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <div className={`swipe-content ${dragging ? 'dragging' : ''}`}
        style={{ transform: `translateX(${dx}px)` }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          /* A second finger used to overwrite the drag origin, so the
             first finger's release settled (or full-swiped/archive)
             from the wrong coordinates. One pointer owns the drag. */
          if (start.current) return
          start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: dxRef.current, axis: '', t: Date.now(), moved: false }
        }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s || e.pointerId !== s.id) return
          const mx = e.clientX - s.x
          const my = e.clientY - s.y
          if (!s.axis) {
            if (Math.abs(mx) < 9 && Math.abs(my) < 9) return
            s.axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y'
            if (s.axis === 'x') {
              setDragging(true)
              ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
            }
          }
          if (s.axis !== 'x') return
          s.moved = true
          setDx(clamp(s.base + mx))
        }}
        onPointerUp={(e) => {
          const s = start.current
          if (!s || e.pointerId !== s.id) return
          start.current = null
          setDragging(false)
          if (s.axis === 'x') {
            suppressClickUntil.current = Date.now() + 350
            const dt = Math.max(1, Date.now() - s.t)
            settle(dxRef.current, (e.clientX - s.x) / dt)
          }
        }}
        onPointerCancel={(e) => {
          if (start.current && e.pointerId !== start.current.id) return
          // Restore the pre-drag position: cancelling a drag on an
          // already-open row used to slam it shut.
          const base = start.current?.base ?? 0
          start.current = null; setDragging(false); setDx(base)
        }}
        onClickCapture={(e) => {
          if (Date.now() < suppressClickUntil.current) {
            e.preventDefault(); e.stopPropagation(); return
          }
          const wasOpen = Math.abs(dxRef.current) > 4
          if (wasOpen && !dragging) {
            // Tapping an open row closes it instead of opening the chat.
            e.preventDefault(); e.stopPropagation(); setDx(0)
          }
        }}
        onContextMenuCapture={() => { if (dxRef.current !== 0) setDx(0) }}
      >
        {children}
      </div>
    </div>
  )
}

/* Drag a message left to reply (Telegram-style). Springs back after. */
export function SwipeReply({ enabled, onReply, children, className, ...rest }: {
  enabled: boolean
  onReply: () => void
  children: ReactNode
  className?: string
} & React.HTMLAttributes<HTMLDivElement>) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ id: number; x: number; y: number; axis: '' | 'x' | 'y'; fired: boolean } | null>(null)
  const THRESHOLD = 56

  /* Disabling mid-drag (message deleted / chat switched) used to keep
     the offset + armed start, so re-enabling showed a shifted bubble
     and the next release could fire a reply nobody swiped for. */
  useEffect(() => {
    if (!enabled) { start.current = null; setDragging(false); setDx(0) }
  }, [enabled])

  if (!enabled) return <div className={className} {...rest}>{children}</div>

  return (
    <div className={`swipe-reply ${className ?? ''}`} {...rest}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if ((e.target as HTMLElement).closest('button, a, input, audio, video, select, textarea')) return
        /* One pointer owns the drag (same fix as SwipeRow): a second
           finger overwrote the origin, then the first finger's
           release/cancel fired or killed the reply from wrong coords. */
        if (start.current) return
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: '', fired: false }
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (!s || e.pointerId !== s.id) return
        const mx = e.clientX - s.x
        const my = e.clientY - s.y
        if (!s.axis) {
          if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
          s.axis = mx < -6 && Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y'
          if (s.axis === 'x') {
            setDragging(true)
            ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
          }
        }
        if (s.axis !== 'x') return
        const next = Math.max(-84, Math.min(0, mx))
        setDx(next)
        if (!s.fired && next <= -THRESHOLD) {
          s.fired = true
          try { navigator.vibrate?.(12) } catch { /* ignore */ }
        }
      }}
      onPointerUp={(e) => {
        const s = start.current
        if (!s || e.pointerId !== s.id) return
        start.current = null
        setDragging(false)
        setDx(0)
        if (s.axis === 'x' && s.fired) onReply()
      }}
      onPointerCancel={(e) => {
        if (!start.current || e.pointerId !== start.current.id) return
        start.current = null; setDragging(false); setDx(0)
      }}
    >
      <span className={`swipe-reply-icon ${dx <= -THRESHOLD ? 'ready' : ''}`}
        style={{ opacity: Math.min(1, Math.abs(dx) / THRESHOLD) }} aria-hidden="true">
        <IconReply />
      </span>
      <div className={`swipe-reply-content ${dragging ? 'dragging' : ''}`}
        style={{ transform: `translateX(${dx}px)` }}>
        {children}
      </div>
    </div>
  )
}
