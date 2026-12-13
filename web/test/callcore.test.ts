import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bigIntToBytes, bytesEqual, bytesToBigInt, callErrorBurmese, callTransition,
  dhKeyPair, dhSharedKey, fingerprintHex, incomingCallAction, isCallActive,
  isCallSetupPhase, keyFingerprintBits,
  modPow, sha1, sha256, validDhParams, validDhValue,
} from '../src/callcore.ts'

/* Small DH group for fast tests: p=23, g=5 padded to 256 bytes is not
   a valid Telegram group, so math tests use raw modPow + a real-size
   synthetic prime check separately. */
test('modPow + bytes roundtrip', () => {
  assert.equal(modPow(5n, 6n, 23n), 8n)
  assert.equal(modPow(5n, 15n, 23n), 19n)
  const bytes = bigIntToBytes(0x0102030405n)
  assert.equal(bytes.length, 256)
  assert.equal(bytesToBigInt(bytes), 0x0102030405n)
  assert.throws(() => bigIntToBytes(1n << 2048n))
})

test('DH agreement: both sides derive the same auth key', () => {
  // RFC 3526 2048-bit MODP prime (test vector only)
  const pHex =
    'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AACAA68FFFFFFFFFFFFFFFF'
  const p = new Uint8Array(Buffer.from(pHex, 'hex'))
  const dh = { g: 2, p, version: 1 }
  assert.equal(validDhParams(dh), true)
  const randA = new Uint8Array(256).fill(0x3c)
  const randB = new Uint8Array(256).fill(0x7a)
  const a = dhKeyPair(dh, randA)
  const b = dhKeyPair(dh, randB)
  assert.equal(validDhValue(a.publicValue, p), true)
  assert.equal(validDhValue(b.publicValue, p), true)
  const keyA = dhSharedKey(b.publicValue, a.secret, p)
  const keyB = dhSharedKey(a.publicValue, b.secret, p)
  assert.equal(bytesEqual(keyA, keyB), true)
  assert.equal(keyA.length, 256)
})

test('validDhValue rejects small / near-p values', () => {
  const p = bigIntToBytes((1n << 2047n) + 12345n)
  assert.equal(validDhValue(bigIntToBytes(2n), p), false)
  assert.equal(validDhValue(bigIntToBytes((1n << 2047n) + 12344n), p), false)
  assert.equal(validDhValue(new Uint8Array(255), p), false)
  assert.throws(() => dhSharedKey(bigIntToBytes(2n), 5n, p))
})

test('g_a_hash + fingerprint derivations', async () => {
  const ga = bigIntToBytes(123456789n)
  const hash = await sha256(ga)
  assert.equal(hash.length, 32)
  assert.equal(bytesEqual(hash, await sha256(ga)), true)
  const digest = await sha1(bigIntToBytes(42n))
  const bits = keyFingerprintBits(digest)
  const tail = digest.slice(-8)
  // little-endian reconstruction must match the tail bytes
  const buf = new ArrayBuffer(8)
  const view = new DataView(buf)
  view.setInt32(0, bits.low, true)
  view.setInt32(4, bits.high, true)
  assert.deepEqual([...new Uint8Array(buf)], [...tail])
  assert.equal(fingerprintHex(digest).length, 16)
})

test('call state machine happy paths + stale events ignored', () => {
  let s = callTransition('idle', 'start-outgoing')
  assert.equal(s, 'outgoing-requesting')
  s = callTransition(s, 'request-sent')
  assert.equal(s, 'outgoing-ringing')
  s = callTransition(s, 'accepted-by-peer')
  assert.equal(s, 'confirming')
  s = callTransition(s, 'confirmed')
  assert.equal(s, 'connecting')
  s = callTransition(s, 'end-tapped')
  assert.equal(s, 'ending')
  s = callTransition(s, 'discarded')
  assert.equal(s, 'ended')
  assert.equal(callTransition(s, 'reset'), 'idle')

  let i = callTransition('idle', 'incoming')
  i = callTransition(i, 'accept-tapped')
  assert.equal(i, 'accepting')
  i = callTransition(i, 'established')
  assert.equal(i, 'connecting')

  // stale/duplicate updates do not move the machine
  assert.equal(callTransition('connecting', 'accepted-by-peer'), 'connecting')
  assert.equal(callTransition('idle', 'discarded'), 'idle')
  assert.equal(callTransition('ended', 'incoming'), 'ended')
  assert.equal(isCallActive('connecting'), true)
  assert.equal(isCallActive('ended'), false)
})

test('call error mapping is Burmese and specific', () => {
  assert.match(callErrorBurmese('USER_PRIVACY_RESTRICTED'), /privacy/)
  assert.match(callErrorBurmese('USER_IS_BLOCKED'), /block/)
  assert.match(callErrorBurmese('CALL_ALREADY_ACCEPTED'), /device/)
})

test('incoming duplicate update is ignored, not declined as busy', () => {
  assert.equal(incomingCallAction('incoming-ringing', true), 'ignore')
  assert.equal(incomingCallAction('connected', true), 'ignore')
  assert.equal(incomingCallAction('connected', false), 'busy')
  assert.equal(incomingCallAction('outgoing-ringing', false), 'busy')
  assert.equal(incomingCallAction('idle', false), 'ring')
  assert.equal(incomingCallAction('ended', false), 'ring')
})

test('setup phases are exactly the ones with a deadline', () => {
  for (const p of ['outgoing-requesting', 'outgoing-ringing', 'incoming-ringing',
    'accepting', 'confirming', 'connecting'] as const)
    assert.equal(isCallSetupPhase(p), true, p)
  for (const p of ['idle', 'connected', 'ending', 'ended'] as const)
    assert.equal(isCallSetupPhase(p), false, p)
})

test('permission/device errors map to actionable Burmese', () => {
  assert.match(callErrorBurmese('NotAllowedError Permission denied'), /permission/)
  assert.match(callErrorBurmese('NotFoundError'), /မတွေ့ဘူး/)
  assert.match(callErrorBurmese('NotReadableError'), /တခြား app/)
  assert.match(callErrorBurmese('SecurityError'), /HTTPS/)
})
