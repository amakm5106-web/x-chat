import { test } from 'node:test'
import assert from 'node:assert/strict'
import { privacyBaseVisibility, orderPrivacyRules } from '../src/settingscore.ts'

test('privacy base visibility', () => {
  assert.equal(privacyBaseVisibility(['privacyValueAllowAll']), 'everyone')
  assert.equal(privacyBaseVisibility(['privacyValueAllowContacts']), 'contacts')
  assert.equal(privacyBaseVisibility(['privacyValueDisallowAll']), 'nobody')
  // everyone except contacts — not 'contacts'
  assert.equal(privacyBaseVisibility(['privacyValueDisallowContacts']), 'everyone')
  assert.equal(privacyBaseVisibility(['privacyValueAllowUsers', 'privacyValueDisallowAll']), 'nobody')
  assert.equal(privacyBaseVisibility(['privacyValueAllowCloseFriends']), 'nobody')
  assert.equal(privacyBaseVisibility([]), 'contacts')
})

test('exceptions precede base rule', () => {
  assert.deepEqual(orderPrivacyRules(['ex1', 'ex2'], 'base'), ['ex1', 'ex2', 'base'])
  assert.deepEqual(orderPrivacyRules([], 'base'), ['base'])
})

import { unpreservedPrivacyExceptionUsers, adjustBlockedOffset } from '../src/settingscore.ts'

test('unpreserved privacy exception users are counted once', () => {
  assert.equal(unpreservedPrivacyExceptionUsers([[1, 2], [3]], new Set([1, 2, 3])), 0)
  assert.equal(unpreservedPrivacyExceptionUsers([[1, 2], [2, 4]], new Set([1])), 2)
  assert.equal(unpreservedPrivacyExceptionUsers([], new Set()), 0)
})

test('blocked offset is server rows, clamped at zero', () => {
  assert.equal(adjustBlockedOffset(100, -1), 99)
  assert.equal(adjustBlockedOffset(0, -1), 0)
  assert.equal(adjustBlockedOffset(100, 100), 200)
})
