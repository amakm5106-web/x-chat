/* FAB auto-hide scroll logic, kept pure for tests.
 *
 * The old handler compared each scroll event against the previous one
 * and required a >24px jump in a single event, updating the reference
 * every event — so a slow, steady scroll (many small events) never hid
 * the FABs, and a slow scroll back up never brought them back. This
 * accumulates same-direction distance instead: hide after ~48px of
 * downward travel past the top zone, show after ~48px upward, and
 * always show near the top. Direction flips restart the accumulation
 * so jitter around one spot cannot toggle the FABs. */

/* Single-pane breakpoint. styles.css switches at max-width:760px, but
 * JS sites mixed `< 760` and `<= 760` — at exactly 760px CSS was
 * single-pane (sidebar/chat hidden, nav hidden in chat) while Ctrl+K
 * and hashtag search opened search inside the hidden sidebar and the
 * edge-swipe back gesture was dead. One helper, one boundary. */
export const MOBILE_NAV_MAX_WIDTH = 760
export function isMobileNavWidth(width: number): boolean {
  return width <= MOBILE_NAV_MAX_WIDTH
}

/* The main shell paints before the session check resolves (me null).
 * Every tab destination except Chats renders only with a signed-in
 * user, so tapping one then moved the indicator, opened nothing, and
 * the sheet popped open by itself whenever sign-in finally landed.
 * Gate those taps until me exists. */
export function canOpenNavTab(tab: string, hasMe: boolean): boolean {
  return tab === 'chats' || hasMe
}

/* FAB visibility: the stack floats above sheets (z 54 > backdrop 50),
 * so every covering state must gate it explicitly — CSS :has() hiding
 * alone left the buttons in the tab order, and states CSS does not
 * cover (passcode lock, search, folder manager opened from the list,
 * sender profile) left them visible/tappable on top: compose floated
 * over search results and the folder manager, and Tab+Enter behind
 * the lock screen opened New Chat invisibly. */
export function shouldShowFabs(s: {
  sheetOpen: boolean
  scrollHidden: boolean
  locked: boolean
  searchMode: boolean
  folderManagerOpen: boolean
  senderProfileOpen: boolean
}): boolean {
  return !s.sheetOpen && !s.scrollHidden && !s.locked && !s.searchMode
    && !s.folderManagerOpen && !s.senderProfileOpen
}

/* Badge counts come from sums and a server field: a fractional or
 * non-finite value rendered literally ("2.5", or NaN aria text).
 * Floor to a non-negative integer; junk counts as none. */
export function badgeCount(n: number | undefined): number {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return 0
  return Math.floor(n)
}

export interface FabScrollState {
  last: number
  /** Signed same-direction distance accumulated since the last flip. */
  acc: number
}

export const FAB_HIDE_AFTER = 48
export const FAB_TOP_ZONE = 60
export const FAB_HIDE_MIN_TOP = 140

export function fabScrollStep(
  state: FabScrollState,
  top: number,
): { state: FabScrollState; hidden: boolean | null } {
  if (top < FAB_TOP_ZONE) {
    return { state: { last: top, acc: 0 }, hidden: false }
  }
  const delta = top - state.last
  if (delta === 0) return { state, hidden: null }
  const acc = Math.sign(delta) === Math.sign(state.acc) ? state.acc + delta : delta
  const next = { last: top, acc }
  if (acc > FAB_HIDE_AFTER && top > FAB_HIDE_MIN_TOP) return { state: next, hidden: true }
  if (acc < -FAB_HIDE_AFTER) return { state: next, hidden: false }
  return { state: next, hidden: null }
}
