import assert from 'node:assert/strict'
import {
  FORWARD_PAGE, MAX_SAVED_TAGS, filterForwardTargets, forwardTargets,
  mediaTtlAllowed, peerEditSavePlan, pollCorrectAfterDelete,
  pollHasDuplicateAnswers, sanitizeQuickReplies,
  sharedMediaAllowed, tagAddCheck, windowForwardTargets,
} from '../src/sheetcore.ts'

const main = [
  { peerId: 1, name: 'Aye Aye', username: 'ayeaye' },
  { peerId: 2, name: 'Group', username: null },
]
const archived = [
  { peerId: 2, name: 'Group (archived copy)', username: null },
  { peerId: 3, name: 'Old Chat', username: 'oldchat' },
]

// Archived chats are valid forward targets; duplicates keep the main row.
assert.deepEqual(forwardTargets(main, archived).map((d) => d.peerId), [1, 2, 3])
assert.deepEqual(forwardTargets(main, null).map((d) => d.peerId), [1, 2])
assert.deepEqual(forwardTargets(main, []).map((d) => d.peerId), [1, 2])

// Search by name, by username, and by @username.
const all = forwardTargets(main, archived)
assert.deepEqual(filterForwardTargets(all, 'aye').map((d) => d.peerId), [1])
assert.deepEqual(filterForwardTargets(all, 'oldchat').map((d) => d.peerId), [3])
assert.deepEqual(filterForwardTargets(all, '@OLD').map((d) => d.peerId), [3])
assert.deepEqual(filterForwardTargets(all, '  ').map((d) => d.peerId), [1, 2, 3])
assert.deepEqual(filterForwardTargets(all, 'zzz'), [])

// Windowing caps the rendered rows and reports whether more exist.
const many = Array.from({ length: FORWARD_PAGE + 5 }, (_, i) => ({ peerId: i, name: `c${i}` }))
assert.equal(windowForwardTargets(many, FORWARD_PAGE).shown.length, FORWARD_PAGE)
assert.equal(windowForwardTargets(many, FORWARD_PAGE).hasMore, true)
assert.equal(windowForwardTargets(many, FORWARD_PAGE + 5).hasMore, false)
assert.equal(windowForwardTargets(many, 0).shown.length, 0)

// View-once / self-destruct only in private chats with a human.
assert.equal(mediaTtlAllowed({ type: 'user' }), true)
assert.equal(mediaTtlAllowed({ type: 'user', isBot: true }), false)
assert.equal(mediaTtlAllowed({ type: 'user', isSelf: true }), false)
assert.equal(mediaTtlAllowed({ type: 'chat' }), false)
assert.equal(mediaTtlAllowed(null), false)
assert.equal(mediaTtlAllowed(undefined), false)

// Shared media: users, member chats and public chats only — a private
// non-member chat must not show a false empty history.
assert.equal(sharedMediaAllowed({ type: 'user' }), true)
assert.equal(sharedMediaAllowed({ type: 'chat', isMember: true }), true)
assert.equal(sharedMediaAllowed({ type: 'chat', isMember: false, username: 'news' }), true)
assert.equal(sharedMediaAllowed({ type: 'chat', isMember: false, username: null }), false)
assert.equal(sharedMediaAllowed({ type: 'chat' }), false)
assert.equal(sharedMediaAllowed(null), false)

// Peer-info save plan: description only when the full info loaded, so
// a load error cannot overwrite the unseen real description; the
// other steps stay saveable on error.
const base = {
  title: 'New', description: 'typed', username: 'newname', hasPhoto: true,
  savedTitle: 'Old', savedDescription: '', savedUsername: 'oldname',
}
assert.deepEqual(peerEditSavePlan({ ...base, fullState: 'ready' }),
  { title: true, description: true, username: true, photo: true })
assert.deepEqual(peerEditSavePlan({ ...base, fullState: 'error' }),
  { title: true, description: false, username: true, photo: true })
assert.deepEqual(peerEditSavePlan({ ...base, fullState: 'loading' }),
  { title: true, description: false, username: true, photo: true })
assert.deepEqual(peerEditSavePlan({
  title: 'Old', description: 'same', username: 'oldname', hasPhoto: false,
  savedTitle: 'Old', savedDescription: 'same', savedUsername: 'oldname',
  fullState: 'ready',
}), { title: false, description: false, username: false, photo: false })

// Stored quick replies: junk dropped, duplicate ids keep first,
// non-list means defaults (null), empty list is a real choice.
assert.equal(sanitizeQuickReplies(null), null)
assert.equal(sanitizeQuickReplies('junk'), null)
assert.deepEqual(sanitizeQuickReplies([]), [])
assert.deepEqual(sanitizeQuickReplies([
  { id: 'a', title: 'T', text: 'hello' },
  { id: 'a', title: 'dup', text: 'again' },
  { id: 'b', text: '  ' },
  { text: 'no id' },
  'junk', null,
  { id: 7, title: 9, text: 'seven' },
]), [
  { id: 'a', title: 'T', text: 'hello' },
  { id: 'no id', title: '', text: 'no id' },
  { id: '7', title: '', text: 'seven' },
])

// Tag cap / duplicate are reported, never silently sliced away.
assert.equal(tagAddCheck([], 'work'), 'ok')
assert.equal(tagAddCheck(['work'], 'work'), 'duplicate')
assert.equal(
  tagAddCheck(Array.from({ length: MAX_SAVED_TAGS }, (_, i) => `t${i}`), 'new'),
  'full')
assert.equal(
  tagAddCheck(Array.from({ length: MAX_SAVED_TAGS }, (_, i) => `t${i}`), 't0'),
  'duplicate')


// Poll answer deletion keeps the quiz correct marker on the same
// answer; deleting the correct answer itself un-picks it (-1).
assert.equal(pollCorrectAfterDelete(2, 0, 2), 1)
assert.equal(pollCorrectAfterDelete(2, 2, 2), -1)
assert.equal(pollCorrectAfterDelete(0, 2, 2), 0)
assert.equal(pollCorrectAfterDelete(1, 1, 2), -1)
assert.equal(pollCorrectAfterDelete(-1, 0, 2), -1)
assert.equal(pollCorrectAfterDelete(0, 0, 0), -1)
assert.equal(pollHasDuplicateAnswers(['Yes', ' yes ']), true)
assert.equal(pollHasDuplicateAnswers(['Yes', 'No', '']), false)
assert.equal(pollHasDuplicateAnswers(['', '']), false)
console.log('sheetcore: all pass')
