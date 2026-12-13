import { useRef, useState, type JSX } from 'react'

/* Accessibility preferences — local only, persisted in this browser.
   Applied as classes on <html>; styles live in styles.css (.a11y-*). */

export interface A11yPrefs {
  reducedMotion: boolean
  largeTargets: boolean
  strongContrast: boolean
  largeText: boolean
}

const KEY = 'xchat-a11y'
const DEFAULTS: A11yPrefs = {
  reducedMotion: false, largeTargets: false, strongContrast: false, largeText: false,
}

export function loadA11y(): A11yPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULTS }
    const parsed = JSON.parse(raw) as Partial<A11yPrefs>
    return {
      reducedMotion: parsed.reducedMotion === true,
      largeTargets: parsed.largeTargets === true,
      strongContrast: parsed.strongContrast === true,
      largeText: parsed.largeText === true,
    }
  } catch { return { ...DEFAULTS } }
}

export function applyA11y(p: A11yPrefs) {
  const el = document.documentElement
  el.classList.toggle('a11y-reduced-motion', p.reducedMotion)
  el.classList.toggle('a11y-large-targets', p.largeTargets)
  el.classList.toggle('a11y-strong-contrast', p.strongContrast)
  el.classList.toggle('a11y-large-text', p.largeText)
}

/** Call once before first render (main.tsx) so prefs apply without a flash. */
export function initA11y() { applyA11y(loadA11y()) }

const IconMotion = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h4l2-5 4 10 2-5h4" /></svg>
)
const IconTarget = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" /></svg>
)
const IconContrast = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></svg>
)
const IconText = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 19 9.5 5 15 19M5.8 14h7.4M16.5 19l2.2-6 2.3 6M17.4 16.8h2.7" /></svg>
)

const ROWS: {
  key: keyof A11yPrefs; icon: () => JSX.Element; title: string; desc: string
}[] = [
  {
    key: 'reducedMotion', icon: IconMotion,
    title: 'လှုပ်ရှားမှု လျှော့မယ်',
    desc: 'Animation နဲ့ transition တွေ ပိတ်ထားမယ်။ ဖုန်း ဆက်တင်မှာ လျှော့ထားရင်လည်း အလိုအလျောက် လိုက်နာတယ်။',
  },
  {
    key: 'largeTargets', icon: IconTarget,
    title: 'နှိပ်ရန် နေရာ ကြီးမယ်',
    desc: 'ခလုတ်တွေ၊ chat စာရင်းနဲ့ tab တွေရဲ့ နှိပ်ရမယ့် နေရာ ပိုကြီးလာမယ်။',
  },
  {
    key: 'strongContrast', icon: IconContrast,
    title: 'အရောင် ဆန့်ကျင်ဘက် ပိုထင်ရှားမယ်',
    desc: 'စာလုံးနဲ့ မျဉ်းတွေကို အလင်း/အမှောင် နှစ်မျိုးလုံးမှာ ပိုဖတ်လွယ်အောင် လုပ်ပေးမယ်။',
  },
  {
    key: 'largeText', icon: IconText,
    title: 'အင်တာဖေ့စ် စာလုံး ကြီးမယ်',
    desc: 'ဆက်တင်နဲ့ ခလုတ်တွေက စာလုံးတွေ ကြီးလာမယ်။ Message စာလုံး အရွယ်ကတော့ အသွင်အပြင်ထဲမှာ သီးသန့် ချိန်လို့ရတယ်။',
  },
]

