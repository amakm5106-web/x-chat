import { useEffect, useRef } from 'react'
import { IconGear } from './ui'
import { badgeCount } from './navcore'

export type NavTab = 'chats' | 'phoosar' | 'news' | 'settings' | 'profile'

/* What the + menu can start; each lands in the matching section of
   the New Chat sheet (contacts live there now, not in a tab). */
export type ComposeAction = 'chat' | 'channel' | 'group' | 'add-contact' | 'contacts'

const ip = {
  width: 23, height: 23, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconChats = () => (
  <svg {...ip}><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" /></svg>
)
const IconHeart = () => (
  <svg {...ip}><path d="M12 20.5S3.5 15.4 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 5.8-8.5 10.9-8.5 10.9Z" /></svg>
)
const IconNews = () => (
  <svg {...ip}>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H19v13.5a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 17.5Z" />
    <path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H19" />
    <path d="M8 8h7M8 11.5h5" />
  </svg>
)
const IconProfile = () => (
  <svg {...ip}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></svg>
)
const IconCompose = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
)
const IconCameraFab = () => (
  <svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13.5" r="3.5" />
  </svg>
)
const TABS: { id: NavTab; label: string; icon: () => React.ReactNode }[] = [
  { id: 'chats', label: 'Chat', icon: IconChats },
  { id: 'phoosar', label: 'ဖူးစာ', icon: IconHeart },
  { id: 'news', label: 'News', icon: IconNews },
  { id: 'settings', label: 'ဆက်တင်', icon: IconGear },
  { id: 'profile', label: 'ပရိုဖိုင်', icon: IconProfile },
]

/* Floating pill bottom navigation (Telegram Android style, own implementation) */
export function BottomNav(props: {
  active: NavTab
  unread: number
  phoosarBadge?: number
  showFabs: boolean
  /* The camera FAB talks to StoriesRow via a window event; that row
     mounts ~1.4s after sign-in, so an earlier tap dispatched into
     the void and did nothing. Hide the button until its listener
     exists (the stack is bottom-anchored, compose does not move). */
  showCamera?: boolean
  /* Search / peer info / folder manager / passcode lock cover the nav.
     It stays mounted and slides/fades out instead of unmounting —
     unmounting replayed the entrance animation on every return
     (search cancel, sheet close, unlock). */
  hidden?: boolean
  onTab: (t: NavTab) => void
  onCompose: () => void
  onCamera: () => void
}) {
  const activeIndex = TABS.findIndex((t) => t.id === props.active)
  const showFabs = props.showFabs && !props.hidden
  const unread = badgeCount(props.unread)
  const phoosarBadge = badgeCount(props.phoosarBadge)
  const navRef = useRef<HTMLElement>(null)
  const fabRef = useRef<HTMLDivElement>(null)
  // visibility:hidden + tabIndex -1 keep hidden controls out of the tab
  // order, but a control focused before hiding keeps focus and Enter
  // would still activate it invisibly — blur it when hiding.
  useEffect(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement)) return
    if (props.hidden && navRef.current?.contains(active)) active.blur()
    if (!showFabs && fabRef.current?.contains(active)) active.blur()
  }, [props.hidden, showFabs])
  return (
    <>
      {/* FABs stay mounted and slide/fade out on scroll-down: unmounting
          replayed the entrance animation on every scroll-up return and
          dropped keyboard focus. Hidden = visibility:hidden (out of tab
          order) + aria-hidden + no pointer events. */}
      <div ref={fabRef} className={`fab-stack ${showFabs ? '' : 'fab-stack-hidden'}`}
        aria-hidden={!showFabs}>
        {props.showCamera && (
          <button type="button" className="fab fab-camera" aria-label="Story တင်မယ်" title="Story တင်မယ်"
            tabIndex={showFabs ? 0 : -1}
            onClick={props.onCamera}><IconCameraFab /></button>
        )}
        <button type="button" className="fab fab-compose" aria-label="အသစ် ဖန်တီးမယ်" title="အသစ် ဖန်တီးမယ်"
          aria-haspopup="menu"
          tabIndex={showFabs ? 0 : -1}
          onClick={props.onCompose}><IconCompose /></button>
      </div>
      <nav ref={navRef} className={`bottom-nav ${props.hidden ? 'bottom-nav-hidden' : ''}`}
        aria-label="အဓိက menu" aria-hidden={props.hidden || undefined}>
        <span className="bottom-nav-indicator" aria-hidden="true"
          style={{ transform: `translateX(${activeIndex * 100}%)` }} />
        {TABS.map((t) => (
          <button key={t.id} type="button"
            className={`bottom-nav-tab ${props.active === t.id ? 'active' : ''}`}
            tabIndex={props.hidden ? -1 : 0}
            aria-current={props.active === t.id ? 'page' : undefined}
            aria-label={t.id === 'chats' && unread > 0 ? `${t.label}၊ မဖတ်ရသေး ${unread}`
              : t.id === 'phoosar' && phoosarBadge > 0 ? `${t.label}၊ Like အသစ် ${phoosarBadge}` : t.label}
            onClick={() => props.onTab(t.id)}>
            <span className="bottom-nav-icon">
              {t.icon()}
              {t.id === 'chats' && unread > 0 && (
                <span className="bottom-nav-badge">{unread > 99 ? '99+' : unread}</span>
              )}
              {t.id === 'phoosar' && phoosarBadge > 0 && (
                <span className="bottom-nav-badge">{phoosarBadge > 99 ? '99+' : phoosarBadge}</span>
              )}
            </span>
            <span className="bottom-nav-label" title={t.label}>{t.label}</span>
          </button>
        ))}
      </nav>
    </>
  )
}

