import assert from 'node:assert/strict'
import {
  badgeCount, canOpenNavTab, fabScrollStep, isMobileNavWidth, shouldShowFabs,
  type FabScrollState,
} from '../src/navcore.ts'

function run(tops: number[], start: FabScrollState = { last: tops[0] ?? 0, acc: 0 }) {
  let state = start
  let hidden: boolean | null = null
  for (const top of tops) {
    const r = fabScrollStep(state, top)
    state = r.state
    if (r.hidden !== null) hidden = r.hidden
  }
  return { state, hidden }
}

// Slow steady scroll down (10px events) hides — the old per-event
// >24px check never fired for this.
{
  const tops = Array.from({ length: 30 }, (_, i) => 200 + i * 10)
  assert.equal(run(tops).hidden, true)
}

// Slow steady scroll back up shows again.
{
  const down = run(Array.from({ length: 30 }, (_, i) => 200 + i * 10))
  const up = run(Array.from({ length: 30 }, (_, i) => 490 - i * 10), down.state)
  assert.equal(up.hidden, false)
}

// Near the top always shows, however fast the scroll.
assert.equal(run([400, 300, 120, 40]).hidden, false)

// Short downward travel past the top zone does not hide yet.
assert.equal(run([200, 215, 230]).hidden, null)

// Jitter around one spot never toggles.
assert.equal(run([300, 312, 300, 312, 300, 312]).hidden, null)

// A direction flip restarts accumulation: 40 down + 40 up + 40 down
// is not 80 down.
assert.equal(run([300, 340, 300, 340]).hidden, null)

// Downward travel that stays above the hide threshold top keeps FABs.
assert.equal(run([70, 90, 110, 130]).hidden, null)

// Breakpoint boundary matches CSS max-width:760px exactly.
assert.equal(isMobileNavWidth(759), true)
assert.equal(isMobileNavWidth(760), true)
assert.equal(isMobileNavWidth(761), false)

// Before sign-in resolves only Chats may open; destinations that need
// a user stay shut instead of arming a sheet that pops open later.
assert.equal(canOpenNavTab('chats', false), true)
for (const t of ['phoosar', 'news', 'settings', 'profile']) {
  assert.equal(canOpenNavTab(t, false), false)
  assert.equal(canOpenNavTab(t, true), true)
}

// FABs float above sheets: any covering state hides them, including
// lock/search/folder-manager/sender-profile which CSS alone missed.
{
  const base = {
    sheetOpen: false, scrollHidden: false, locked: false,
    searchMode: false, folderManagerOpen: false, senderProfileOpen: false,
  }
  assert.equal(shouldShowFabs(base), true)
  for (const k of Object.keys(base) as (keyof typeof base)[]) {
    assert.equal(shouldShowFabs({ ...base, [k]: true }), false, k)
  }
}

// Badge counts floor to a non-negative integer; junk is none.
assert.equal(badgeCount(3), 3)
assert.equal(badgeCount(2.9), 2)
assert.equal(badgeCount(0), 0)
assert.equal(badgeCount(-4), 0)
assert.equal(badgeCount(Number.NaN), 0)
assert.equal(badgeCount(Number.POSITIVE_INFINITY), 0)
assert.equal(badgeCount(undefined), 0)

console.log('navcore tests passed')
