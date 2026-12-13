import assert from 'node:assert/strict'
import {
  ONLINE_SCHEDULE_MS, isOnlineScheduledDate, yangonInputValue,
  parseYangonInput, schedulePresetDate, parseCustomSchedule,
  resolveEditScheduleDate, scheduledEditTextError, pruneScheduledSelection,
} from '../src/schedulecore.ts'

// Yangon wall time round-trips regardless of device timezone:
// 2026-12-13T09:00 Yangon = 02:30 UTC.
{
  const d = parseYangonInput('2026-12-13T09:00')
  assert.equal(d?.toISOString(), '2026-12-13T02:30:00.000Z')
  assert.equal(yangonInputValue(d!), '2026-12-13T09:00')
  // Midnight Yangon is the previous UTC day.
  assert.equal(parseYangonInput('2026-12-13T00:15')?.toISOString(), '2026-12-12T17:45:00.000Z')
}

// Impossible / malformed input is rejected, not rolled over.
assert.equal(parseYangonInput('2026-02-30T09:00'), null)
assert.equal(parseYangonInput('2026-13-01T09:00'), null)
assert.equal(parseYangonInput('2026-12-13 09:00'), null)
assert.equal(parseYangonInput(''), null)

// Presets are fresh at tap time: sheet opened at 10:00, tapped 11:30
// still schedules an hour ahead, never into the past.
{
  const tap = new Date('2026-12-13T05:00:00Z') // 11:30 Yangon
  assert.equal(schedulePresetDate('hour', tap).getTime(), tap.getTime() + 3600000)
  // Tomorrow 09:00 Yangon = next day 02:30 UTC.
  assert.equal(schedulePresetDate('tomorrow', tap).toISOString(), '2026-12-14T02:30:00.000Z')
  assert.equal(schedulePresetDate('week', tap).toISOString(), '2026-12-20T02:30:00.000Z')
  // Late-night Yangon (23:45) still means tomorrow morning, not today.
  const late = new Date('2026-12-13T17:15:00Z')
  assert.equal(schedulePresetDate('tomorrow', late).toISOString(), '2026-12-14T02:30:00.000Z')
}

// Custom pick must be future Yangon time.
{
  const now = new Date('2026-12-13T02:30:00Z') // 09:00 Yangon
  assert.equal(parseCustomSchedule('2026-12-13T08:59', now), null)
  assert.equal(parseCustomSchedule('2026-12-13T09:00', now), null)
  assert.equal(parseCustomSchedule('2026-12-13T10:00', now)?.toISOString(), '2026-12-13T03:30:00.000Z')
}

// Online sentinel detection (edit must keep it, not convert to +1h).
assert.equal(isOnlineScheduledDate(new Date(ONLINE_SCHEDULE_MS)), true)
assert.equal(isOnlineScheduledDate(new Date('2027-01-01T00:00:00Z')), false)

// Text-only edit keeps the original time even inside the 30s guard;
// a changed time still has to be future.
{
  const now = new Date('2026-12-13T02:30:00Z') // 09:00 Yangon
  const original = new Date(now.getTime() + 10000) // sends in 10s
  assert.equal(resolveEditScheduleDate(yangonInputValue(original), original, now), original)
  assert.equal(resolveEditScheduleDate('2026-12-13T08:59', original, now), null)
  assert.equal(resolveEditScheduleDate('2026-12-13T10:00', original, now)?.toISOString(),
    '2026-12-13T03:30:00.000Z')
}

console.log('schedulecore tests passed')

// Edit text validation: caption cap, message cap, empty rules.
assert.ok(scheduledEditTextError(false, '   '))
assert.equal(scheduledEditTextError(true, ''), null)
assert.ok(scheduledEditTextError(true, 'x'.repeat(2049)))
assert.equal(scheduledEditTextError(true, 'x'.repeat(2048)), null)
assert.ok(scheduledEditTextError(false, 'x'.repeat(4097)))
assert.equal(scheduledEditTextError(false, '  ' + 'x'.repeat(4096) + '  '), null)

// Stale edit/confirm selection pruned when its row vanished.
assert.equal(pruneScheduledSelection(5, [1, 5, 9]), 5)
assert.equal(pruneScheduledSelection(5, [1, 9]), null)
assert.equal(pruneScheduledSelection(null, [1]), null)