export function AccessibilitySection(props: { setError: (s: string | null) => void }) {
  const [prefs, setPrefs] = useState<A11yPrefs>(loadA11y)
  const prefsRef = useRef(prefs)
  const toggle = (key: keyof A11yPrefs, value: boolean) => {
    /* Ref mirror + write-first: two-finger toggles in one tick lost
       one another via the stale closure, and a failed write applied
       the change anyway until reload silently reverted it. */
    const next = { ...prefsRef.current, [key]: value }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {
      props.setError('ဆက်တင် သိမ်းလို့ မရဘူး။ Browser သိုလှောင်မှု ပြည့်နေလား စစ်ပါ။')
      return
    }
    prefsRef.current = next
    setPrefs(next)
    applyA11y(next)
  }
  return (
    <>
      <p className="sheet-section">အသုံးပြုလွယ်ကူမှု</p>
      {ROWS.map(({ key, icon: Icon, title, desc }) => (
        <label key={key} className="toggle-row">
          <span className="a11y-icon" aria-hidden="true"><Icon /></span>
          <span className="toggle-main">
            <strong>{title}</strong>
            <span>{desc}</span>
          </span>
          <input type="checkbox" className="toggle-input" checked={prefs[key]}
            aria-label={title}
            onChange={(e) => toggle(key, e.target.checked)} />
          <span className="toggle-switch" aria-hidden="true" />
        </label>
      ))}
      <p className="sheet-note">ဒီ ဆက်တင်တွေက ဒီ browser ထဲမှာပဲ သိမ်းထားပြီး ချက်ချင်း အကျိုးသက်ရောက်တယ်။</p>
    </>
  )
}

/* Sheet focus order: keep Tab inside the topmost open sheet/dialog for
   keyboard users, move focus into a sheet opened from the keyboard, and
   restore it to the opener on close. Touch users are untouched (no focus
   stealing, no surprise on-screen keyboard). */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusablesIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  )
}

function topSheet(): HTMLElement | null {
  /* alertdialog too: the PhooSar delete confirm portals to <body>
     without a .sheet-backdrop, so Tab walked straight past it into
     the bottom nav/FABs behind it and Enter switched tabs under the
     open confirm. */
  const all = [...document.querySelectorAll<HTMLElement>('.sheet-backdrop > .sheet, [role="dialog"]:not(.settings-page), [role="alertdialog"], .compose-menu')]
  const visible = all.filter((el) => el.getClientRects().length > 0)
  return visible.length ? visible[visible.length - 1] : null
}

/** Pure wrap-around index for Tab trapping (exported for tests). */
export function trapIndex(current: number, count: number, backwards: boolean): number {
  if (count <= 0) return -1
  if (current < 0) return backwards ? count - 1 : 0
  return (current + (backwards ? -1 : 1) + count) % count
}

let focusTrapInstalled = false
export function initFocusTrap() {
  if (focusTrapInstalled || typeof document === 'undefined') return
  focusTrapInstalled = true
  let keyboard = false
  let openSheet: HTMLElement | null = null
  let opener: HTMLElement | null = null

  document.addEventListener('pointerdown', () => { keyboard = false }, true)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') keyboard = true
    if (e.key !== 'Tab') return
    const sheet = topSheet()
    if (!sheet) return
    const items = focusablesIn(sheet)
    if (!items.length) { e.preventDefault(); return }
    const idx = items.indexOf(document.activeElement as HTMLElement)
    const atEdge = e.shiftKey ? idx <= 0 : idx === items.length - 1
    if (idx === -1 || atEdge) {
      e.preventDefault()
      items[trapIndex(idx, items.length, e.shiftKey)]?.focus()
    }
  }, true)

  const sync = () => {
    const sheet = topSheet()
    if (sheet === openSheet) return
    const prev = openSheet
    openSheet = sheet
    if (sheet) {
      sheet.setAttribute('aria-modal', 'true')
      if (!sheet.hasAttribute('role')) sheet.setAttribute('role', 'dialog')
      if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1')
      if (keyboard && !sheet.contains(document.activeElement)) {
        opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const items = focusablesIn(sheet)
        ;(items.find((el) => el.hasAttribute('autofocus')) ?? items[0] ?? sheet).focus?.()
      }
    } else if (prev && keyboard && opener && document.contains(opener)) {
      opener.focus()
      opener = null
    }
  }
  const touchesSheet = (n: Node) => n instanceof HTMLElement &&
    (n.matches('.sheet-backdrop, .sheet, [role="dialog"], [role="alertdialog"], .compose-menu') || !!n.querySelector('.sheet-backdrop, [role="dialog"], [role="alertdialog"], .compose-menu'))
  new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes, ...r.removedNodes].some(touchesSheet))) sync()
  }).observe(document.documentElement, { childList: true, subtree: true })
}
