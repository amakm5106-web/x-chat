import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SeqWindow, buildRemoteAnswerSdp, candidatesJson, decryptSignaling,
  encryptSignaling, formatCallDuration, frameMessage, iceServersFromConnections,
  initialSetupJson, mediaStateJson, negotiateJson, parseFramed, parseLocalSdp,
  parseSigJson, SIG_TYPE_CUSTOM,
} from '../src/callmedia.ts'

const authKey = new Uint8Array(256).map((_, i) => (i * 37 + 11) & 0xff)

test('signaling encrypt/decrypt roundtrip both directions', async () => {
  const json = mediaStateJson(true, false)
  const packet = await encryptSignaling(authKey, true, 1, json)
  assert.ok(packet.length > 16)
  const msgs = await decryptSignaling(authKey, false, packet)
  assert.equal(msgs?.length, 1)
  assert.equal(msgs?.[0].seq, 1)
  assert.equal(msgs?.[0].type, SIG_TYPE_CUSTOM)
  assert.equal(parseSigJson(msgs![0].body)?.['@type'], 'MediaState')
  // Reverse direction uses the other x offset.
  const back = await encryptSignaling(authKey, false, 7, json)
  const backMsgs = await decryptSignaling(authKey, true, back)
  assert.equal(backMsgs?.[0].seq, 7)
  // Wrong direction / tampered packet must be discarded.
  assert.equal(await decryptSignaling(authKey, true, packet), null)
  const tampered = packet.slice()
  tampered[tampered.length - 1] ^= 1
  assert.equal(await decryptSignaling(authKey, false, tampered), null)
  const wrongKey = authKey.slice(); wrongKey[200] ^= 1
  assert.equal(await decryptSignaling(wrongKey, false, packet), null)
})

test('framing + replay window', () => {
  const framed = frameMessage(42, SIG_TYPE_CUSTOM, new TextEncoder().encode('{}'))
  const parsed = parseFramed(framed)
  assert.equal(parsed[0].seq, 42)
  const w = new SeqWindow()
  assert.equal(w.accept(1), true)
  assert.equal(w.accept(1), false) // replay
  assert.equal(w.accept(100), true)
  assert.equal(w.accept(30), false) // <= max-64
  assert.equal(w.accept(99), true)
  assert.equal(w.accept(0), false)
})

const LOCAL_SDP = [
  'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0',
  'a=group:BUNDLE 0 1', 'a=msid-semantic: WMS stream1',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 126', 'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:abcd', 'a=ice-pwd:secretpassword123456',
  'a=fingerprint:sha-256 AA:BB:CC', 'a=setup:actpass', 'a=mid:0',
  'a=sendrecv', 'a=rtcp-mux',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=rtpmap:111 opus/48000/2', 'a=rtcp-fb:111 transport-cc',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=rtpmap:126 telephone-event/48000', 'a=ssrc:111111 cname:xyz',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97', 'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:abcd', 'a=ice-pwd:secretpassword123456',
  'a=fingerprint:sha-256 AA:BB:CC', 'a=setup:actpass', 'a=mid:1',
  'a=sendrecv', 'a=rtcp-mux',
  'a=rtpmap:96 VP8/90000', 'a=rtcp-fb:96 nack pli',
  'a=rtpmap:97 rtx/90000', 'a=fmtp:97 apt=96',
  'a=ssrc-group:FID 222222 333333',
  'a=ssrc:222222 cname:xyz', 'a=ssrc:333333 cname:xyz',
].join('\r\n')

test('local SDP -> InitialSetup + NegotiateChannels contents', () => {
  const info = parseLocalSdp(LOCAL_SDP)
  assert.ok(info)
  assert.equal(info.ufrag, 'abcd')
  assert.equal(info.contents.length, 2)
  assert.equal(info.contents[0].type, 'audio')
  assert.equal(info.contents[0].ssrc, '111111')
  assert.equal(info.contents[0].payloadTypes?.[0].name, 'opus')
  assert.equal(info.contents[0].payloadTypes?.[0].parameters?.useinbandfec, '1')
  assert.equal(info.contents[1].ssrcGroups?.[0].semantics, 'FID')
  const setup = JSON.parse(initialSetupJson(info, true))
  assert.equal(setup['@type'], 'InitialSetup')
  assert.equal(setup.fingerprints[0].setup, 'active')
  assert.equal(JSON.parse(initialSetupJson(info, false)).fingerprints[0].setup, 'passive')
  const neg = JSON.parse(negotiateJson(123, info.contents))
  assert.equal(neg.exchangeId, '123')
  assert.equal(JSON.parse(candidatesJson(['candidate:1 1 udp 1 1.2.3.4 5 typ host'])).candidates.length, 1)
})

