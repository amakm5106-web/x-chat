import { test } from 'node:test'
import assert from 'node:assert/strict'
import { avatarCacheKey, avatarRetryDue, AVATAR_RETRY_MS, initials } from '../src/avatarcore.ts'

test('avatar key separates changed/personal photos of the same peer', () => {
  assert.notEqual(avatarCacheKey(42, 'photo-a'), avatarCacheKey(42, 'photo-b'))
  assert.notEqual(avatarCacheKey(42, 'photo-a'), avatarCacheKey(43, 'photo-a'))
  assert.equal(avatarCacheKey(42, 'photo-a'), avatarCacheKey(42, 'photo-a'))
  assert.notEqual(avatarCacheKey(42, ''), avatarCacheKey(42, 'photo-a'))
})

test('failed avatar download retries after a minute, not forever/loop', () => {
  const t = 1_000_000
  assert.equal(avatarRetryDue(null, t), true)
  assert.equal(avatarRetryDue(undefined, t), true)
  assert.equal(avatarRetryDue(t, t + 1_000), false)
  assert.equal(avatarRetryDue(t, t + AVATAR_RETRY_MS), true)
  assert.equal(avatarRetryDue(Number.NaN, t), true)
})

test('initials keep Burmese clusters whole', () => {
  assert.equal(initials(''), '?')
  assert.equal(initials('Aung Khant'), 'AK')
})
