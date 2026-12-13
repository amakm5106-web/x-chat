/* Telegram 1-to-1 call Phase 1: DH key exchange math + call state
   machine (pure logic, unit-tested in test/callcore.test.ts).
   Spec: https://core.telegram.org/api/end-to-end/voice-calls
   Media engine (tgcalls/WebRTC) is Phase 2-3 — nothing here fakes
   connected audio. */

export const CALL_PROTOCOL = {
  _: 'phoneCallProtocol',
  udpP2p: true,
  udpReflector: true,
  minLayer: 65,
  maxLayer: 92,
  libraryVersions: ['7.0.0', '8.0.0', '9.0.0', '10.0.0', '11.0.0', '12.0.0'],
} as const

export function bytesToBigInt(bytes: Uint8Array): bigint {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  return n
}

/** Serialize to exactly `len` bytes, big-endian, left-padded. */
export function bigIntToBytes(n: bigint, len = 256): Uint8Array {
  if (n < 0n) throw new Error('negative')
  const out = new Uint8Array(len)
  let v = n
  for (let i = len - 1; i >= 0 && v > 0n; i--) {
    out[i] = Number(v & 0xffn)
    v >>= 8n
  }
  if (v > 0n) throw new Error('overflow')
  return out
}

export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  if (mod <= 1n) throw new Error('bad modulus')
  let result = 1n
  let b = ((base % mod) + mod) % mod
  let e = exp
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod
    b = (b * b) % mod
    e >>= 1n
  }
  return result
}

export interface DhParams { g: number; p: Uint8Array; version: number }

/** Sanity-check server DH params: 2048-bit p, small generator. */
export function validDhParams(dh: DhParams): boolean {
  if (![2, 3, 4, 5, 6, 7].includes(dh.g)) return false
  if (dh.p.length !== 256) return false
  const p = bytesToBigInt(dh.p)
  return p > (1n << 2047n) && (p & 1n) === 1n
}

/** Telegram requires 2^(2048-64) < g_x < p - 2^(2048-64). */
export function validDhValue(gx: Uint8Array, p: Uint8Array): boolean {
  if (gx.length !== 256) return false
  const v = bytesToBigInt(gx)
  const prime = bytesToBigInt(p)
  const bound = 1n << 1984n
  return v > bound && v < prime - bound
}

export interface DhKeyPair {
  /** secret exponent — never leaves the device, never logged */
  secret: bigint
  /** g^secret mod p, 256 bytes */
  publicValue: Uint8Array
}

export function dhKeyPair(dh: DhParams, random: Uint8Array): DhKeyPair {
  if (random.length < 256) throw new Error('random too short')
  const p = bytesToBigInt(dh.p)
  // Fold server random in: caller mixes its own CSPRNG bytes first.
  const secret = bytesToBigInt(random.slice(0, 256))
  if (secret <= 1n) throw new Error('bad secret')
  const pub = modPow(BigInt(dh.g), secret, p)
  return { secret, publicValue: bigIntToBytes(pub) }
}

/** auth_key = peerPublic^secret mod p (256 bytes). */
export function dhSharedKey(peerPublic: Uint8Array, secret: bigint, p: Uint8Array): Uint8Array {
  if (!validDhValue(peerPublic, p)) throw new Error('DH value out of range')
  return bigIntToBytes(modPow(bytesToBigInt(peerPublic), secret, bytesToBigInt(p)))
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return new Uint8Array(digest)
}

