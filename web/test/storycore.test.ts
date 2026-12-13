import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendUniqueById, clampProgress, lruGet, lruSet, nextStoryRef, pickThumbIndex,
} from '../src/storycore.ts'

const thumb = (width: number, type = 'm', isVideo = false) =>
  ({ width, height: width, type, isVideo })

test('pickThumbIndex takes the smallest still at or above target', () => {
  const c = [thumb(100, 's'), thumb(320, 'm'), thumb(800, 'x'), thumb(1280, 'y')]
  assert.equal(pickThumbIndex(c, 360), 2)
  assert.equal(pickThumbIndex(c, 720), 2)
  assert.equal(pickThumbIndex(c, 100), 0)
})

test('pickThumbIndex falls back to the largest still, -1 when none', () => {
  assert.equal(pickThumbIndex([thumb(100, 's'), thumb(320, 'm')], 720), 1)
  assert.equal(pickThumbIndex([], 360), -1)
  assert.equal(pickThumbIndex([thumb(0), thumb(Number.NaN)], 360), -1)
})

test('pickThumbIndex skips strip/outline/video/markup thumbnails', () => {
  const c = [thumb(800, 'i'), thumb(800, 'j'), thumb(800, 'v'), thumb(800, 'x_em'), thumb(800, 'm', true), thumb(320, 'm')]
  assert.equal(pickThumbIndex(c, 360), 5)
})

test('nextStoryRef advances within peer, then across peers, then null', () => {
  assert.deepEqual(nextStoryRef([2, 3], 0, 0), { peerIndex: 0, storyIndex: 1 })
  assert.deepEqual(nextStoryRef([2, 3], 0, 1), { peerIndex: 1, storyIndex: 0 })
  assert.deepEqual(nextStoryRef([2, 0, 1], 0, 1), { peerIndex: 2, storyIndex: 0 })
  assert.equal(nextStoryRef([2, 3], 1, 2), null)
  assert.equal(nextStoryRef([], 0, 0), null)
})

test('clampProgress bounds and sanitizes', () => {
  assert.equal(clampProgress(0.5), 0.5)
  assert.equal(clampProgress(-1), 0)
  assert.equal(clampProgress(2), 1)
  assert.equal(clampProgress(Number.NaN), 0)
  assert.equal(clampProgress(Number.POSITIVE_INFINITY), 0)
})

test('lruGet marks most-recently-used so lruSet evicts the other entry', () => {
  const map = new Map<string, string>()
  lruSet(map, 'a', 'A', 2)
  lruSet(map, 'b', 'B', 2)
  assert.equal(lruGet(map, 'a'), 'A')
  assert.deepEqual(lruSet(map, 'c', 'C', 2), ['B'])
  assert.equal(lruGet(map, 'missing'), undefined)
})

test('appendUniqueById drops load-more overlap, keeps order', () => {
  const prev = [{ id: 3 }, { id: 2 }]
  assert.deepEqual(appendUniqueById(prev, [{ id: 2 }, { id: 1 }]), [{ id: 3 }, { id: 2 }, { id: 1 }])
  assert.deepEqual(appendUniqueById([], [{ id: 1 }]), [{ id: 1 }])
})

import { activeStoriesOnly, filterArchiveAfterViewer, resolveSentReaction, sanitizeVideoDims } from '../src/storycore.ts'

test('activeStoriesOnly drops expired stories and peers left empty', () => {
  const peers = [
    { peer: 'a', maxReadId: 5, stories: [{ id: 4, isActive: false }, { id: 6, isActive: true }] },
    { peer: 'b', maxReadId: 0, stories: [{ id: 1, isActive: false }] },
    { peer: 'c', maxReadId: 2, stories: [{ id: 3, isActive: true }] },
  ]
  assert.deepEqual(activeStoriesOnly(peers), [
    { peer: 'a', maxReadId: 5, stories: [{ id: 6, isActive: true }] },
    { peer: 'c', maxReadId: 2, stories: [{ id: 3, isActive: true }] },
  ])
  assert.deepEqual(activeStoriesOnly([]), [])
})

test('resolveSentReaction prefers session-sent, then plain server emoji', () => {
  assert.equal(resolveSentReaction('🔥', '❤️'), '🔥')
  assert.equal(resolveSentReaction(undefined, '❤️'), '❤️')
  assert.equal(resolveSentReaction(undefined, null), null)
  assert.equal(resolveSentReaction(undefined, ''), null)
  /* Custom-emoji Long (object) cannot match a reaction button. */
  assert.equal(resolveSentReaction(undefined, { toString: () => '123' }), null)
})

test('sanitizeVideoDims drops Infinity/NaN/zero metadata', () => {
  assert.deepEqual(sanitizeVideoDims(720, 1280, 12.6), { width: 720, height: 1280, duration: 13 })
  assert.deepEqual(sanitizeVideoDims(0, Number.NaN, Number.POSITIVE_INFINITY),
    { width: undefined, height: undefined, duration: undefined })
})

test('filterArchiveAfterViewer applies viewer pin toggles per tab', () => {
  const list = [{ id: 1 }, { id: 2 }, { id: 3 }]
  assert.deepEqual(filterArchiveAfterViewer(list, 'archived', new Map([[2, true]])).map((s) => s.id), [1, 3])
  assert.deepEqual(filterArchiveAfterViewer(list, 'pinned', new Map([[2, false]])).map((s) => s.id), [1, 3])
  /* Toggled back to the tab's own state: row stays. */
  assert.deepEqual(filterArchiveAfterViewer(list, 'archived', new Map([[2, false]])).map((s) => s.id), [1, 2, 3])
  assert.equal(filterArchiveAfterViewer(list, 'pinned', new Map()), list)
})
