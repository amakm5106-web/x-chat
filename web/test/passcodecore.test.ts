import assert from 'node:assert/strict'
import {
  sanitizeAutoLockMin, idleLockMs, normalizePinInput,
  lockoutDelayMs, lockoutRemainingMs, isPasscodeRecordShape,
  playbackCountsAsActivity, passcodeIdentityChanged,
} from '../src/passcodecore.ts'

// Corrupt auto-lock values fall back to 5, never "never lock".
assert.equal(sanitizeAutoLockMin(0), 0)
assert.equal(sanitizeAutoLockMin(1), 1)
assert.equal(sanitizeAutoLockMin(5), 5)
assert.equal(sanitizeAutoLockMin(30), 30)
assert.equal(sanitizeAutoLockMin(Number.NaN), 5)
assert.equal(sanitizeAutoLockMin('30'), 5)
assert.equal(sanitizeAutoLockMin(-1), 5)
assert.equal(sanitizeAutoLockMin(99999), 5)
assert.equal(sanitizeAutoLockMin(undefined), 5)
assert.equal(sanitizeAutoLockMin(null), 5)

// Foreground idle: 0 = hide-only, others lock after that many minutes.
assert.equal(idleLockMs(0), null)
assert.equal(idleLockMs(1), 60_000)
assert.equal(idleLockMs(30), 1_800_000)
assert.equal(idleLockMs(Number.NaN), 300_000)

// Myanmar digits convert, junk strips, cap 8.
assert.equal(normalizePinInput('၁၂၃၄'), '1234')
assert.equal(normalizePinInput('12a3 4'), '1234')
assert.equal(normalizePinInput('၁၂၃၄၅၆၇၈၉'), '12345678')
assert.equal(normalizePinInput(''), '')

// Lockout: 4 free fails, then 30s doubling to a 5-minute cap.
assert.equal(lockoutDelayMs(0), 0)
assert.equal(lockoutDelayMs(4), 0)
assert.equal(lockoutDelayMs(5), 30_000)
assert.equal(lockoutDelayMs(6), 60_000)
assert.equal(lockoutDelayMs(8), 240_000)
assert.equal(lockoutDelayMs(9), 300_000)
assert.equal(lockoutDelayMs(50), 300_000)
assert.equal(lockoutDelayMs(Number.NaN), 0)

assert.equal(lockoutRemainingMs(10_000, 4_000), 6_000)
assert.equal(lockoutRemainingMs(10_000, 12_000), 0)
assert.equal(lockoutRemainingMs(Number.NaN, 0), 0)

// Only the shape savePasscode writes counts as a passcode; corrupt
// records must not lock the user out forever.
assert.equal(isPasscodeRecordShape('a'.repeat(32), 'b'.repeat(64)), true)
assert.equal(isPasscodeRecordShape('A1'.repeat(16), 'F'.repeat(64)), true)
assert.equal(isPasscodeRecordShape(12345, 'b'.repeat(64)), false)
assert.equal(isPasscodeRecordShape('a'.repeat(32), { hash: 'x' }), false)
assert.equal(isPasscodeRecordShape('short', 'b'.repeat(64)), false)
assert.equal(isPasscodeRecordShape('a'.repeat(32), 'b'.repeat(63)), false)
assert.equal(isPasscodeRecordShape('z'.repeat(32), 'b'.repeat(64)), false)
assert.equal(isPasscodeRecordShape(null, undefined), false)

// Playback activity: real watching/listening counts, looping
// stickers/GIFs and paused/ended media do not.
assert.equal(playbackCountsAsActivity({ paused: false, ended: false, loop: false }), true)
assert.equal(playbackCountsAsActivity({ paused: false, ended: false, loop: true }), false)
assert.equal(playbackCountsAsActivity({ paused: true, ended: false, loop: false }), false)
assert.equal(playbackCountsAsActivity({ paused: false, ended: true, loop: false }), false)

// Cross-tab identity: added/removed/changed PIN locks other tabs;
// auto-lock-only change (same salt/hash) does not.
const rec = (salt: string, hash: string, autoLockMin: number) =>
  JSON.stringify({ salt, hash, autoLockMin })
const saltA = 'a'.repeat(32); const hashA = 'b'.repeat(64)
const saltB = 'c'.repeat(32); const hashB = 'd'.repeat(64)
assert.equal(passcodeIdentityChanged(null, rec(saltA, hashA, 5)), true)
assert.equal(passcodeIdentityChanged(rec(saltA, hashA, 5), null), true)
assert.equal(passcodeIdentityChanged(rec(saltA, hashA, 5), rec(saltB, hashB, 5)), true)
assert.equal(passcodeIdentityChanged(rec(saltA, hashA, 5), rec(saltA, hashA, 30)), false)
assert.equal(passcodeIdentityChanged(rec(saltA, hashA, 5), rec(saltA, hashA, 5)), false)
assert.equal(passcodeIdentityChanged(null, null), false)
assert.equal(passcodeIdentityChanged('junk', rec(saltA, hashA, 5)), true)
assert.equal(passcodeIdentityChanged(rec(saltA, hashA, 5), '{"salt":1}'), true)
assert.equal(passcodeIdentityChanged('junk', 'also junk'), false)

console.log('passcodecore tests passed')
