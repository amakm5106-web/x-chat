import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deletedFlagKey, shouldAutoAuth } from '../src/phoosarcore.ts'

test('deleted flag key is per-account', () => {
  assert.equal(deletedFlagKey(123), 'xchat-phoosar-deleted-123')
  assert.notEqual(deletedFlagKey(123), deletedFlagKey(456))
})

test('auto-auth never runs while deleted flag set', () => {
  assert.equal(shouldAutoAuth(null, true), false) // deleted: stay deleted
  assert.equal(shouldAutoAuth('tok', true), false)
  assert.equal(shouldAutoAuth(null, false), true) // first open / rejoin tap
  assert.equal(shouldAutoAuth('tok', false), false) // token: bootstrap instead
})

import { isPhotoUrlExpired, preloadWindow, nextShowableIndex, type PhotoState } from '../src/phoosarcore.ts'

test('signed photo url expiry (60s safety margin)', () => {
  assert.equal(isPhotoUrlExpired(null, 1000), true)
  assert.equal(isPhotoUrlExpired('https://x/photo/1?exp=2000&sig=a', 1000), false)
  assert.equal(isPhotoUrlExpired('https://x/photo/1?exp=1050&sig=a', 1000), true)
  assert.equal(isPhotoUrlExpired('https://x/photo/1', 1000), false)
})

test('preload window: next 5 unsettled from current', () => {
  const cards = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id }))
  const states = new Map<number, PhotoState>([[2, 'ready'], [3, 'failed']])
  assert.deepEqual(preloadWindow(cards, 0, states).map((c) => c.id), [1, 4, 5, 6, 7])
  assert.deepEqual(preloadWindow(cards, 5, states).map((c) => c.id), [6, 7])
})

test('auto-skip failed photos without showing placeholder', () => {
  const cards = [1, 2, 3, 4].map((id) => ({ id }))
  const states = new Map<number, PhotoState>([[1, 'failed'], [2, 'failed'], [3, 'ready']])
  assert.equal(nextShowableIndex(cards, 0, states), 2)
  assert.equal(nextShowableIndex(cards, 3, states), 3) // loading/unknown: skeleton
  const allFailed = new Map<number, PhotoState>([[1, 'failed'], [2, 'failed'], [3, 'failed'], [4, 'failed']])
  assert.equal(nextShowableIndex(cards, 0, allFailed), 4) // exhausted
})

import { nearestRegion, coarseCoord, distanceLabel } from '../src/phoosarcore.ts'
test('nearest region from coords (offline centres)', () => {
  assert.equal(nearestRegion(16.84, 96.17), 'ရန်ကုန်')
  assert.equal(nearestRegion(21.98, 96.08), 'မန္တလေး')
  assert.equal(nearestRegion(19.76, 96.07), 'နေပြည်တော်')
  assert.equal(coarseCoord(16.840939), 16.84)
  assert.equal(distanceLabel(25), '~25 km ခန့်')
  assert.equal(distanceLabel(null), '')
})

import { coarseCoords, nearestRegionDistanceKm, validatePhotoFile, photoRetryUrl, PHOTO_FILE_MAX_BYTES } from '../src/phoosarcore.ts'
test('coarse coords reject NaN/out-of-range (never null-clear via JSON)', () => {
  assert.deepEqual(coarseCoords(16.840939, 96.173526), { lat: 16.84, lon: 96.17 })
  assert.equal(coarseCoords(NaN, 96.17), null)
  assert.equal(coarseCoords(16.84, Infinity), null)
  assert.equal(coarseCoords(91, 96.17), null)
  assert.equal(coarseCoords(16.84, 181), null)
})
test('nearest region distance: Myanmar near, abroad far', () => {
  assert.ok(nearestRegionDistanceKm(16.84, 96.17) < 1)
  assert.ok(nearestRegionDistanceKm(9.98, 98.55) < 500) // Kawthaung
  assert.ok(nearestRegionDistanceKm(1.35, 103.82) > 500) // Singapore
})
test('photo file gate: type/size/empty, picker quirks', () => {
  assert.equal(validatePhotoFile({ type: 'image/jpeg', size: 1000, name: 'a.jpg' }), null)
  assert.equal(validatePhotoFile({ type: '', size: 1000, name: 'a.JPG' }), null)
  assert.equal(validatePhotoFile({ type: 'application/octet-stream', size: 1000, name: 'a.heic' }), null)
  assert.equal(validatePhotoFile({ type: 'image/svg+xml', size: 1000, name: 'a.svg' }), 'type')
  assert.equal(validatePhotoFile({ type: 'video/mp4', size: 1000, name: 'a.mp4' }), 'type')
  assert.equal(validatePhotoFile({ type: '', size: 1000, name: 'a.pdf' }), 'type')
  assert.equal(validatePhotoFile({ type: 'image/png', size: 0, name: 'a.png' }), 'empty')
  assert.equal(validatePhotoFile({ type: 'image/png', size: PHOTO_FILE_MAX_BYTES + 1, name: 'a.png' }), 'too_large')
})
test('photo retry url separator', () => {
  assert.equal(photoRetryUrl('https://x/photo/1?exp=2', 1), 'https://x/photo/1?exp=2&r=1')
  assert.equal(photoRetryUrl('https://x/photo/1', 1), 'https://x/photo/1?r=1')
  assert.equal(photoRetryUrl('https://x/photo/1', 0), 'https://x/photo/1')
})