test('remote InitialSetup+contents -> answer SDP', () => {
  const sdp = buildRemoteAnswerSdp(
    {
      '@type': 'InitialSetup', ufrag: 'wxyz', pwd: 'peerpassword1234567',
      fingerprints: [{ hash: 'sha-256', setup: 'passive', fingerprint: 'DD:EE:FF' }],
    },
    [{
      type: 'audio', ssrc: '999999',
      payloadTypes: [{ id: 111, name: 'opus', clockrate: 48000, channels: 2 }],
      rtpExtensions: [],
    }],
    ['audio', 'video'],
  )
  assert.match(sdp, /m=audio 9 UDP\/TLS\/RTP\/SAVPF 111/)
  assert.match(sdp, /a=ice-ufrag:wxyz/)
  assert.match(sdp, /a=fingerprint:sha-256 DD:EE:FF/)
  assert.match(sdp, /a=setup:passive/)
  assert.match(sdp, /a=ssrc:999999/)
  assert.match(sdp, /m=video 0 /) // peer has no video -> rejected section
})

test('ICE servers from phoneCall connections + duration', () => {
  const servers = iceServersFromConnections([
    { _: 'phoneConnection', ip: '1.2.3.4', port: 443 },
    { _: 'phoneConnectionWebrtc', turn: true, ip: '5.6.7.8', port: 3478, username: 'u', password: 'p' },
    { _: 'phoneConnectionWebrtc', stun: true, ip: '9.9.9.9', port: 3478 },
  ])
  assert.equal(servers.length, 2)
  assert.match(String((servers[0].urls as string[])[0]), /^turn:5\.6\.7\.8:3478/)
  assert.equal(servers[0].username, 'u')
  assert.equal(formatCallDuration(65), '1:05')
  assert.equal(formatCallDuration(3661), '1:01:01')
})

test('malformed signaling JSON shapes are rejected, not thrown on', () => {
  const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o))
  assert.equal(parseSigJson(enc({ '@type': 'Candidates' })), null)
  assert.equal(parseSigJson(enc({ '@type': 'Candidates', candidates: [{ sdpString: 5 }] })), null)
  assert.equal(parseSigJson(enc({ '@type': 'NegotiateChannels', exchangeId: '1' })), null)
  assert.equal(parseSigJson(enc({
    '@type': 'NegotiateChannels', exchangeId: '1',
    contents: [{ type: 'data', ssrc: '1' }],
  })), null)
  assert.equal(parseSigJson(enc({ '@type': 'InitialSetup', ufrag: 'x' })), null)
  assert.equal(parseSigJson(enc({ '@type': 'MediaState', muted: 'yes' })), null)
  assert.ok(parseSigJson(enc({ '@type': 'Candidates', candidates: [] })))
  assert.ok(parseSigJson(enc({ '@type': 'SomethingNew', x: 1 }))) // ignored by engine
})

test('unusable ICE connections are dropped instead of throwing', () => {
  const servers = iceServersFromConnections([
    // TURN without credentials: RTCPeerConnection would throw.
    { _: 'phoneConnectionWebrtc', turn: true, ip: '5.6.7.8', port: 3478 },
    { _: 'phoneConnectionWebrtc', turn: true, ip: '5.6.7.8', port: 99999, username: 'u', password: 'p' },
    { _: 'phoneConnectionWebrtc', stun: true, ip: 'evil host!', port: 3478 },
    { _: 'phoneConnectionWebrtc', stun: true, ipv6: '2001:db8::1', port: 3478 },
  ])
  assert.equal(servers.length, 1)
  assert.equal(servers[0].urls, 'stun:[2001:db8::1]:3478')
  assert.equal(formatCallDuration(Number.NaN), '0:00')
  assert.equal(formatCallDuration(-5), '0:00')
})
