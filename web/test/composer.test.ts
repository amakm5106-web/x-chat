import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  botCommandFilter, draftAfterCaptionCancel, replyForPeer, replyKeyboardKey,
  restoredDraftAfterFailure, canRestoreComposerContext, isDeletedComposerTarget,
  shouldClearComposerOverlays, shouldRestoreInlineDraft,
  toggleFormatMark, sendClearsDraft,
} from '../src/composercore.ts'

test('bot command panel only filters on a bare /partial draft', () => {
  assert.equal(botCommandFilter('/sta'), '/sta')
  assert.equal(botCommandFilter(' / '), '/')
  // Opened from the menu button with an ordinary draft: show all
  // commands instead of filtering by the draft and showing nothing.
  assert.equal(botCommandFilter('hello'), '')
  assert.equal(botCommandFilter(''), '')
  assert.equal(botCommandFilter('/start abc'), '')
  assert.equal(botCommandFilter('hello /sta'), '')
})

test('cancelling media preview hands the edited caption back as draft', () => {
  assert.equal(draftAfterCaptionCancel('ပြင်ထားတဲ့ စာသား'), 'ပြင်ထားတဲ့ စာသား')
  assert.equal(draftAfterCaptionCancel('line1\nline2'), 'line1\nline2')
  assert.equal(draftAfterCaptionCancel(''), '')
  assert.equal(draftAfterCaptionCancel('   \n '), '')
})

test('reply target only attaches in its own chat', () => {
  const reply = { chat: { id: 42 }, id: 7 }
  assert.equal(replyForPeer(reply, 42), reply)
  assert.equal(replyForPeer(reply, 99), null)
  assert.equal(replyForPeer(null, 42), null)
})

test('reply keyboard identity is per chat, not just message id', () => {
  assert.notEqual(replyKeyboardKey(1, 7), replyKeyboardKey(2, 7))
  assert.equal(replyKeyboardKey(1, 7), replyKeyboardKey(1, 7))
})

test('failed scheduled text returns even over a newer draft', () => {
  assert.equal(restoredDraftAfterFailure(undefined, 'ပို့မယ့်စာ'), 'ပို့မယ့်စာ')
  assert.equal(restoredDraftAfterFailure('', 'ပို့မယ့်စာ'), 'ပို့မယ့်စာ')
  assert.equal(restoredDraftAfterFailure('အသစ်ရေးထားတာ', 'ပို့မယ့်စာ'),
    'ပို့မယ့်စာ\nအသစ်ရေးထားတာ')
  assert.equal(restoredDraftAfterFailure('ပို့မယ့်စာ', 'ပို့မယ့်စာ'), 'ပို့မယ့်စာ')
})

test('composer context restores only same-chat with nothing newer armed', () => {
  assert.equal(canRestoreComposerContext(
    { sameChat: true, hasEditing: false, hasReply: false }), true)
  assert.equal(canRestoreComposerContext(
    { sameChat: false, hasEditing: false, hasReply: false }), false)
  assert.equal(canRestoreComposerContext(
    { sameChat: true, hasEditing: true, hasReply: false }), false)
  assert.equal(canRestoreComposerContext(
    { sameChat: true, hasEditing: false, hasReply: true }), false)
})

test('deleted edit/reply target is recognised per chat', () => {
  const target = { id: 7, chatId: 42 }
  assert.equal(isDeletedComposerTarget(target, new Set([7]), 42), true)
  // Same message id deleted in another channel: target survives.
  assert.equal(isDeletedComposerTarget(target, new Set([7]), 99), false)
  assert.equal(isDeletedComposerTarget(target, new Set([7]), null), true)
  assert.equal(isDeletedComposerTarget(target, new Set([8]), 42), false)
  assert.equal(isDeletedComposerTarget(null, new Set([7]), null), false)
})

test('composer overlays clear only when the chat actually changes', () => {
  assert.equal(shouldClearComposerOverlays(42, 99), true)
  assert.equal(shouldClearComposerOverlays(null, 99), true)
  // Reopening/jumping within the same chat keeps its open sheet.
  assert.equal(shouldClearComposerOverlays(42, 42), false)
})

test('failed inline send restores its draft only if nothing newer typed', () => {
  assert.equal(shouldRestoreInlineDraft({ sameChat: true, currentDraft: '' }), true)
  assert.equal(shouldRestoreInlineDraft({ sameChat: true, currentDraft: '  ' }), true)
  assert.equal(shouldRestoreInlineDraft({ sameChat: true, currentDraft: 'အသစ်' }), false)
  assert.equal(shouldRestoreInlineDraft({ sameChat: false, currentDraft: '' }), false)
})

test('format mark wraps, then unwraps instead of double-wrapping', () => {
  const wrapped = toggleFormatMark('hello world', 0, 5, '**')
  assert.equal(wrapped.text, '**hello** world')
  assert.deepEqual([wrapped.selStart, wrapped.selEnd], [2, 7])
  // Selection inside the marks unwraps.
  const inner = toggleFormatMark(wrapped.text, wrapped.selStart, wrapped.selEnd, '**')
  assert.equal(inner.text, 'hello world')
  assert.deepEqual([inner.selStart, inner.selEnd], [0, 5])
  // Selection including the marks unwraps too.
  assert.equal(toggleFormatMark('**hello** world', 0, 9, '**').text, 'hello world')
  // Empty selection inserts the placeholder, selected.
  const empty = toggleFormatMark('hi ', 3, 3, '*')
  assert.equal(empty.text, 'hi *စာသား*')
  assert.equal(empty.text.slice(empty.selStart, empty.selEnd), 'စာသား')
  // Italic never steals one star out of a bold pair.
  assert.equal(toggleFormatMark('**hello**', 2, 7, '*').text, '***hello***')
  // ...but bold toggles off a bold+italic leaving italic.
  assert.equal(toggleFormatMark('***hello***', 3, 8, '**').text, '*hello*')
})

test('override send consumes only a /partial draft', () => {
  assert.equal(sendClearsDraft({ editing: false, override: false, draft: 'hi' }), true)
  assert.equal(sendClearsDraft({ editing: false, override: true, draft: '/sta' }), true)
  assert.equal(sendClearsDraft({ editing: false, override: true, draft: '' }), false)
  assert.equal(sendClearsDraft({ editing: false, override: true, draft: 'hello' }), false)
  assert.equal(sendClearsDraft({ editing: true, override: true, draft: '/x' }), false)
})
