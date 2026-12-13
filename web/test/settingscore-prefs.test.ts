import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boolPrefs } from '../src/settingscore.ts'

const D = { photo: true, video: false, reduce: false }

test('real booleans pass through', () => {
  assert.deepEqual(boolPrefs({ photo: false, video: true }, D),
    { photo: false, video: true, reduce: false })
})

test('string "false"/junk never turns a toggle on', () => {
  assert.deepEqual(boolPrefs({ photo: 'false', video: 'false', reduce: 1 }, D), D)
  assert.deepEqual(boolPrefs({ video: 'true' }, D), D)
})

test('non-objects and unknown keys fall back to defaults', () => {
  for (const raw of [null, undefined, 'x', 42, [true], true]) {
    assert.deepEqual(boolPrefs(raw, D), D)
  }
  assert.deepEqual(boolPrefs({ nope: true, video: true }, D),
    { photo: true, video: true, reduce: false })
})
