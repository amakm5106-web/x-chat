import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reorderAfterPin, swipeSettle, mergeDialogPage, mergeDialogRefresh, insertDialogRow, parseStoredDrafts, serializeDrafts, placeBumpedRow, archiveToggleAction, readToggleAction, sortMergedDialogs } from '../src/appcore.ts'

const row = (peerId: number, pinned: boolean, t: number, id = t) => ({
  peerId, pinned, lastMessage: { id, date: new Date(t) },
})
const ids = (list: { peerId: number }[]) => list.map((d) => d.peerId)

test('pin from deep in list moves to top of pinned section', () => {
  const list = [row(1, true, 900), row(2, false, 800), row(3, false, 700), row(4, false, 100)]
  const next = reorderAfterPin(list, 4, true)
  assert.deepEqual(ids(next), [4, 1, 2, 3])
  assert.equal(next[0].pinned, true)
})

test('unpin drops back by last-message date, below pinned', () => {
  const list = [row(1, true, 900), row(2, true, 100), row(3, false, 800), row(4, false, 50)]
  assert.deepEqual(ids(reorderAfterPin(list, 2, false)), [1, 3, 2, 4])
  assert.deepEqual(ids(reorderAfterPin(list, 1, false)), [2, 1, 3, 4])
})

test('unpin oldest goes last; unknown peer is a no-op', () => {
  const list = [row(1, true, 10), row(2, false, 800)]
  assert.deepEqual(ids(reorderAfterPin(list, 1, false)), [2, 1])
  assert.equal(reorderAfterPin(list, 99, true), list)
})

test('swipe settle thresholds follow row width', () => {
  // 420px row: -180 is not a full swipe (was, with hardcoded 320)
  assert.equal(swipeSettle(-180, 0, 76, 228, 420), 'trailing')
  assert.equal(swipeSettle(-240, 0, 76, 228, 420), 'full-trailing')
  assert.equal(swipeSettle(180, 0, 76, 228, 420), 'leading')
  assert.equal(swipeSettle(240, 0, 76, 228, 420), 'full-leading')
  assert.equal(swipeSettle(0, 0, 76, 228, 0), 'closed')
})

test('flick to close does not open the opposite side', () => {
  // trailing open at -228, flick right: velocity +, dx still negative
  assert.equal(swipeSettle(-100, 0.9, 76, 228, 360), 'closed')
  // leading open at +76, flick left
  assert.equal(swipeSettle(30, -0.9, 76, 228, 360), 'closed')
  // genuine flicks toward a side still open it
  assert.equal(swipeSettle(-30, -0.9, 76, 228, 360), 'trailing')
  assert.equal(swipeSettle(30, 0.9, 76, 228, 360), 'leading')
  // slow small drag closes
  assert.equal(swipeSettle(-30, -0.1, 76, 228, 360), 'closed')
})

test('load-more merge onto latest list keeps realtime changes', () => {
  // Row 2 got a new message (unread 3) and row 3 was archived while
  // the next page was fetching; the page still carries stale copies.
  const latest = [{ peerId: 1, unread: 0 }, { peerId: 2, unread: 3 }]
  const page = [{ peerId: 2, unread: 0 }, { peerId: 4, unread: 1 }]
  const { merged, added } = mergeDialogPage(latest, page)
  assert.deepEqual(merged.map((d) => d.peerId), [1, 2, 4])
  assert.equal(merged[1].unread, 3)
  assert.equal(added, 1)
})

test('refresh keeps realtime bump that landed during the fetch', () => {
  // Row 3 got a message at t=950 while the refresh (started t=900)
  // was in flight; the fetched copy still shows t=700.
  const latest = [row(3, false, 950), row(1, false, 800), row(2, false, 700)]
  const fresh = [row(1, false, 800), row(2, false, 700), row(3, false, 700)]
  const { merged } = mergeDialogRefresh(latest, fresh, 900)
  assert.deepEqual(ids(merged), [3, 1, 2])
  assert.equal(merged[0].lastMessage.date.getTime(), 950)
})

