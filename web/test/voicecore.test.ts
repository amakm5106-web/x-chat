import assert from 'node:assert/strict'
import {
  recordTickDue, recordingTarget, interruptAction, effectiveDuration, RECORD_TICK_MIN_GAP_MS,
  transcriptCacheKey, cachePutBounded, barHeightPx,
} from '../src/voicecore.ts'

// Typing tick: first tick due, then throttled to the minimum gap —
// the 200ms timer must not spam record_voice inside one window.
assert.equal(recordTickDue(0, RECORD_TICK_MIN_GAP_MS), true)
assert.equal(recordTickDue(1000, 1200), false)
assert.equal(recordTickDue(1000, 1000 + RECORD_TICK_MIN_GAP_MS - 1), false)
assert.equal(recordTickDue(1000, 1000 + RECORD_TICK_MIN_GAP_MS), true)

// Finished recording goes to the chat captured at record start.
assert.equal(recordingTarget(42, 42), 'same')
assert.equal(recordingTarget(42, 7), 'other')
assert.equal(recordingTarget(42, null), 'other')
assert.equal(recordingTarget(null, 42), 'none')
assert.equal(recordingTarget(null, null), 'none')

// Mic interruption only cancels when the user hasn't already finished.
assert.equal(interruptAction(null), 'cancel-with-error')
assert.equal(interruptAction('send'), 'ignore')
assert.equal(interruptAction('cancel'), 'ignore')
assert.equal(interruptAction('schedule'), 'ignore')

// Infinity/NaN element duration (Ogg blob) falls back to declared.
assert.equal(effectiveDuration(Infinity, 12), 12)
assert.equal(effectiveDuration(NaN, 12), 12)
assert.equal(effectiveDuration(0, 12), 12)
assert.equal(effectiveDuration(11.5, 12), 11.5)
assert.equal(effectiveDuration(Infinity, 0), 0)

// Transcript cache is account-scoped: same chat/message ids under a
// different account must not hit another account's transcript.
assert.notEqual(transcriptCacheKey(1, 42, 7), transcriptCacheKey(2, 42, 7))
assert.equal(transcriptCacheKey(1, 42, 7), transcriptCacheKey(1, 42, 7))
assert.notEqual(transcriptCacheKey(null, 42, 7), transcriptCacheKey(1, 42, 7))

// Bounded cache evicts oldest, re-put refreshes recency.
const c = new Map<string, number>()
cachePutBounded(c, 'a', 1, 2); cachePutBounded(c, 'b', 2, 2)
cachePutBounded(c, 'a', 3, 2); cachePutBounded(c, 'c', 4, 2)
assert.deepEqual([...c.keys()], ['a', 'c'])
assert.equal(c.get('a'), 3)

// Junk waveform values clamp instead of vanishing/overflowing.
assert.equal(barHeightPx(0), 4)
assert.equal(barHeightPx(31), 26)
assert.equal(barHeightPx(255), 26)
assert.equal(barHeightPx(-5), 4)
assert.ok(barHeightPx(NaN) > 4 && barHeightPx(NaN) < 26)

console.log('voicecore: all tests pass')
