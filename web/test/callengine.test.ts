import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CallEngine, type CallEngineEvents } from '../src/callengine.ts'
import { decryptSignaling, encryptSignaling, parseSigJson } from '../src/callmedia.ts'

/* Minimal WebRTC fakes: enough for the engine's signaling/state
   logic. Real ICE/DTLS/media can only be verified in a browser
   against a real Telegram peer. */

class FakeTrack {
  enabled = true
  stopped = false
  onended: (() => void) | null = null
  kind: string
  constructor(kind: string) { this.kind = kind }
  stop() { this.stopped = true }
}

class FakeStream {
  tracks: FakeTrack[]
  constructor(tracks: FakeTrack[] = []) { this.tracks = [...tracks] }
  getTracks() { return [...this.tracks] }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio') }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video') }
  addTrack(t: FakeTrack) { if (!this.tracks.includes(t)) this.tracks.push(t) }
  removeTrack(t: FakeTrack) { this.tracks = this.tracks.filter((x) => x !== t) }
}

const LOCAL_SDP = [
  'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0',
  'a=group:BUNDLE 0 1',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:localUfrag', 'a=ice-pwd:localpassword1234567',
  'a=fingerprint:sha-256 AA:BB:CC', 'a=setup:actpass', 'a=mid:0',
  'a=rtpmap:111 opus/48000/2', 'a=ssrc:111111 cname:xyz',
  'm=video 9 UDP/TLS/RTP/SAVPF 96', 'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:localUfrag', 'a=ice-pwd:localpassword1234567',
  'a=fingerprint:sha-256 AA:BB:CC', 'a=setup:actpass', 'a=mid:1',
  'a=rtpmap:96 VP8/90000', 'a=ssrc:222222 cname:xyz',
].join('\r\n')

