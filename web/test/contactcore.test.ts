import assert from 'node:assert/strict'
import {
  contactInitial, contactMatchesQuery, contactSections, usernameCheckFromError, windowForSection,
} from '../src/contactcore.ts'

// Only USERNAME_NOT_OCCUPIED proves a probed username is free; a
// network/flood failure must not paint 'free'.
assert.equal(usernameCheckFromError('USERNAME_NOT_OCCUPIED'), 'free')
assert.equal(usernameCheckFromError('USERNAME_OCCUPIED'), 'taken')
assert.equal(usernameCheckFromError('USERNAME_PURCHASE_AVAILABLE'), 'taken')
assert.equal(usernameCheckFromError('USERNAME_INVALID'), 'invalid')
assert.equal(usernameCheckFromError('FLOOD_WAIT_30'), 'unknown')
assert.equal(usernameCheckFromError(''), 'unknown')
assert.equal(usernameCheckFromError('TypeError: Failed to fetch'), 'unknown')

// Section letters: Latin folds up, Burmese sections under its first
// consonant (combining marks stripped), digits/emoji/empty go to '#'.
assert.equal(contactInitial('aung'), 'A')
assert.equal(contactInitial('ကျော်ကျော်'), 'က')
assert.equal(contactInitial('  မောင်မောင်'), 'မ')
assert.equal(contactInitial('123'), '#')
assert.equal(contactInitial(''), '#')

// Non-consecutive repeats merge into the first section.
const sections = contactSections([
  { displayName: 'Aung' }, { displayName: 'Bo' }, { displayName: 'aye' },
])
assert.deepEqual(sections, [
  { letter: 'A', start: 0, count: 2 },
  { letter: 'B', start: 1, count: 1 },
])

// Rail jump grows the window to the section, never shrinks it.
assert.equal(windowForSection({ letter: 'M', start: 300, count: 5 }, 60, 60, 900), 360)
assert.equal(windowForSection({ letter: 'A', start: 0, count: 5 }, 600, 60, 900), 600)
assert.equal(windowForSection({ letter: 'Z', start: 895, count: 5 }, 60, 60, 900), 900)

// Search: phone digits only for phone-shaped queries with 3+ digits.
// A digit inside a name/username query must not match phone numbers,
// and "09" must not match every Myanmar number via the 959 rewrite.
const aung = { displayName: 'Aung Aung', username: 'aungx', phoneNumber: '95912345678' }
assert.equal(contactMatchesQuery(aung, 'aung'), true)
assert.equal(contactMatchesQuery(aung, '@aungx'), true)
assert.equal(contactMatchesQuery(aung, '2'), false)
assert.equal(contactMatchesQuery(aung, '09'), false)
assert.equal(contactMatchesQuery(aung, '0912'), true)
assert.equal(contactMatchesQuery(aung, '၀၉၁၂'), true)
assert.equal(contactMatchesQuery(aung, '+95 912'), true)
assert.equal(contactMatchesQuery(aung, '9123'), true)
assert.equal(contactMatchesQuery(aung, 'bo'), false)
assert.equal(contactMatchesQuery({ displayName: 'Bo' }, '0912'), false)
assert.equal(contactMatchesQuery(aung, '  '), true)

console.log('contactcore ok')
