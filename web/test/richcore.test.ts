import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entityTree, splitAutolinks, trimUrlTail } from '../src/richcore.ts'

const shape = (nodes: ReturnType<typeof entityTree>): unknown[] =>
  nodes.map((n) => [n.entity?.kind, n.start, n.end, shape(n.children)])

test('nested entities form a tree instead of being dropped', () => {
  /* bold whole line, link + italic inside it */
  const tree = entityTree([
    { offset: 0, length: 20, kind: 'bold' },
    { offset: 5, length: 8, kind: 'text_link', url: 'https://x.example' },
    { offset: 15, length: 3, kind: 'italic' },
  ], 20)
  assert.deepEqual(shape(tree), [
    ['bold', 0, 20, [['text_link', 5, 13, []], ['italic', 15, 18, []]]],
  ])
})

test('same-span bold+italic nest; exact duplicates drop', () => {
  const tree = entityTree([
    { offset: 0, length: 4, kind: 'bold' },
    { offset: 0, length: 4, kind: 'italic' },
    { offset: 0, length: 4, kind: 'bold' },
  ], 4)
  assert.deepEqual(shape(tree), [['bold', 0, 4, [['italic', 0, 4, []]]]])
})

test('partial overlap clips to parent; out-of-range dropped', () => {
  const tree = entityTree([
    { offset: 0, length: 5, kind: 'bold' },
    { offset: 3, length: 10, kind: 'italic' },
    { offset: 50, length: 3, kind: 'code' },
    { offset: 6, length: 0, kind: 'code' },
  ], 12)
  assert.deepEqual(shape(tree), [['bold', 0, 5, [['italic', 3, 5, []]]]])
})

test('siblings after a nested run return to the parent', () => {
  const tree = entityTree([
    { offset: 0, length: 10, kind: 'blockquote' },
    { offset: 1, length: 2, kind: 'bold' },
    { offset: 5, length: 2, kind: 'italic' },
    { offset: 12, length: 3, kind: 'code' },
  ], 15)
  assert.deepEqual(shape(tree), [
    ['blockquote', 0, 10, [['bold', 1, 3, []], ['italic', 5, 7, []]]],
    ['code', 12, 15, []],
  ])
})

test('url tail punctuation trimmed, balanced brackets kept', () => {
  assert.equal(trimUrlTail('https://x.com/a။'), 'https://x.com/a')
  assert.equal(trimUrlTail('https://x.com/a).'), 'https://x.com/a')
  assert.equal(trimUrlTail('https://x.com/a_(b)'), 'https://x.com/a_(b)')
  assert.equal(trimUrlTail('https://x.com/a...'), 'https://x.com/a')
})

test('autolinks: email and glued #/@ are not mention/hashtag', () => {
  assert.deepEqual(splitAutolinks('mail user@gmail.com please'), [
    { kind: 'text', text: 'mail user@gmail.com please' },
  ])
  assert.deepEqual(splitAutolinks('C#code and #မြန်မာ @some_user!'), [
    { kind: 'text', text: 'C#code and ' },
    { kind: 'hashtag', text: '#မြန်မာ' },
    { kind: 'text', text: ' ' },
    { kind: 'mention', text: '@some_user' },
    { kind: 'text', text: '!' },
  ])
})

test('autolinks: url stops before Burmese full stop', () => {
  assert.deepEqual(splitAutolinks('ကြည့် https://x.com/a။ နောက်မှ'), [
    { kind: 'text', text: 'ကြည့် ' },
    { kind: 'url', text: 'https://x.com/a' },
    { kind: 'text', text: '။ နောက်မှ' },
  ])
})