class FakePC {
  static instances: FakePC[] = []
  ontrack: ((e: unknown) => void) | null = null
  onicecandidate: ((e: unknown) => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  iceConnectionState = 'new'
  connectionState = 'new'
  signalingState = 'stable'
  localDescription: { sdp: string } | null = null
  remoteDescriptions: { type: string; sdp: string }[] = []
  candidates: unknown[] = []
  restartCount = 0
  closed = false
  transceivers: { sender: { track: FakeTrack | null; replaceTrack: (t: FakeTrack | null) => Promise<void> } }[] = []
  config: unknown
  constructor(config: unknown) { this.config = config; FakePC.instances.push(this) }
  addTransceiver(trackOrKind: unknown) {
    const sender = {
      track: trackOrKind instanceof FakeTrack ? trackOrKind : null,
      replaceTrack: async (t: FakeTrack | null) => { sender.track = t },
    }
    const tr = { sender }
    this.transceivers.push(tr)
    return tr
  }
  getTransceivers() { return this.transceivers }
  async createOffer() { return { type: 'offer', sdp: LOCAL_SDP } }
  async setLocalDescription(desc: { sdp: string }) {
    this.localDescription = desc
    this.signalingState = 'have-local-offer'
  }
  async setRemoteDescription(desc: { type: string; sdp: string }) {
    if (this.signalingState !== 'have-local-offer')
      throw new Error(`InvalidStateError: ${this.signalingState}`)
    this.remoteDescriptions.push(desc)
    this.signalingState = 'stable'
  }
  async addIceCandidate(c: unknown) { this.candidates.push(c) }
  restartIce() { this.restartCount += 1 }
  close() { this.closed = true }
}

;(globalThis as Record<string, unknown>).MediaStream = FakeStream
;(globalThis as Record<string, unknown>).RTCPeerConnection = FakePC

const authKey = new Uint8Array(256).map((_, i) => (i * 37 + 11) & 0xff)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function makeEngine(opts = {}) {
  FakePC.instances = []
  const sent: Uint8Array[] = []
  const calls = { connected: 0, failed: [] as string[], remoteStreams: 0, mediaStates: [] as [boolean, boolean][] }
  const events: CallEngineEvents = {
    sendSignaling: async (data) => { sent.push(data) },
    onConnected: () => { calls.connected += 1 },
    onFailed: (reason) => { calls.failed.push(reason) },
    onRemoteStream: () => { calls.remoteStreams += 1 },
    onRemoteMediaState: (muted, video) => { calls.mediaStates.push([muted, video]) },
  }
  const engine = new CallEngine(authKey, true, events, opts)
  return { engine, sent, calls }
}

function audioStream() {
  return new FakeStream([new FakeTrack('audio')]) as unknown as MediaStream
}

let peerSeq = 0
async function peerPacket(json: unknown): Promise<Uint8Array> {
  peerSeq += 1
  return encryptSignaling(authKey, false, peerSeq, JSON.stringify(json))
}
const setupJson = (ufrag: string) => ({
  '@type': 'InitialSetup', ufrag, pwd: 'peerpassword12345678',
  fingerprints: [{ hash: 'sha-256', setup: 'passive', fingerprint: 'DD:EE:FF' }],
})
const negotiateJson = () => ({
  '@type': 'NegotiateChannels', exchangeId: '424242',
  contents: [
    { type: 'audio', ssrc: '999999', payloadTypes: [{ id: 111, name: 'opus', clockrate: 48000, channels: 2 }] },
    { type: 'video', ssrc: '888888', payloadTypes: [{ id: 96, name: 'VP8', clockrate: 90000 }] },
  ],
})

test('signaling arriving before start is applied once, not wedged', async () => {
  peerSeq = 0
  const { engine } = makeEngine()
  // Peer is faster than our offer: setup+negotiate (and duplicates)
  // land before start() is even called.
  const packets = await Promise.all([
    peerPacket(setupJson('peerUfrag1')),
    peerPacket(negotiateJson()),
    peerPacket(setupJson('peerUfrag1')),
    peerPacket(negotiateJson()),
  ])
  await Promise.all(packets.map((p) => engine.handlePacket(p)))
  await engine.start(audioStream(), undefined)
  const pc = FakePC.instances[0]
  assert.equal(pc.remoteDescriptions.length, 1)
  assert.match(pc.remoteDescriptions[0].sdp, /a=ice-ufrag:peerUfrag1/)
  engine.close()
})

test('peer ICE restart (new ufrag) re-offers and applies the new answer', async () => {
  peerSeq = 0
  const { engine } = makeEngine()
  await engine.start(audioStream(), undefined)
  await engine.handlePacket(await peerPacket(setupJson('peerUfrag1')))
  await engine.handlePacket(await peerPacket(negotiateJson()))
  const pc = FakePC.instances[0]
  assert.equal(pc.remoteDescriptions.length, 1)
  await engine.handlePacket(await peerPacket(setupJson('peerUfrag2')))
  assert.equal(pc.restartCount, 1)
  assert.equal(pc.remoteDescriptions.length, 2)
  assert.match(pc.remoteDescriptions[1].sdp, /a=ice-ufrag:peerUfrag2/)
  // Repeated successful peer restarts must not exhaust the budget:
  // ICE reconnecting resets it even without a connectionState event.
  for (const ufrag of ['peerUfrag3', 'peerUfrag4', 'peerUfrag5', 'peerUfrag6']) {
    pc.iceConnectionState = 'connected'
    pc.oniceconnectionstatechange?.()
    await engine.handlePacket(await peerPacket(setupJson(ufrag)))
  }
  assert.equal(pc.restartCount, 5)
  assert.equal(pc.remoteDescriptions.length, 6)
  engine.close()
})

test('ICE failure restarts are bounded, then fail exactly once', async () => {
  const { engine, calls } = makeEngine({
    maxRestarts: 2, restartWatchdogMs: 20, restartCooldownMs: 0, disconnectGraceMs: 10,
  })
  await engine.start(audioStream(), undefined)
  const pc = FakePC.instances[0]
  pc.connectionState = 'failed'
  pc.iceConnectionState = 'failed'
  pc.onconnectionstatechange?.()
  pc.oniceconnectionstatechange?.() // duplicate failure event, same outage
  await sleep(150)
  assert.equal(pc.restartCount, 2)
  assert.equal(calls.failed.length, 1)
  engine.close()
})

test('hangup during camera permission prompt stops the granted track', async () => {
  const { engine } = makeEngine()
  await engine.start(audioStream(), undefined)
  const camTrack = new FakeTrack('video')
  let resolveGum!: (s: FakeStream) => void
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () => new Promise<FakeStream>((r) => { resolveGum = r }),
      },
    },
  })
  const pending = engine.setCamera(true)
  await sleep(0) // let doSetCamera reach getUserMedia
  engine.close()
  resolveGum(new FakeStream([camTrack]))
  assert.equal(await pending, false)
  assert.equal(camTrack.stopped, true)
})

test('mute state derives from the track at start and is signaled', async () => {
  const { engine, sent } = makeEngine()
  const stream = audioStream()
  ;(stream.getAudioTracks()[0] as unknown as FakeTrack).enabled = false
  await engine.start(stream, undefined)
  assert.equal(engine.muted, true)
  const last = await decryptSignaling(authKey, false, sent[sent.length - 1])
  const json = parseSigJson(last![0].body) as { '@type': string; muted: boolean }
  assert.equal(json['@type'], 'MediaState')
  assert.equal(json.muted, true)
  engine.setMuted(false)
  assert.equal((stream.getAudioTracks()[0] as unknown as FakeTrack).enabled, true)
  engine.close()
  // After close, mute/camera are no-ops and close is idempotent.
  engine.setMuted(true)
  assert.equal(engine.muted, false)
  engine.close()
})

test('remote track ending removes it and notifies', async () => {
  const { engine, calls } = makeEngine()
  await engine.start(audioStream(), undefined)
  const pc = FakePC.instances[0]
  const remoteVideo = new FakeTrack('video')
  pc.ontrack?.({ track: remoteVideo, streams: [new FakeStream([remoteVideo])] })
  assert.equal(engine.remoteStream.getTracks().length, 1)
  const before = calls.remoteStreams
  remoteVideo.onended?.()
  assert.equal(engine.remoteStream.getTracks().length, 0)
  assert.ok(calls.remoteStreams > before)
  engine.close()
  assert.equal(pc.ontrack, null)
  assert.equal(pc.closed, true)
})
