import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createPinRegistry, createPlaybackArbiter, evictOverflow,
  mediaCacheKey, mediaDownloadVariant, mediaIdentity,
} from '../src/mediacore.ts'

test('same chat+message under two accounts never shares a cache entry', () => {
  assert.notEqual(mediaCacheKey(111, -1005, 42), mediaCacheKey(222, -1005, 42))
})

test('variants are distinct from the full file and each other', () => {
  const full = mediaCacheKey(111, 7, 9, 'photo:a')
  assert.notEqual(full, mediaCacheKey(111, 7, 9, 'photo:a', 'low'))
  assert.notEqual(full, mediaCacheKey(111, 7, 9, 'photo:a', 'thumb'))
  assert.notEqual(
    mediaCacheKey(111, 7, 9, 'photo:a', 'low'),
    mediaCacheKey(111, 7, 9, 'photo:a', 'thumb'),
  )
})

test('replaced media in the same message never shares a cache entry', () => {
  assert.notEqual(
    mediaCacheKey(111, 7, 9, mediaIdentity({ type: 'photo', uniqueFileId: 'old' })),
    mediaCacheKey(111, 7, 9, mediaIdentity({ type: 'photo', uniqueFileId: 'new' })),
  )
})

test('mediaIdentity reads file ids defensively', () => {
  assert.equal(mediaIdentity({ type: 'photo', uniqueFileId: 'u1', fileId: 'f1' }), 'photo:u1')
  assert.equal(mediaIdentity({ type: 'video', fileId: 'f2' }), 'video:f2')
  assert.equal(mediaIdentity({ type: 'document', id: 123n }), 'document:123')
  assert.equal(mediaIdentity({ type: 'location' }), 'location')
  assert.equal(mediaIdentity(null), 'none')
  assert.equal(mediaIdentity(undefined), 'none')
  const throwing = { type: 'photo', get uniqueFileId(): string { throw new Error('x') } }
  assert.equal(mediaIdentity(throwing), 'photo')
  assert.equal(
    mediaIdentity({ type: 'webpage', preview: { photo: { type: 'photo', uniqueFileId: 'p1' } } }),
    'webpage:photo:p1',
  )
  assert.equal(
    mediaIdentity({ type: 'webpage', preview: { url: 'https://example.com/a' } }),
    'webpage:https://example.com/a',
  )
})

test('unknown account still keys deterministically, apart from real ids', () => {
  assert.equal(mediaCacheKey(null, 7, 9), mediaCacheKey(null, 7, 9))
  assert.notEqual(mediaCacheKey(null, 7, 9), mediaCacheKey(7, 7, 9))
})

test('download variant matches the bubble cache lookup variant', () => {
  assert.equal(mediaDownloadVariant('photo', true), 'low')
  assert.equal(mediaDownloadVariant('photo', false), undefined)
  assert.equal(mediaDownloadVariant('video', true), undefined)
  assert.equal(mediaDownloadVariant(undefined, true), undefined)
})

test('starting one playback pauses the previous, release is token-scoped', () => {
  const arb = createPlaybackArbiter()
  const a = {}; const b = {}
  let pausedA = 0; let pausedB = 0
  arb.claim(a, () => { pausedA += 1 })
  arb.claim(a, () => { pausedA += 1 }) // re-claim same token: no self-pause
  assert.equal(pausedA, 0)
  arb.claim(b, () => { pausedB += 1 })
  assert.equal(pausedA, 1)
  arb.release(a) // stale release must not clear b
  arb.claim(a, () => { pausedA += 1 })
  assert.equal(pausedB, 1)
  arb.release(a)
  arb.claim(b, () => { pausedB += 1 }) // nothing current: no pause fired
  assert.equal(pausedA, 1)
})

test('eviction skips pinned (mounted) urls and may stay over cap', () => {
  const pins = createPinRegistry()
  const map = new Map([['a', 'url-a'], ['b', 'url-b'], ['c', 'url-c'], ['d', 'url-d']])
  pins.pin('url-a'); pins.pin('url-b')
  assert.deepEqual(evictOverflow(map, 2, pins.isPinned), ['url-c', 'url-d'])
  assert.deepEqual([...map.keys()], ['a', 'b'])
  const all = new Map([['a', 'url-a'], ['b', 'url-b']])
  assert.deepEqual(evictOverflow(all, 1, pins.isPinned), [])
  assert.equal(all.size, 2)
})

