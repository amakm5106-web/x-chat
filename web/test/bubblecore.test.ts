import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canPinInChat, canToggleReaction, compactCount, linkPreviewModel, reactionChipKey, reinsertAt, safeHttpUrl, sameMessage, viaBotLabel } from '../src/bubblecore.ts'

test('only http(s) preview urls are tappable', () => {
  assert.equal(safeHttpUrl('https://example.com/a'), 'https://example.com/a')
  assert.equal(safeHttpUrl(' http://example.com '), 'http://example.com/')
  assert.equal(safeHttpUrl('javascript:alert(1)'), null)
  assert.equal(safeHttpUrl('data:text/html,x'), null)
  assert.equal(safeHttpUrl('not a url'), null)
  assert.equal(safeHttpUrl(null), null)
})

test('link preview model cleans fields and falls back for site', () => {
  const m = linkPreviewModel({
    url: 'https://www.news.example/story',
    siteName: '  ',
    displayUrl: null,
    title: '  Headline\n here ',
    description: '  Some   description ',
  })
  assert.deepEqual(m, {
    url: 'https://www.news.example/story',
    site: 'news.example',
    title: 'Headline here',
    description: 'Some description',
  })
})

test('bare-url preview with no title/description renders no card', () => {
  assert.equal(linkPreviewModel({ url: 'https://example.com', title: ' ', description: null }), null)
  assert.equal(linkPreviewModel({ url: 'javascript:x', title: 'T' }), null)
  const authorOnly = linkPreviewModel({ url: 'https://example.com', author: 'Aung' })
  assert.equal(authorOnly?.description, 'Aung')
})

test('compact counts reject junk', () => {
  assert.equal(compactCount(999), '999')
  assert.equal(compactCount(1234), '1.2K')
  assert.equal(compactCount(null), null)
  assert.equal(compactCount(-5), null)
  assert.equal(compactCount(Number.NaN), null)
})

test('via bot label prefers @username', () => {
  assert.equal(viaBotLabel('gifbot', 'GIF'), '@gifbot')
  assert.equal(viaBotLabel('@gifbot', 'GIF'), '@gifbot')
  assert.equal(viaBotLabel(null, ' GIF Bot '), 'GIF Bot')
  assert.equal(viaBotLabel(null, ' '), null)
})

test('same message needs chat and id (ids repeat across chats)', () => {
  assert.equal(sameMessage({ id: 5, chatId: 1 }, { id: 5, chatId: 1 }), true)
  assert.equal(sameMessage({ id: 5, chatId: 1 }, { id: 5, chatId: 2 }), false)
  assert.equal(sameMessage({ id: 5, chatId: 1 }, { id: 6, chatId: 1 }), false)
  assert.equal(sameMessage(null, { id: 5, chatId: 1 }), false)
})

test('reinsert restores removed bubble at its index, clamped', () => {
  assert.deepEqual(reinsertAt(['a', 'c'], 'b', 1), ['a', 'b', 'c'])
  assert.deepEqual(reinsertAt(['a'], 'b', 9), ['a', 'b'])
  assert.deepEqual(reinsertAt(['a'], 'b', -3), ['b', 'a'])
})

test('paid reaction chip is display-only and keys apart from plain star', () => {
  assert.equal(canToggleReaction(true), false)
  assert.equal(canToggleReaction(false), true)
  assert.notEqual(reactionChipKey('⭐', true), reactionChipKey('⭐', false))
  assert.equal(reactionChipKey('❤️', false), reactionChipKey('❤️', false))
})

test('canPinInChat follows creator/admin/member permissions', () => {
  assert.equal(canPinInChat({ type: 'user' }), true)
  assert.equal(canPinInChat({ type: 'chat', isCreator: true }), true)
  assert.equal(canPinInChat({ type: 'chat', isAdmin: true, adminRights: null }), true)
  assert.equal(canPinInChat({ type: 'chat', isAdmin: true, adminRights: { pinMessages: false } }), false)
  assert.equal(canPinInChat({ type: 'chat', isMember: true, permissions: { canPinMessages: true } }), true)
  assert.equal(canPinInChat({ type: 'chat', isMember: true, defaultPermissions: { canPinMessages: true } }), true)
  assert.equal(canPinInChat({ type: 'chat', isMember: false, defaultPermissions: { canPinMessages: true } }), false)
  assert.equal(canPinInChat({ type: 'chat', isMember: true }), false)
  assert.equal(canPinInChat(null), false)
})
