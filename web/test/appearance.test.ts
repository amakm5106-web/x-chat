import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_APPEARANCE, migrateAppearance, sanitizeThemePref } from '../src/appcore.ts'

test('valid stored appearance passes through', () => {
  assert.deepEqual(migrateAppearance({
    accent: 'teal', wallpaper: 'dots', fontSize: 'large', bubble: 'round',
    nightStart: '21:30', nightEnd: '06:15', accentChosen: true,
  }), {
    accent: 'teal', wallpaper: 'dots', fontSize: 'large', bubble: 'round',
    nightStart: '21:30', nightEnd: '06:15', accentChosen: true,
  })
})

test('junk enum values fall back to defaults, valid fields kept', () => {
  const a = migrateAppearance({
    accent: 'neon', wallpaper: 42, fontSize: 'huge', bubble: null,
    nightStart: '25:99', nightEnd: '7pm', accentChosen: 'yes',
  })
  assert.deepEqual(a, DEFAULT_APPEARANCE)
  assert.equal(migrateAppearance({ accent: 'sage', wallpaper: 'junk' }).accent, 'sage')
})

test('non-objects and unknown keys fall back to defaults', () => {
  for (const raw of [null, undefined, 'x', 42, [true], true]) {
    assert.deepEqual(migrateAppearance(raw), DEFAULT_APPEARANCE)
  }
  assert.deepEqual(migrateAppearance({ nope: true }), DEFAULT_APPEARANCE)
})

test('old default slate migrates, explicit slate stays', () => {
  assert.equal(migrateAppearance({ accent: 'slate' }).accent, 'graphite')
  assert.equal(migrateAppearance({ accent: 'slate', accentChosen: true }).accent, 'slate')
  // A truthy non-boolean accentChosen is not an explicit pick.
  assert.equal(migrateAppearance({ accent: 'slate', accentChosen: 'yes' }).accent, 'graphite')
})

test('theme pref only accepts real values', () => {
  for (const v of ['auto', 'light', 'dark', 'schedule']) {
    assert.equal(sanitizeThemePref(v), v)
  }
  for (const v of [null, undefined, '', 'DARK', 'junk', 42, {}]) {
    assert.equal(sanitizeThemePref(v), 'auto')
  }
})
