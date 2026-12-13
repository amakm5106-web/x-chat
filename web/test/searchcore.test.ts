import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeSearchPage } from '../src/searchcore.ts'

const m = (chatId: number, id: number) => ({ chat: { id: chatId }, id })

test('load-more keeps earlier pages, newest page appended in order', () => {
  const page1 = [m(1, 30), m(2, 29)]
  const page2 = [m(1, 28), m(3, 27)]
  assert.deepEqual(mergeSearchPage(page1, page2), [...page1, ...page2])
  // second load-more on top of the merged list keeps all three pages
  const page3 = [m(2, 26)]
  assert.deepEqual(mergeSearchPage(mergeSearchPage(page1, page2), page3),
    [...page1, ...page2, ...page3])
})

test('overlapping page entries are deduped by chat+message', () => {
  assert.deepEqual(mergeSearchPage([m(1, 5), m(2, 5)], [m(1, 5), m(1, 4)]),
    [m(1, 5), m(2, 5), m(1, 4)])
})

test('empty base or empty page is a no-op copy', () => {
  assert.deepEqual(mergeSearchPage([], [m(1, 1)]), [m(1, 1)])
  assert.deepEqual(mergeSearchPage([m(1, 1)], []), [m(1, 1)])
})

import { filterToDialogs, searchScopeSections } from '../src/searchcore.ts'

test('scope sections: public hides own chats, mine hides public, phone only in all', () => {
  assert.deepEqual(searchScopeSections('all'), { local: true, publicPeers: true, phone: true })
  assert.deepEqual(searchScopeSections('mine'), { local: true, publicPeers: false, phone: false })
  assert.deepEqual(searchScopeSections('public'), { local: false, publicPeers: true, phone: false })
})

test('mine filter keeps only messages from own dialogs', () => {
  const msgs = [m(1, 1), m(-100123, 2), m(2, 3)]
  assert.deepEqual(filterToDialogs(msgs, new Set([1, 2])), [msgs[0], msgs[2]])
  assert.deepEqual(filterToDialogs(msgs, new Set()), [])
})

import { formatPickedDate, isValidIsoDate } from '../src/searchcore.ts'

test('picked date must be a real calendar date (no Feb 31 rollover)', () => {
  assert.equal(isValidIsoDate('2026-12-12'), true)
  assert.equal(isValidIsoDate('2026-02-31'), false)
  assert.equal(isValidIsoDate('2026-02-29'), false)
  assert.equal(isValidIsoDate('2024-02-29'), true)
  assert.equal(isValidIsoDate('1900-02-29'), false)
  assert.equal(isValidIsoDate('2000-02-29'), true)
  assert.equal(isValidIsoDate('2026-13-01'), false)
  assert.equal(isValidIsoDate('2026-00-10'), false)
  assert.equal(isValidIsoDate(''), false)
  assert.equal(formatPickedDate('2026-02-31'), '')
  assert.equal(formatPickedDate('2026-12-12'), '12 ဒီဇင်ဘာ 2026')
})

import { dateChipIsActive, isSearchPending } from '../src/searchcore.ts'

test('pending until the loaded key matches the current search', () => {
  assert.equal(isSearchPending(null, 'a|q|all'), true)
  assert.equal(isSearchPending('a|old|all', 'a|new|all'), true)
  assert.equal(isSearchPending('a|q|media', 'a|q|all'), true)
  assert.equal(isSearchPending('a|q|all', 'a|q|all'), false)
})

test('date chip: explicit inactive wins over a picked date', () => {
  // switched back to "any time" with a date still picked: not active
  assert.equal(dateChipIsActive(false, '12 ဒီဇင်ဘာ 2026'), false)
  assert.equal(dateChipIsActive(true, '12 ဒီဇင်ဘာ 2026'), true)
  assert.equal(dateChipIsActive(true, ''), true)
  // no explicit flag (jump-to-date): picked date is the active state
  assert.equal(dateChipIsActive(undefined, '12 ဒီဇင်ဘာ 2026'), true)
  assert.equal(dateChipIsActive(undefined, ''), false)
})