test('retired url revokes only after its last pin is released', () => {
  const pins = createPinRegistry()
  assert.equal(pins.retire('url-x'), true) // unpinned: revoke now
  pins.pin('url-y'); pins.pin('url-y')
  assert.equal(pins.retire('url-y'), false) // still mounted twice
  assert.equal(pins.unpin('url-y'), false)
  assert.equal(pins.unpin('url-y'), true) // last release: revoke
  assert.equal(pins.unpin('url-y'), false) // no double revoke
  pins.pin('url-z')
  assert.equal(pins.unpin('url-z'), false) // not retired: stays cached
})

import {
  isTtlMedia, shouldAutoDownloadMedia, shouldAutoplayAnimation, shouldFetchPoster,
  ttlExpiryMs, VIEW_ONCE_TTL_SECONDS,
} from '../src/mediacore.ts'

const DL = { photo: true, video: true, groupPhoto: false, groupVideo: false }

test('group/channel media does not auto-download by default, private does', () => {
  for (const mediaType of ['photo', 'video', 'sticker']) {
    assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'chat', mediaType, prefs: DL }), false, mediaType)
    assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'user', mediaType, prefs: DL }), true, mediaType)
  }
})

test('group opt-in prefs re-enable group auto-download only', () => {
  const on = { ...DL, groupPhoto: true }
  assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'chat', mediaType: 'photo', prefs: on }), true)
  assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'chat', mediaType: 'video', prefs: on }), false)
})

test('private prefs off stays off; files/voice/ttl/round never auto', () => {
  const off = { photo: false, video: false, groupPhoto: true, groupVideo: true }
  assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'user', mediaType: 'photo', prefs: off }), false)
  for (const mediaType of ['document', 'voice', 'audio', 'webpage']) {
    assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'chat', mediaType, prefs: off }), false, mediaType)
    assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'user', mediaType, prefs: DL }), false, mediaType)
  }
  assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'user', mediaType: 'photo', ttlSeconds: 10, prefs: DL }), false)
  assert.equal(shouldAutoDownloadMedia({ chatPeerType: 'chat', mediaType: 'video', isRound: true, prefs: off }), false)
})

test('poster fetch follows the same group/channel scope', () => {
  assert.equal(shouldFetchPoster({ chatPeerType: 'chat', mediaType: 'photo', prefs: DL }), false)
  assert.equal(shouldFetchPoster({ chatPeerType: 'chat', mediaType: 'video', prefs: DL }), false)
  assert.equal(shouldFetchPoster({ chatPeerType: 'chat', mediaType: 'webpage', prefs: DL }), false)
  assert.equal(shouldFetchPoster({ chatPeerType: 'user', mediaType: 'photo', prefs: DL }), true)
  assert.equal(shouldFetchPoster({ chatPeerType: 'chat', mediaType: 'photo', prefs: { ...DL, groupPhoto: true } }), true)
})

test('view-once/timed photo+video are ttl media, everything else is not', () => {
  assert.equal(isTtlMedia('photo', VIEW_ONCE_TTL_SECONDS), true)
  assert.equal(isTtlMedia('video', 10), true)
  assert.equal(isTtlMedia('photo', null), false)
  assert.equal(isTtlMedia('photo', 0), false)
  assert.equal(isTtlMedia('photo', undefined), false)
  assert.equal(isTtlMedia('document', 10), false)
  assert.equal(isTtlMedia(undefined, 10), false)
})

test('timed media expires after ttl, view-once has no timer', () => {
  assert.equal(ttlExpiryMs('photo', 10), 10_000)
  assert.equal(ttlExpiryMs('video', 60), 60_000)
  assert.equal(ttlExpiryMs('photo', VIEW_ONCE_TTL_SECONDS), null)
  assert.equal(ttlExpiryMs('photo', null), null)
  assert.equal(ttlExpiryMs('sticker', 10), null)
})

test('animated media autoplay honours both power prefs', () => {
  assert.equal(shouldAutoplayAnimation({ noAutoplay: false, reduceAnimations: false }), true)
  assert.equal(shouldAutoplayAnimation({ noAutoplay: true, reduceAnimations: false }), false)
  assert.equal(shouldAutoplayAnimation({ noAutoplay: false, reduceAnimations: true }), false)
  assert.equal(shouldAutoplayAnimation({ noAutoplay: true, reduceAnimations: true }), false)
})