export async function sha1(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-1', bytes as BufferSource)
  return new Uint8Array(digest)
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** key_fingerprint = lower 64 bits of SHA1(auth_key):
    last 8 bytes, little-endian signed. Returned as {low, high}
    32-bit halves for Long.fromBits. */
export function keyFingerprintBits(sha1Digest: Uint8Array): { low: number; high: number } {
  const tail = sha1Digest.slice(-8)
  const view = new DataView(tail.buffer, tail.byteOffset, 8)
  return { low: view.getInt32(0, true), high: view.getInt32(4, true) }
}

export function fingerprintHex(sha1Digest: Uint8Array): string {
  return [...sha1Digest.slice(-8)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/* ---------------- call state machine ---------------- */

export type CallPhase =
  | 'idle'
  | 'outgoing-requesting' // requestCall in flight
  | 'outgoing-ringing' // waiting for accept
  | 'incoming-ringing'
  | 'accepting' // acceptCall in flight
  | 'confirming' // confirmCall in flight (caller)
  | 'media-pending' // legacy alias kept for persisted state
  | 'connecting' // DH done, ICE/DTLS negotiating — NOT connected yet
  | 'connected' // ICE+DTLS connected, media flowing
  | 'ending'
  | 'ended'

export type CallEvent =
  | 'start-outgoing'
  | 'request-sent'
  | 'incoming'
  | 'accept-tapped'
  | 'accepted-by-peer'
  | 'confirmed'
  | 'established'
  | 'end-tapped'
  | 'discarded'
  | 'failed'
  | 'reset'

const TRANSITIONS: Record<CallPhase, Partial<Record<CallEvent, CallPhase>>> = {
  idle: { 'start-outgoing': 'outgoing-requesting', incoming: 'incoming-ringing' },
  'outgoing-requesting': { 'request-sent': 'outgoing-ringing', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  'outgoing-ringing': { 'accepted-by-peer': 'confirming', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  'incoming-ringing': { 'accept-tapped': 'accepting', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  accepting: { established: 'connecting', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  confirming: { confirmed: 'connecting', established: 'connecting', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  'media-pending': { discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  connecting: { established: 'connected', discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  connected: { discarded: 'ended', failed: 'ended', 'end-tapped': 'ending' },
  ending: { discarded: 'ended', failed: 'ended' },
  ended: { reset: 'idle' },
}

/** Invalid events keep the current phase (stale updates are ignored). */
export function callTransition(phase: CallPhase, event: CallEvent): CallPhase {
  return TRANSITIONS[phase][event] ?? phase
}

export function isCallActive(phase: CallPhase): boolean {
  return phase !== 'idle' && phase !== 'ended'
}

/** Phases that must not hang forever waiting on the peer/network:
    a setup deadline discards the call if none of them progress. */
export function isCallSetupPhase(phase: CallPhase): boolean {
  return phase === 'outgoing-requesting' || phase === 'outgoing-ringing'
    || phase === 'incoming-ringing' || phase === 'accepting'
    || phase === 'confirming' || phase === 'connecting'
}

/** What an incoming phoneCallRequested update means right now.
    A retransmit of the call already ringing here must be ignored —
    treating it as "busy" discarded our own ringing call. */
export function incomingCallAction(
  phase: CallPhase, sameCall: boolean,
): 'ignore' | 'busy' | 'ring' {
  if (sameCall && isCallActive(phase)) return 'ignore'
  if (isCallActive(phase)) return 'busy'
  return 'ring'
}

export function callStatusBurmese(phase: CallPhase, video: boolean, outgoing: boolean): string {
  switch (phase) {
    case 'outgoing-requesting': return 'ချိတ်ဆက်နေတယ်…'
    case 'outgoing-ringing': return video ? 'ဗီဒီယို ခေါ်နေတယ်…' : 'ခေါ်နေတယ်…'
    case 'incoming-ringing': return video ? 'ဗီဒီယို ခေါ်ဆိုမှု ဝင်လာတယ်' : 'ခေါ်ဆိုမှု ဝင်လာတယ်'
    case 'accepting': return 'လက်ခံနေတယ်…'
    case 'confirming': return 'လုံခြုံရေး key စစ်နေတယ်…'
    case 'media-pending':
    case 'connecting':
      return 'အသံ/ရုပ် ချိတ်ဆက်နေတယ်…'
    case 'connected':
      return 'ချိတ်ဆက်ပြီးပြီ'
    case 'ending': return 'ချနေတယ်…'
    case 'ended': return outgoing ? 'ခေါ်ဆိုမှု ပြီးသွားပြီ' : 'ခေါ်ဆိုမှု ပြီးသွားပြီ'
    default: return ''
  }
}

export function discardReasonBurmese(reason: string | undefined, outgoing: boolean): string {
  switch (reason) {
    case 'phoneCallDiscardReasonBusy': return 'တစ်ဖက်လူ အလုပ်ရှုပ်နေတယ် (သို့) ငြင်းလိုက်တယ်'
    case 'phoneCallDiscardReasonMissed': return outgoing ? 'တစ်ဖက်လူ မကိုင်ဘူး' : 'လွတ်သွားတဲ့ ခေါ်ဆိုမှု'
    case 'phoneCallDiscardReasonDisconnect': return 'ချိတ်ဆက်မှု ပြတ်သွားတယ်'
    case 'phoneCallDiscardReasonHangup': return 'ခေါ်ဆိုမှု ချလိုက်ပြီ'
    default: return 'ခေါ်ဆိုမှု ပြီးသွားပြီ'
  }
}

export function callErrorBurmese(errText: string): string {
  if (errText.includes('USER_PRIVACY_RESTRICTED'))
    return 'တစ်ဖက်လူက call လက်ခံဖို့ ပိတ်ထားတယ် (privacy ဆက်တင်)။'
  if (errText.includes('USER_IS_BLOCKED')) return 'တစ်ဖက်လူက block ထားလို့ ခေါ်လို့မရဘူး။'
  if (errText.includes('PARTICIPANT_VERSION_OUTDATED'))
    return 'တစ်ဖက်လူရဲ့ app version ဟောင်းနေလို့ ခေါ်လို့မရဘူး။'
  if (errText.includes('CALL_ALREADY_ACCEPTED')) return 'ဒီ call ကို တခြား device မှာ ကိုင်ပြီးသွားပြီ။'
  if (errText.includes('CALL_ALREADY_DECLINED')) return 'ဒီ call ကို ငြင်းပြီးသွားပြီ။'
  if (errText.includes('CALL_PEER_INVALID')) return 'ဒီ call က သက်တမ်းကုန်သွားပြီ။'
  if (errText.includes('INPUT_USER_DEACTIVATED')) return 'တစ်ဖက်လူ အကောင့် ပိတ်ထားတယ်။'
  if (/NotAllowedError|Permission denied|permission မရ/i.test(errText))
    return 'Microphone/camera permission မရဘူး။ Browser ဆက်တင်မှာ ခွင့်ပြုပြီးမှ ထပ်စမ်းပါ။'
  if (/NotFoundError|OverconstrainedError|DevicesNotFound/i.test(errText))
    return 'Microphone/camera မတွေ့ဘူး။ Device ချိတ်ထားလား စစ်ပါ။'
  if (/NotReadableError|TrackStartError/i.test(errText))
    return 'Microphone/camera ကို တခြား app က သုံးနေတယ်။ အဲဒီ app ပိတ်ပြီး ထပ်စမ်းပါ။'
  if (/SecurityError|media unsupported|insecure/i.test(errText))
    return 'ဒီ browser/context မှာ microphone/camera သုံးလို့မရဘူး။ HTTPS နဲ့ ဖွင့်ပြီး ထပ်စမ်းပါ။'
  if (/network|websocket|timeout/i.test(errText))
    return 'အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိတယ်။ လိုင်းစစ်ပြီး ထပ်စမ်းပါ။'
  return 'Call ခေါ်လို့ မရဘူး။ ခဏနေမှ ထပ်စမ်းပါ။'
}
