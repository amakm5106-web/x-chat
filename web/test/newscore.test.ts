import assert from 'node:assert/strict'
import {
  collapseNewsAlbums, mergeNewsPosts, newsPullShouldRefresh,
  selectNewsChannels, type NewsPostLike,
} from '../src/newscore.ts'

const post = (
  chatId: number, id: number, sec: number,
  extra: Partial<NewsPostLike> = {},
): NewsPostLike => ({
  id, chat: { id: chatId }, date: new Date(sec * 1000), text: 'x', ...extra,
})

// Chronological merge across channels, duplicates collapse.
{
  const merged = mergeNewsPosts(
    [post(-1001, 5, 500), post(-1002, 9, 900)],
    [post(-1001, 5, 500), post(-1001, 6, 700), post(-1003, 1, 100)],
  )
  assert.deepEqual(merged.map((p) => `${p.chat.id}:${p.id}`),
    ['-1002:9', '-1001:6', '-1001:5', '-1003:1'])
}

// Same-second posts keep a stable order.
{
  const merged = mergeNewsPosts([], [post(-1001, 3, 500), post(-1002, 1, 500)])
  assert.deepEqual(merged.map((p) => p.chat.id), [-1001, -1002])
}

// Albums collapse to one card; the caption carrier represents it and
// the date is the album's newest item.
{
  const items = collapseNewsAlbums([
    post(-1001, 10, 1000, { groupedIdUnique: 'a', text: '' }),
    post(-1001, 11, 1001, { groupedIdUnique: 'a', text: 'caption' }),
    post(-1001, 12, 1002, { groupedIdUnique: 'a', text: '' }),
    post(-1002, 4, 900),
  ])
  assert.equal(items.length, 2)
  assert.equal(items[0].albumCount, 3)
  assert.equal(items[0].msg.id, 11)
  assert.equal(items[0].date.getTime(), 1002000)
  assert.equal(items[1].albumCount, 1)
}

// Channel selection: broadcast only, freshest first, capped, the
// ensured channel survives the cap, duplicates keep the fresh row.
{
  const rows = [
    { peerId: 1, kind: 'personal', username: null, lastTime: 999 },
    { peerId: 2, kind: 'group', username: null, lastTime: 999 },
    { peerId: 3, kind: 'channel', username: 'aaa', lastTime: 300 },
    { peerId: 4, kind: 'channel', username: 'bbb', lastTime: 200 },
    { peerId: 4, kind: 'channel', username: 'bbb', lastTime: 500 },
    { peerId: 5, kind: 'channel', username: 'xsitemm', lastTime: 10 },
  ]
  assert.deepEqual(
    selectNewsChannels(rows, 2, 'xsitemm').map((c) => c.peerId),
    [4, 3, 5],
  )
  assert.deepEqual(
    selectNewsChannels(rows, 2).map((c) => c.peerId),
    [4, 3],
  )
  assert.deepEqual(selectNewsChannels([], 30, 'xsitemm'), [])
}

// Pull-to-refresh needs the top and a deliberate pull.
assert.equal(newsPullShouldRefresh(0, 80), true)
assert.equal(newsPullShouldRefresh(0, 40), false)
assert.equal(newsPullShouldRefresh(120, 200), false)

console.log('newscore tests passed')

// --- For you / Added layout helpers ---
import {
  formatNewsViews, newsChannelColor, newsRelativeTime, newsSearchMatches,
  newsTextNeedsShowMore, parseNewsAdded, pickRecommendedChannels,
  serializeNewsAdded, toggleNewsAdded,
} from '../src/newscore.ts'

assert.equal(newsChannelColor(-100123), newsChannelColor(-100123))
assert.notEqual(newsChannelColor(1), newsChannelColor(2))

assert.equal(formatNewsViews(0), '')
assert.equal(formatNewsViews(999), '999')
assert.equal(formatNewsViews(1200), '1.2K')
assert.equal(formatNewsViews(34000), '34K')
assert.equal(formatNewsViews(1500000), '1.5M')

