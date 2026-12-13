import assert from 'node:assert/strict'
import { sanitizeAccounts, maskPhone, purgeKeysFor, isEmptySlot, duplicateSlots, canAddToList, uniqueSlotName } from '../src/accountcore.ts'

// Duplicate slots and junk types are dropped/coerced, never crash render.
assert.deepEqual(sanitizeAccounts([
  { slot: 'main', label: 'A', username: 'a', phone: '9591' },
  { slot: 'main', label: 'dupe', username: null, phone: null },
  { slot: 'a1', label: 42, username: 7, phone: {} },
  { label: 'no slot' },
  null,
  'junk',
]), [
  { slot: 'main', label: 'A', username: 'a', phone: '9591' },
  { slot: 'a1', label: 'အကောင့်', username: null, phone: null },
])
assert.deepEqual(sanitizeAccounts('nope'), [])
assert.equal(sanitizeAccounts([1, 2, 3, 4, 5].map((n) => ({ slot: `s${n}`, label: 'x' }))).length, 4)

// Full phone never shown in the account row.
assert.equal(maskPhone('959123456789'), '+••• ••• 789')
assert.equal(maskPhone('12'), '•••')

// Removing a slot purges its markers + per-account caches; legacy key
// only belongs to main; unknown id purges slot keys only.
const main = purgeKeysFor('main', 123)
for (const k of ['xchat-drafts', 'xchat-known-session:main', 'xchat-last-account:main',
  'xchat-last-account', 'xchat-dialog-cache-v1:123', 'xchat-recent-searches:123',
  'xchat-phoosar-token-123', 'xchat-phoosar-deleted-123']) assert.ok(main.includes(k), k)
const other = purgeKeysFor('a1', 0)
assert.deepEqual(other, ['xchat-drafts-a1', 'xchat-known-session:a1', 'xchat-last-account:a1'])

// Stored id kept only when a positive number.
assert.deepEqual(sanitizeAccounts([{ slot: 'main', label: 'A', id: 55 }, { slot: 'a1', label: 'B', id: 'x' }]),
  [{ slot: 'main', label: 'A', username: null, phone: null, id: 55 }, { slot: 'a1', label: 'B', username: null, phone: null }])

// Abandoned add-account slot is empty; any sign-in trace makes it real.
assert.equal(isEmptySlot({ slot: 'a1', label: 'x', username: null, phone: null }, false), true)
assert.equal(isEmptySlot({ slot: 'a1', label: 'x', username: null, phone: null }, true), false)
assert.equal(isEmptySlot({ slot: 'a1', label: 'x', username: 'u', phone: null }, false), false)

// Same account in another slot is a duplicate; active/unknown never is.
const slots = [
  { slot: 'main', label: 'A', username: null, phone: null, id: 9 },
  { slot: 'a1', label: 'A2', username: null, phone: null, id: 9 },
  { slot: 'a2', label: 'B', username: null, phone: null, id: 10 },
  { slot: 'a3', label: 'C', username: null, phone: null },
]
assert.deepEqual(duplicateSlots(slots, 'a1', 9), ['main'])
assert.deepEqual(duplicateSlots(slots, 'a1', 0), [])
assert.deepEqual(duplicateSlots(slots, 'a2', 10), [])

console.log('accountcore ok')

// At the cap, a reusable abandoned slot still allows add-account; a
// known-session or the active slot does not.
const full = [
  { slot: 'main', label: 'A', username: 'a', phone: null },
  { slot: 'a1', label: 'B', username: 'b', phone: null },
  { slot: 'a2', label: 'C', username: null, phone: null },
  { slot: 'a3', label: 'D', username: 'd', phone: null },
]
assert.equal(canAddToList(full, 'main', new Set(['main', 'a1', 'a3'])), true)
assert.equal(canAddToList(full, 'main', new Set(['main', 'a1', 'a2', 'a3'])), false)
assert.equal(canAddToList(full, 'a2', new Set(['main', 'a1', 'a3'])), false)
assert.equal(canAddToList(full.slice(0, 3), 'main', new Set()), true)

// Slot-name collisions never share a session store.
const now = 1734000000000
const base = uniqueSlotName([], now)
assert.notEqual(uniqueSlotName([{ slot: base, label: 'x', username: null, phone: null }], now), base)
assert.equal(uniqueSlotName(full, now), base)
