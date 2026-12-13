import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeMemberPage, memberHasMore, MEMBER_PAGE, MEMBER_MAX } from '../src/admincore.ts'

const m = (id: number) => ({ user: { id } })

test('load-more appends in order, earlier page kept', () => {
  const p1 = [m(1), m(2)]
  const p2 = [m(3), m(4)]
  assert.deepEqual(mergeMemberPage(p1, p2), [...p1, ...p2])
})

test('overlapping members deduped by user id', () => {
  assert.deepEqual(mergeMemberPage([m(1), m(2)], [m(2), m(3), m(3)]),
    [m(1), m(2), m(3)])
})

test('hasMore: short page or total reached stops', () => {
  assert.equal(memberHasMore(MEMBER_PAGE, MEMBER_PAGE - 1, 500), false)
  assert.equal(memberHasMore(120, MEMBER_PAGE, 120), false)
  assert.equal(memberHasMore(MEMBER_PAGE, MEMBER_PAGE, 500), true)
  assert.equal(memberHasMore(MEMBER_PAGE, MEMBER_PAGE, null), true)
})

test('hasMore: never past the 200 retrieval cap', () => {
  assert.equal(memberHasMore(MEMBER_MAX, MEMBER_PAGE, 5000), false)
  assert.equal(memberHasMore(MEMBER_MAX - MEMBER_PAGE, MEMBER_PAGE, 5000), true)
})

import { memberListKey, memberAppendAllowed, memberRetryAppend } from '../src/admincore.ts'

test('member list key trims query, separates tab and query', () => {
  assert.equal(memberListKey('all', '  aung '), memberListKey('all', 'aung'))
  assert.notEqual(memberListKey('all', 'aung'), memberListKey('admins', 'aung'))
  assert.notEqual(memberListKey('all', 'aung'), memberListKey('all', 'mg'))
})

test('append only for the search whose rows are shown', () => {
  const k = memberListKey('all', '')
  assert.equal(memberAppendAllowed(k, k), true)
  assert.equal(memberAppendAllowed(k, memberListKey('banned', '')), false)
  assert.equal(memberAppendAllowed(null, k), false)
})

test('failed append retries as append only for same search', () => {
  const k = memberListKey('all', 'aung')
  assert.equal(memberRetryAppend(true, k, k), true)
  assert.equal(memberRetryAppend(true, k, memberListKey('all', 'mg')), false)
  assert.equal(memberRetryAppend(false, k, k), false)
  assert.equal(memberRetryAppend(true, null, k), false)
})