{
  const now = new Date('2026-12-13T12:00:00')
  const ago = (ms: number) => newsRelativeTime(new Date(now.getTime() - ms), now)
  assert.equal(ago(10_000), 'အခုလေးတင်')
  assert.equal(ago(5 * 60_000), '5 မိနစ်')
  assert.equal(ago(2 * 3600_000), '2 နာရီ')
  assert.equal(ago(26 * 3600_000), 'မနေ့က')
  assert.equal(ago(3 * 86400_000), '3 ရက်')
  assert.equal(ago(14 * 86400_000), '2 ပတ်')
}

assert.equal(newsTextNeedsShowMore('short', false), false)
assert.equal(newsTextNeedsShowMore('x'.repeat(300), false), true)
assert.equal(newsTextNeedsShowMore('x'.repeat(300), true), false)
assert.equal(newsTextNeedsShowMore('a\nb\nc\nd', false), true)

assert.equal(parseNewsAdded(null), null)
assert.equal(parseNewsAdded('junk'), null)
assert.deepEqual(
  parseNewsAdded('[{"id":-1001,"username":"aaa"},{"id":-1001},{"id":"x"},7]'),
  [{ id: -1001, username: 'aaa' }],
)
assert.deepEqual(
  parseNewsAdded(serializeNewsAdded([{ id: -1002, username: null }])),
  [{ id: -1002, username: null }],
)
assert.deepEqual(
  toggleNewsAdded([{ id: 1, username: null }], { id: 2, username: 'bbb' }, true),
  [{ id: 1, username: null }, { id: 2, username: 'bbb' }],
)
assert.deepEqual(
  toggleNewsAdded([{ id: 1, username: null }], { id: 1, username: null }, false),
  [],
)

{
  const rows = [
    { peerId: 1, kind: 'channel', username: 'sub', lastTime: 0 },
    { peerId: 2, kind: 'channel', username: 'rec', lastTime: 0 },
    { peerId: 2, kind: 'channel', username: 'rec', lastTime: 0 },
    { peerId: 3, kind: 'group', username: 'grp', lastTime: 0 },
    { peerId: 4, kind: 'channel', username: 'rec2', lastTime: 0 },
  ]
  assert.deepEqual(
    pickRecommendedChannels(rows, new Set([1]), 10).map((c) => c.peerId),
    [2, 4],
  )
  assert.deepEqual(
    pickRecommendedChannels(rows, new Set([1]), 1).map((c) => c.peerId),
    [2],
  )
}

assert.equal(newsSearchMatches('', { name: 'X' }), true)
assert.equal(newsSearchMatches('@xsite', { name: 'Xsite', username: 'xsitemm' }), true)
assert.equal(newsSearchMatches('hello', { name: 'X', text: 'Say HELLO there' }), true)
assert.equal(newsSearchMatches('zzz', { name: 'X', username: 'x', text: 'y' }), false)

console.log('newscore layout-helper tests passed')

import { rankDiscoveryChannels, discoveryQueries, rankForYouPosts } from '../src/newscore.ts'
const disc = rankDiscoveryChannels([
  { peerId: 1, kind: 'channel', lastTime: 0, members: 500 },
  { peerId: 2, kind: 'channel', lastTime: 0, members: 90000 },
  { peerId: 3, kind: 'channel', lastTime: 0, members: null },
  { peerId: 4, kind: 'channel', lastTime: 0, members: 999999 },
  { peerId: 2, kind: 'channel', lastTime: 0, members: 10 },
], new Set([4]), 10)
assert.deepEqual(disc.map((c) => c.peerId), [2, 1, 3])
assert.deepEqual(discoveryQueries([{ name: 'Yangon News Daily', username: 'yangonnews' }]),
  ['Myanmar', 'မြန်မာ', 'Yangon', 'News', 'yangonnews'])
const ranked = rankForYouPosts([
  { id: 1, chat: { id: 10 }, date: new Date('2026-12-13T10:00:00Z'), views: 10 },
  { id: 2, chat: { id: 11 }, date: new Date('2026-12-13T06:00:00Z'), views: 500000 },
  { id: 3, chat: { id: 12 }, date: new Date('2026-12-12T10:00:00Z'), views: 500000 },
])
assert.deepEqual(ranked.map((p) => p.id), [2, 1, 3])