test('refresh keeps paged-in tail, drops rows gone inside the fetched range', () => {
  const fresh = [row(1, false, 800), row(2, false, 700)]
  // pageSize 2 = full page: row 9 (t=100) is tail beyond it, row 8
  // (t=750, inside the range but absent) was archived elsewhere.
  const latest = [row(1, false, 800), row(8, false, 750), row(2, false, 700), row(9, false, 100)]
  const { merged, keptTail } = mergeDialogRefresh(latest, fresh, 900, 2)
  assert.deepEqual(ids(merged), [1, 2, 9])
  assert.equal(keptTail, true)
})

test('refresh with a short page is the whole list; new chat during fetch survives', () => {
  const fresh = [row(1, false, 800)]
  const latest = [row(5, false, 950), row(1, false, 800), row(9, false, 100)]
  const { merged } = mergeDialogRefresh(latest, fresh, 900, 40)
  assert.deepEqual(ids(merged), [5, 1])
})

test('insertDialogRow places by pinned section then date, dedupes peer', () => {
  const list = [row(1, true, 900), row(2, false, 800), row(3, false, 600)]
  assert.deepEqual(ids(insertDialogRow(list, row(4, false, 700))), [1, 2, 4, 3])
  assert.deepEqual(ids(insertDialogRow(list, row(5, true, 100))), [1, 5, 2, 3])
  assert.deepEqual(ids(insertDialogRow(list, row(3, false, 850))), [1, 3, 2])
})

test('stored drafts only come back for their owner account', () => {
  const raw = serializeDrafts({ 42: 'hello', 7: 'draft two' }, 1001)
  assert.deepEqual(parseStoredDrafts(raw, 1001), { 42: 'hello', 7: 'draft two' })
  // A different user signing into the same slot gets nothing.
  assert.deepEqual(parseStoredDrafts(raw, 2002), {})
  assert.deepEqual(parseStoredDrafts(null, 1001), {})
  assert.deepEqual(parseStoredDrafts('not json', 1001), {})
  assert.deepEqual(parseStoredDrafts('{"owner":1001}', 1001), {})
})

test('legacy bare-record drafts are adopted, junk values dropped', () => {
  assert.deepEqual(parseStoredDrafts('{"42":"hi","x":"no","9":5,"3":""}', 2002), { 42: 'hi' })
})

test('bumped pinned row keeps its pinned-section position', () => {
  const list = [row(1, true, 900), row(2, true, 800), row(3, false, 700)]
  const bumped = { ...list[1], lastMessage: { id: 99, date: new Date(1000) } }
  const next = placeBumpedRow(list, bumped, 1)
  assert.deepEqual(ids(next), [1, 2, 3])
  assert.equal(next[1].lastMessage.id, 99)
})

test('bumped unpinned row rises to top of unpinned section only', () => {
  const list = [row(1, true, 900), row(2, false, 800), row(3, false, 700)]
  assert.deepEqual(ids(placeBumpedRow(list, list[2], 2)), [1, 3, 2])
  const allPinned = [row(1, true, 900), row(2, true, 800)]
  assert.deepEqual(ids(placeBumpedRow(allPinned, { peerId: 9, pinned: false, lastMessage: { id: 1, date: new Date(1) } }, 2)), [1, 2, 9])
})

test('archive/read toggles key on row state, not open folder/count', () => {
  assert.equal(archiveToggleAction(true), 'unarchive')
  assert.equal(archiveToggleAction(false), 'archive')
  assert.equal(readToggleAction(0, true), 'read')
  assert.equal(readToggleAction(3, false), 'read')
  assert.equal(readToggleAction(0, false), 'unread')
})

test('merged main+archived sorts by date below main pinned', () => {
  const main = [row(1, true, 900), row(2, false, 800), row(3, false, 500)]
  const archived = [
    { ...row(4, true, 950), archived: true },
    { ...row(5, false, 600), archived: true },
  ]
  // Archived rows interleave by date (not dumped at the bottom);
  // archived-pinned does not jump above main pinned.
  assert.deepEqual(ids(sortMergedDialogs([...main, ...archived])), [1, 4, 2, 5, 3])
  // Main pinned keep user order even when dates differ.
  const pins = [row(1, true, 100), row(2, true, 900), row(3, false, 950)]
  assert.deepEqual(ids(sortMergedDialogs(pins)), [1, 2, 3])
})
