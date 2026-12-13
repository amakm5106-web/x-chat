import assert from 'node:assert/strict'
import {
  folderDraftHasInclude, countUnresolved, unloadedPickedIds, pickWindow, PICK_PAGE,
  toggleFolderPick, limitFolderTitle, normalizeFolderTitle, pickMatchesQuery,
  shouldShowFolderEmpty, shouldMergeArchived, FOLDER_TITLE_MAX,
  type FolderFlags,
} from '../src/foldercore.ts'

const flags = (over: Partial<FolderFlags> = {}): FolderFlags => ({
  contacts: false, nonContacts: false, groups: false, broadcasts: false, bots: false,
  excludeMuted: false, excludeRead: false, excludeArchived: false, ...over,
})

// Exclude-only drafts have nothing in the folder: rejected.
assert.equal(folderDraftHasInclude(flags(), []), false)
assert.equal(folderDraftHasInclude(flags({ excludeMuted: true }), []), false)
assert.equal(folderDraftHasInclude(flags({ excludeRead: true, excludeArchived: true }), []), false)
// Any include category, or picked chats alone, is enough.
assert.equal(folderDraftHasInclude(flags({ groups: true }), []), true)
assert.equal(folderDraftHasInclude(flags({ bots: true, excludeMuted: true }), []), true)
assert.equal(folderDraftHasInclude(flags(), [123]), true)
assert.equal(folderDraftHasInclude(flags({ excludeRead: true }), [-100123]), true)

// Unresolvable picked peers are counted, not silently dropped.
assert.equal(countUnresolved([]), 0)
assert.equal(countUnresolved([{ _: 'a' }, { _: 'b' }]), 0)
assert.equal(countUnresolved([{ _: 'a' }, null, null]), 2)
assert.equal(countUnresolved([null]), 1)

// Picked-but-unloaded chats surface for un-picking; loaded ones don't repeat.
assert.deepEqual(unloadedPickedIds([1, 2, 3], [2]), [1, 3])
assert.deepEqual(unloadedPickedIds([1, 2], [1, 2, 3]), [])
assert.deepEqual(unloadedPickedIds([], [1]), [])
assert.deepEqual(unloadedPickedIds([-1005], new Set([7])), [-1005])

// Pick list window grows by pages and stops at the total.
assert.deepEqual(pickWindow(PICK_PAGE, 200), { shown: 60, hasMore: true })
assert.deepEqual(pickWindow(PICK_PAGE * 2, 200), { shown: 120, hasMore: true })
assert.deepEqual(pickWindow(PICK_PAGE * 4, 200), { shown: 200, hasMore: false })
assert.deepEqual(pickWindow(PICK_PAGE, 0), { shown: 0, hasMore: false })
assert.deepEqual(pickWindow(PICK_PAGE, 60), { shown: 60, hasMore: false })

// Pick toggling: flip own side, clear the other; same-tick double
// toggle (multi-touch) keeps both picks when applied sequentially.
assert.deepEqual(toggleFolderPick([], [], 'include', 5), { includeIds: [5], excludeIds: [] })
assert.deepEqual(toggleFolderPick([5], [], 'include', 5), { includeIds: [], excludeIds: [] })
assert.deepEqual(toggleFolderPick([5], [6], 'exclude', 5), { includeIds: [], excludeIds: [6, 5] })
assert.deepEqual(toggleFolderPick([5], [6], 'include', 6), { includeIds: [5, 6], excludeIds: [] })
{
  let d = toggleFolderPick([], [], 'include', 1)
  d = toggleFolderPick(d.includeIds, d.excludeIds, 'include', 2)
  assert.deepEqual(d.includeIds, [1, 2])
}

// Title cap counts code points: 12 emoji fit, no surrogate is split.
assert.equal(limitFolderTitle('😀'.repeat(12), ''), '😀'.repeat(12))
assert.equal(limitFolderTitle('😀'.repeat(13), ''), '😀'.repeat(12))
assert.equal(Array.from(limitFolderTitle('a'.repeat(11) + '😀😀', '')).length, FOLDER_TITLE_MAX)
assert.equal(limitFolderTitle('အလုပ်', ''), 'အလုပ်')
// Over-long existing title: editable down, never silently chopped/grown.
assert.equal(limitFolderTitle('x'.repeat(14), 'x'.repeat(15)), 'x'.repeat(14))
assert.equal(limitFolderTitle('x'.repeat(16), 'x'.repeat(15)), 'x'.repeat(15))
assert.equal(normalizeFolderTitle('  အလုပ်  '), 'အလုပ်')
assert.equal(normalizeFolderTitle('😀'.repeat(13)), '😀'.repeat(12))
assert.equal(normalizeFolderTitle('   '), '')

// Pick search matches @username with/without @, and names as before.
assert.equal(pickMatchesQuery('Mg Mg', 'mgmg_mm', '@mgmg'), true)
assert.equal(pickMatchesQuery('Mg Mg', 'mgmg_mm', 'MG_M'), true)
assert.equal(pickMatchesQuery('Mg Mg', null, 'mg mg'), true)
assert.equal(pickMatchesQuery('Mg Mg', null, '@zzz'), false)
assert.equal(pickMatchesQuery('Mg Mg', undefined, '  '), true)
assert.equal(pickMatchesQuery('မောင်မောင်', 'mgmg', 'မောင်'), true)

// Empty state waits for the archived load on archived-reading tabs.
const empty = { hasMe: true, dialogsLoading: false, archivedLoading: true, filteredCount: 0 }
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'custom:2' }), false)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'unread' }), false)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'archived' }), false)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'all' }), true)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'custom:2', archivedLoading: false }), true)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'custom:2', archivedLoading: false, filteredCount: 3 }), false)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'all', hasMe: false }), false)
assert.equal(shouldShowFolderEmpty({ ...empty, folder: 'all', dialogsLoading: true }), false)

// Archived rows merge into unread + every custom folder (explicitly
// included/pinned archived chats must not vanish under excludeArchived);
// plain category tabs read the main list only.
assert.equal(shouldMergeArchived('unread', false), true)
assert.equal(shouldMergeArchived('custom:2', true), true)
assert.equal(shouldMergeArchived('custom:2', false), false)
assert.equal(shouldMergeArchived('all', false), false)
assert.equal(shouldMergeArchived('personal', false), false)
assert.equal(shouldMergeArchived('archived', false), false)

console.log('foldercore tests passed')
