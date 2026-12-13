import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usernameError } from '../src/settingscore.ts'

test('username validation', () => {
  assert.equal(usernameError(''), null) // clear = private, allowed
  assert.equal(usernameError('valid_name1'), null)
  assert.equal(usernameError('@validname'), null)
  assert.ok(usernameError('abcd')) // too short
  assert.ok(usernameError('1abcde')) // starts with digit
  assert.ok(usernameError('_abcde')) // starts with underscore
  assert.ok(usernameError('abcde_')) // trailing underscore
  assert.ok(usernameError('a'.repeat(33))) // too long
})
