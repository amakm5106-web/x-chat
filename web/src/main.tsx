import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initA11y, initFocusTrap } from './a11y'
import { initPower } from './power'
import './styles.css'

initA11y()
initFocusTrap()
initPower()

/* Zoom lock (user 2026-12-13): the app screen must not pinch/double-tap
   zoom. Viewport meta + touch-action CSS cover most browsers; iOS
   Safari ignores user-scalable, so also block gesturestart and
   multi-touch moves. Single-touch scroll/composer are untouched.
   The photo viewer keeps its own pinch handling (touch-action:none
   + pointer events), so multi-touch inside it is left alone. */
document.addEventListener('gesturestart', (e) => e.preventDefault())
document.addEventListener('gesturechange', (e) => e.preventDefault())
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1 && !(e.target as HTMLElement).closest('.photo-viewer')) {
    e.preventDefault()
  }
}, { passive: false })

/* App-shell cache: repeat opens paint instantly. Registration is
   deferred to idle so it never competes with first paint. */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const register = () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) }
  if ('requestIdleCallback' in window) requestIdleCallback(register, { timeout: 4000 })
  else setTimeout(register, 1500)
}

/* Update announcement (server-driven, no reinstall): the Android shell
   calls __xchatCheckUpdate on resume; also checked on load, on tab
   visibility return, and every 30 minutes. Announcement text is set via
   textContent only (never innerHTML) so server data cannot inject HTML. */
let lastConfigCheck = 0
async function checkAppConfig() {
  const now = Date.now()
  if (now - lastConfigCheck < 60_000) return
  lastConfigCheck = now
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration()
      reg?.update().catch(() => {})
    }
    let res = await fetch('/phoosar-api/app/config', {
      headers: { accept: 'application/json' },
    }).catch(() => null)
    if (!res?.ok) {
      res = await fetch('https://phoosar-api-mm.vercel.app/app/config', {
        headers: { accept: 'application/json' },
      })
    }
    if (!res.ok) return
    const cfg = (await res.json()) as {
      announcement?: string
      apkUrl?: string
      updateNotes?: string
    }
    const text = (cfg.announcement || cfg.updateNotes || '').trim()
    const existing = document.getElementById('xchat-announce')
    if (!text) {
      existing?.remove()
      return
    }
    if (existing?.dataset.text === text) return
    existing?.remove()
    const bar = document.createElement('div')
    bar.id = 'xchat-announce'
    bar.dataset.text = text
    bar.setAttribute('role', 'status')
    bar.style.cssText =
      'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 10px);' +
      'z-index:9999;display:flex;gap:10px;align-items:center;padding:12px 14px;' +
      'border-radius:16px;background:rgba(28,28,30,.92);color:#fff;' +
      'font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35);' +
      'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)'
    const span = document.createElement('span')
    span.textContent = text
    span.style.flex = '1'
    bar.appendChild(span)
    if (cfg.apkUrl && cfg.apkUrl.startsWith('https://')) {
      const btn = document.createElement('button')
      btn.textContent = 'Download'
      btn.style.cssText =
        'border:0;border-radius:10px;padding:8px 12px;background:#fff;color:#111;' +
        'font:600 13px system-ui,sans-serif;cursor:pointer'
      btn.onclick = () => window.open(cfg.apkUrl, '_blank', 'noopener')
      bar.appendChild(btn)
    }
    const close = document.createElement('button')
    close.textContent = '✕'
    close.setAttribute('aria-label', 'ပိတ်မယ်')
    close.style.cssText =
      'border:0;background:transparent;color:#fff;font-size:15px;cursor:pointer;padding:4px'
    close.onclick = () => bar.remove()
    bar.appendChild(close)
    document.body.appendChild(bar)
  } catch {
    /* offline / config unavailable: stay silent, app keeps working */
  }
}
;(window as unknown as { __xchatCheckUpdate?: () => void }).__xchatCheckUpdate =
  () => void checkAppConfig()
setTimeout(() => void checkAppConfig(), 2500)
setInterval(() => void checkAppConfig(), 30 * 60_000)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkAppConfig()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
