import assert from 'node:assert/strict'
import test from 'node:test'

const store = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
}
const { hasKnownSession, markKnownSession, clearKnownSession, lastKnownAccountId } =
  await import('../src/accountStore.ts')

test('no marker, no label: not trusted', () => {
  store.clear()
  assert.equal(hasKnownSession(), false)
  assert.equal(lastKnownAccountId(), 0)
})

test('legacy last-account id (pre-marker install) is trusted', () => {
  store.clear()
  store.set('xchat-last-account', '12345')
  assert.equal(hasKnownSession(), true)
  assert.equal(lastKnownAccountId(), 12345)
})

test('recorded account label is trusted', () => {
  store.clear()
  store.set('xchat-accounts', JSON.stringify([{ slot: 'main', label: 'A', username: 'a', phone: null }]))
  assert.equal(hasKnownSession(), true)
})

test('mark then clear round-trip', () => {
  store.clear()
  markKnownSession(999)
  assert.equal(hasKnownSession(), true)
  assert.equal(lastKnownAccountId(), 999)
  clearKnownSession()
  assert.equal(hasKnownSession(), false)
  assert.equal(lastKnownAccountId(), 0)
})
