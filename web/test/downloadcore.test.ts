import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatBytes, formatElapsed, progressPercent, trimDownloads,
  type DownloadStatus,
} from '../src/downloadcore.ts'
import { sanitizeTranslateLang } from '../src/settingscore.ts'

const row = (id: string, status: DownloadStatus) => ({ id, status })

test('trim keeps live downloads, drops oldest finished first', () => {
  const list = [row('a', 'done'), row('b', 'downloading'), row('c', 'failed'), row('d', 'done')]
  const { kept, dropped } = trimDownloads(list, 3)
  assert.deepEqual(kept.map((r) => r.id), ['a', 'b', 'c'])
  assert.deepEqual(dropped.map((r) => r.id), ['d'])
})

test('trim never evicts a live download even past the cap', () => {
  const list = [row('a', 'downloading'), row('b', 'downloading'), row('c', 'downloading'), row('d', 'done')]
  const { kept, dropped } = trimDownloads(list, 2)
  assert.deepEqual(kept.map((r) => r.id), ['a', 'b', 'c'])
  assert.deepEqual(dropped.map((r) => r.id), ['d'])
})

test('trim is a no-op under the cap', () => {
  const list = [row('a', 'done')]
  assert.deepEqual(trimDownloads(list, 50), { kept: list, dropped: [] })
})

test('progress percent rejects junk values', () => {
  assert.equal(progressPercent(50, 100), 50)
  assert.equal(progressPercent(150, 100), 100)
  assert.equal(progressPercent(NaN, 100), null)
  assert.equal(progressPercent(Infinity, 100), null)
  assert.equal(progressPercent(-1, 100), null)
  assert.equal(progressPercent(10, undefined), null)
  assert.equal(progressPercent(10, NaN), null)
})

test('byte and elapsed formatting survive junk', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(NaN), 'အရွယ်အစား မသိဘူး')
  assert.equal(formatElapsed(65_000), '1 မိနစ် 5 စက္ကန့်')
  assert.equal(formatElapsed(NaN), '0 စက္ကန့်')
  assert.equal(formatElapsed(-5000), '0 စက္ကန့်')
})

test('translate lang sanitize falls back to Burmese on junk', () => {
  const codes = ['my', 'en', 'th']
  assert.equal(sanitizeTranslateLang('en', codes), 'en')
  assert.equal(sanitizeTranslateLang('xx', codes), 'my')
  assert.equal(sanitizeTranslateLang('', codes), 'my')
  assert.equal(sanitizeTranslateLang(null, codes), 'my')
})
