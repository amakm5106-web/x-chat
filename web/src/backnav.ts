import { useEffect, useRef } from 'react'

// Android/browser Back navigation: one history entry per open UI layer.
//
// Layers register themselves (chat, sheet, viewer, menu, ...) with a
// priority; the manager keeps history depth == number of open layers.
// - Opening a layer pushState()s, so phone Back pops that entry and we
//   close the topmost layer instead of leaving the app.
// - Closing a layer from the UI consumes its history entry with
//   history.go(-n) (popstate suppressed), so the next Back is not wasted
//   on an already-closed layer and never reopens anything.
// - At the root (no layers) there are no app entries left, so Back exits
//   the page/app naturally. We never trap the user at root.

export interface BackLayer {
  id: string
  priority: number
  close: () => void
}

export interface HistoryAdapter {
  depth: () => number | null
  push: (depth: number) => void
  replace: (depth: number) => void
  go: (delta: number) => void
  listen: (fn: (depth: number | null) => void) => () => void
}

const browserHistory: HistoryAdapter = {
  depth: () => {
    const s = window.history.state as { xchatDepth?: unknown } | null
    return s && typeof s.xchatDepth === 'number' ? s.xchatDepth : null
  },
  push: (depth) => window.history.pushState({ xchatDepth: depth }, ''),
  replace: (depth) =>
    window.history.replaceState(
      { ...(window.history.state as object | null), xchatDepth: depth },
      '',
    ),
  go: (delta) => window.history.go(delta),
  listen: (fn) => {
    const handler = (e: PopStateEvent) => {
      const s = e.state as { xchatDepth?: unknown } | null
      fn(s && typeof s.xchatDepth === 'number' ? s.xchatDepth : null)
    }
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  },
}

export class BackStack {
  private layers = new Map<string, BackLayer>()
  private order: string[] = [] // registration order, tie-breaker
  private depth = 0 // history entries we believe are ours above root
  private suppress = 0 // popstates to ignore (our own history.go calls)
  private closingFromBack = false
  private unlisten: (() => void) | null = null

  private hist: HistoryAdapter
  constructor(hist: HistoryAdapter = browserHistory) {
    this.hist = hist
  }

  start() {
    if (this.unlisten) return
    // Tag the initial entry as root (depth 0) without adding an entry,
    // so Back at root leaves the app instead of hitting a fake entry.
    if (this.hist.depth() === null) this.hist.replace(0)
    else this.depth = this.hist.depth() ?? 0
    this.unlisten = this.hist.listen((d) => this.onPop(d))
    this.reconcile()
  }

  stop() {
    this.unlisten?.()
    this.unlisten = null
  }

  /** Register/update an open layer, or pass null to mark it closed. */
  set(layer: BackLayer | null, id?: string) {
    const key = layer?.id ?? id
    if (!key) return
    if (layer) {
      if (!this.layers.has(key)) this.order.push(key)
      this.layers.set(key, layer)
    } else if (this.layers.delete(key)) {
      this.order = this.order.filter((k) => k !== key)
    }
    this.reconcile()
  }

  /** Replace the whole layer set at once (App-level layers). */
  setMany(prefix: string, layers: BackLayer[]) {
    const keep = new Set(layers.map((l) => l.id))
    for (const key of [...this.layers.keys()]) {
      if (key.startsWith(prefix) && !keep.has(key)) {
        this.layers.delete(key)
        this.order = this.order.filter((k) => k !== key)
      }
    }
    for (const layer of layers) {
      if (!this.layers.has(layer.id)) this.order.push(layer.id)
      this.layers.set(layer.id, layer)
    }
    this.reconcile()
  }

  get size() {
    return this.layers.size
  }

  /**
   * Native-shell Back (Android WebView): close the topmost layer
   * synchronously and consume its history entry. Returns false at
   * root so the shell can exit. Direct close (not history.back())
   * because the shell already intercepted the press — going through
   * popstate adds an async hop that can race the shell's fallback.
   */
  handleBack(): boolean {
    const top = this.topmost()
    if (!top) return false
    this.layers.delete(top.id)
    this.order = this.order.filter((k) => k !== top.id)
    top.close()
    this.reconcile() // consumes the layer's history entry (suppressed)
    return true
  }

  private topmost(): BackLayer | null {
    let best: BackLayer | null = null
    let bestIdx = -1
    for (const [id, layer] of this.layers) {
      const idx = this.order.indexOf(id)
      if (
        !best ||
        layer.priority > best.priority ||
        (layer.priority === best.priority && idx > bestIdx)
      ) {
        best = layer
        bestIdx = idx
      }
    }
    return best
  }

  private reconcile() {
    if (!this.unlisten) return
    const want = this.layers.size
    if (want > this.depth) {
      // Layers opened: one history entry each. If a suppressed
      // history.go() is still in flight it will land below `want`;
      // onPop re-reconciles and pushes back up.
      for (let d = this.depth + 1; d <= want; d++) this.hist.push(d)
      this.depth = want
    } else if (want < this.depth && !this.closingFromBack) {
      // Layers closed from the UI: consume their entries so the next
      // Back press acts on the next layer (or exits at root).
      const delta = this.depth - want
      this.suppress += 1 // one popstate per go(), regardless of delta
      this.depth = want
      this.hist.go(-delta)
    }
  }

  private onPop(eventDepth: number | null) {
    if (this.suppress > 0) {
      this.suppress -= 1
      // Our own go() landed. Only push back up if layers reopened
      // meanwhile; never go() further down here — further UI closes
      // already queued their own go() calls.
      this.depth = eventDepth ?? 0
      const want = this.layers.size
      if (want > this.depth) {
        for (let d = this.depth + 1; d <= want; d++) this.hist.push(d)
        this.depth = want
      }
      return
    }
    const target = eventDepth ?? 0
    this.depth = target
    if (target < this.layers.size) {
      // User pressed Back: close topmost layer(s) down to target.
      this.closingFromBack = true
      try {
        let guard = 0
        while (this.layers.size > target && guard++ < 50) {
          const top = this.topmost()
          if (!top) break
          // Remove first so a close() that unregisters is a no-op,
          // then run the UI close (state update -> set(null)).
          this.layers.delete(top.id)
          this.order = this.order.filter((k) => k !== top.id)
          top.close()
        }
      } finally {
        this.closingFromBack = false
      }
      // close() handlers update React state async; layers may be
      // re-registered by effects with the same ids before state lands.
      // reconcile() in set() will push entries back if that happens,
      // and the effect re-run with closed state removes them again.
      this.reconcile()
    } else if (target > this.layers.size) {
      // Forward button into an entry whose layer is already closed:
      // step back to the entry matching the open layers.
      this.suppress += 1
      this.depth = this.layers.size
      this.hist.go(-(target - this.layers.size))
    }
  }
}

export const backStack = new BackStack()

let started = false
export function initBackNav() {
  if (started || typeof window === 'undefined') return
  started = true
  backStack.start()
  // Android WebView shell: native Back asks the webapp first. Returns
  // true when a layer was closed; false at root so the shell can exit.
  ;(window as unknown as { __xchatBack?: () => boolean }).__xchatBack = () =>
    backStack.handleBack()
}

/**
 * React hook: while `open` is true, phone/browser Back closes this layer
 * (instead of leaving the app). Closing it from the UI consumes the
 * history entry, so Back presses always act on the topmost open layer.
 */
export function useBackLayer(id: string, priority: number, open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    initBackNav()
    if (open) backStack.set({ id, priority, close: () => closeRef.current() })
    else backStack.set(null, id)
  }, [id, priority, open])
  useEffect(() => () => backStack.set(null, id), [id])
}