/* ---- + compose menu: round buttons fan up from the FAB ---- */
const mp = {
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const COMPOSE_ITEMS: {
  id: ComposeAction; label: string; sub: string; icon: React.ReactNode
}[] = [
  {
    id: 'channel', label: 'Channel အသစ်', sub: 'Channel ဖန်တီးမယ်',
    icon: (<svg {...mp}><path d="m3 11 14-6v14L3 13Z" /><path d="M7 13.5V18a2 2 0 0 0 4 0v-3.2" /><path d="M20.5 9.5a4 4 0 0 1 0 5" /></svg>),
  },
  {
    id: 'group', label: 'Group အသစ်', sub: 'အဖွဲ့ဝင် ရွေးပြီး ဖန်တီးမယ်',
    icon: (<svg {...mp}><circle cx="9" cy="8.5" r="3.4" /><path d="M2.8 20a6.4 6.4 0 0 1 12.4 0" /><path d="M16 5.6a3.4 3.4 0 0 1 0 5.8M18.6 14.4A6.4 6.4 0 0 1 21.2 20" /></svg>),
  },
  {
    id: 'add-contact', label: 'အဆက်အသွယ် ထည့်မယ်', sub: 'ဖုန်းနံပါတ်နဲ့ ထည့်မယ်',
    icon: (<svg {...mp}><circle cx="10.5" cy="8" r="3.8" /><path d="M3.5 20.5a7 7 0 0 1 11.4-5.4" /><path d="M18.5 15.5v6M15.5 18.5h6" /></svg>),
  },
  {
    id: 'contacts', label: 'အဆက်အသွယ်များ', sub: 'ရှာမယ်၊ ပြင်မယ်၊ ဖျက်မယ်',
    icon: (<svg {...mp}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="10" r="3.2" /><path d="M5.8 19.2a7 7 0 0 1 12.4 0" /></svg>),
  },
  {
    id: 'chat', label: 'Chat အသစ်', sub: 'လူရှာပြီး စကားစမယ်',
    icon: (<svg {...mp}><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" /><path d="M12 8.5v6M9 11.5h6" /></svg>),
  },
]

export function ComposeMenu(props: {
  onPick: (action: ComposeAction) => void
  onClose: () => void
}) {
  const firstRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    /* Land keyboard focus on the nearest action (Chat အသစ်, last
       in the fan) instead of leaving it on the covered FAB. */
    firstRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="compose-menu-backdrop" onClick={props.onClose}>
      <div className="compose-menu" role="menu" aria-label="အသစ် ဖန်တီးမယ်"
        onClick={(e) => e.stopPropagation()}>
        {COMPOSE_ITEMS.map((item, i) => (
          <button key={item.id} type="button" role="menuitem"
            ref={i === COMPOSE_ITEMS.length - 1 ? firstRef : undefined}
            className="compose-menu-item"
            style={{ animationDelay: `${(COMPOSE_ITEMS.length - 1 - i) * 45}ms` }}
            onClick={() => props.onPick(item.id)}>
            <span className="compose-menu-label">
              <strong>{item.label}</strong>
              <span>{item.sub}</span>
            </span>
            <span className="compose-menu-icon" aria-hidden="true">{item.icon}</span>
          </button>
        ))}
        <button type="button" className="compose-menu-close" onClick={props.onClose}
          aria-label="Menu ပိတ်မယ်" title="ပိတ်မယ်">
          <IconCompose />
        </button>
      </div>
    </div>
  )
}

export { OwnProfileSheet as ProfileSheet } from './profile'
