/* Fullscreen + PWA install helpers.
   Browsers only allow requestFullscreen from a user gesture, so "auto
   fullscreen" means: first tap/keypress after load. An installed PWA
   (display: fullscreen in the manifest) opens fullscreen immediately. */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function canFullscreen(): boolean {
  return typeof document !== 'undefined'
    && !!document.documentElement.requestFullscreen
    && document.fullscreenEnabled !== false
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(display-mode: fullscreen)').matches
    || window.matchMedia('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true
}

export function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const ios = /iphone|ipad|ipod/i.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && !/crios|fxios|edgios/i.test(ua)
}

export async function requestFullscreen(): Promise<boolean> {
  if (!canFullscreen() || document.fullscreenElement) return !!document.fullscreenElement
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
    return true
  } catch {
    try {
      await document.documentElement.requestFullscreen()
      return true
    } catch {
      return false
    }
  }
}

export async function exitFullscreen(): Promise<void> {
  try { await document.exitFullscreen() } catch { /* already out */ }
}
