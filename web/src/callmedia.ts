/* Telegram call Phase 2+3 pure logic: encrypted signaling channel
   (core.telegram.org/api/end-to-end/video-calls — AES-256-CTR, NOT
   IGE; IGE was pre-7.0) + tgcalls v2 JSON signaling <-> browser SDP
   translation. Implemented from the public spec / message schema.
   Unit-tested in test/callmedia.test.ts. */

import { bytesEqual, sha256 } from './callcore.ts'

/* ---------- encrypted signaling packet ----------
   Plaintext: seq(uint32 BE, bit31=single, bit30=requiresAck)
              + type(uint8: 127=custom JSON, 255=ack, 254=empty)
              + len(uint32 BE) + body   (repeated for multi-message)
   Packet: msg_key(16) + AES-256-CTR(plaintext)
   x: outgoing signaling encrypt=128, incoming encrypt=136;
      decrypt uses the peer's x. */

export const SIG_TYPE_CUSTOM = 127
export const SIG_TYPE_ACK = 255
export const SIG_TYPE_EMPTY = 254
const SEQ_SINGLE = 0x80000000
const SEQ_ACK = 0x40000000

export interface SigMessage { seq: number; type: number; body: Uint8Array }

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) { out.set(p, off); off += p.length }
  return out
}

async function aesKeyIv(key: Uint8Array, msgKey: Uint8Array, x: number) {
  const a = await sha256(concat([msgKey, key.slice(x, x + 36)]))
  const b = await sha256(concat([key.slice(40 + x, 76 + x), msgKey]))
  const aesKey = concat([a.slice(0, 8), b.slice(8, 24), a.slice(24, 32)])
  const aesIv = concat([b.slice(0, 4), a.slice(8, 16), b.slice(24, 28)])
  return { aesKey, aesIv }
}

async function aesCtr(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-CTR', false, ['encrypt', 'decrypt'])
  const out = await crypto.subtle.encrypt(
    { name: 'AES-CTR', counter: iv as BufferSource, length: 128 }, cryptoKey, data as BufferSource)
  return new Uint8Array(out)
}

export function frameMessage(seq: number, type: number, body: Uint8Array, requiresAck = true): Uint8Array {
  const out = new Uint8Array(9 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, (seq | (requiresAck ? SEQ_ACK : 0)) >>> 0, false)
  out[4] = type
  view.setUint32(5, body.length, false)
  out.set(body, 9)
  return out
}

export function parseFramed(plain: Uint8Array): SigMessage[] {
  const messages: SigMessage[] = []
  let off = 0
  while (off + 9 <= plain.length) {
    const view = new DataView(plain.buffer, plain.byteOffset + off, 9)
    const rawSeq = view.getUint32(0, false)
    const type = plain[off + 4]
    const len = view.getUint32(5, false)
    if (off + 9 + len > plain.length) break
    messages.push({
      seq: rawSeq & ~(SEQ_SINGLE | SEQ_ACK),
      type,
      body: plain.slice(off + 9, off + 9 + len),
    })
    off += 9 + len
    if (rawSeq & SEQ_SINGLE) break
  }
  return messages
}

export async function encryptSignaling(
  authKey: Uint8Array, outgoing: boolean, seq: number, json: string,
): Promise<Uint8Array> {
  const x = outgoing ? 128 : 136
  const body = new TextEncoder().encode(json)
  const framed = frameMessage(seq, SIG_TYPE_CUSTOM, body)
  // Single-message packet: set single bit on the only message.
  const view = new DataView(framed.buffer)
  view.setUint32(0, (view.getUint32(0, false) | SEQ_SINGLE) >>> 0, false)
  const msgKeyLarge = await sha256(concat([authKey.slice(88 + x, 120 + x), framed]))
  const msgKey = msgKeyLarge.slice(8, 24)
  const { aesKey, aesIv } = await aesKeyIv(authKey, msgKey, x)
  const encrypted = await aesCtr(aesKey, aesIv, framed)
  return concat([msgKey, encrypted])
}

/** Returns null on any verification failure (packet must be discarded). */
export async function decryptSignaling(
  authKey: Uint8Array, outgoing: boolean, packet: Uint8Array,
): Promise<SigMessage[] | null> {
  if (packet.length < 16 + 9 || packet.length > 16 * 1024 + 16) return null
  const x = outgoing ? 136 : 128 // peer's encrypt x
  const msgKey = packet.slice(0, 16)
  const { aesKey, aesIv } = await aesKeyIv(authKey, msgKey, x)
  const plain = await aesCtr(aesKey, aesIv, packet.slice(16))
  const msgKeyLarge = await sha256(concat([authKey.slice(88 + x, 120 + x), plain]))
  if (!bytesEqual(msgKeyLarge.slice(8, 24), msgKey)) return null
  return parseFramed(plain)
}

/** Replay window: accept seq > max-64 and not seen before. */
export class SeqWindow {
  private max = 0
  private seen = new Set<number>()
  accept(seq: number): boolean {
    if (seq <= 0 || seq <= this.max - 64 || this.seen.has(seq)) return false
    this.seen.add(seq)
    if (seq > this.max) {
      this.max = seq
      for (const s of this.seen) if (s <= this.max - 64) this.seen.delete(s)
    }
    return true
  }
}

/* ---------- tgcalls v2 JSON messages ---------- */

export interface PayloadType {
  id: number; name: string; clockrate: number; channels?: number
  feedbackTypes?: { type: string; subtype: string }[]
  parameters?: Record<string, string>
}
export interface MediaContent {
  type: 'audio' | 'video'; ssrc: string
  ssrcGroups?: { semantics: string; ssrcs: string[] }[]
  payloadTypes?: PayloadType[]
  rtpExtensions?: { id: number; uri: string }[]
}
export interface InitialSetup {
  '@type': 'InitialSetup'; ufrag: string; pwd: string; renomination?: boolean
  fingerprints: { hash: string; setup: string; fingerprint: string }[]
}
export type SigJson =
  | InitialSetup
  | { '@type': 'NegotiateChannels'; exchangeId: string; contents: MediaContent[] }
  | { '@type': 'Candidates'; candidates: { sdpString: string }[] }
  | { '@type': 'MediaState'; muted: boolean; lowBattery: boolean; videoState: string; videoRotation: number; screencastState: string }

export function parseSigJson(body: Uint8Array): SigJson | null {
  try {
    const obj = JSON.parse(new TextDecoder().decode(body)) as SigJson
    if (!obj || typeof obj !== 'object' || !('@type' in obj)) return null
    /* Shape-check before the engine touches it: a malformed (or
       hostile) packet used to throw inside handlePacket and wedge
       the call in "connecting" forever. Unknown types pass through
       and are ignored by the engine. */
    switch (obj['@type']) {
      case 'InitialSetup':
        if (typeof obj.ufrag !== 'string' || !obj.ufrag
          || typeof obj.pwd !== 'string' || !obj.pwd
          || !Array.isArray(obj.fingerprints) || obj.fingerprints.length === 0
          || !obj.fingerprints.every((f) => f && typeof f.hash === 'string'
            && typeof f.fingerprint === 'string' && typeof f.setup === 'string'))
          return null
        break
      case 'NegotiateChannels':
        if (!Array.isArray(obj.contents) || obj.contents.length === 0
          || !obj.contents.every((c) => c
            && (c.type === 'audio' || c.type === 'video')
            && typeof c.ssrc === 'string'
            && (c.payloadTypes === undefined || (Array.isArray(c.payloadTypes)
              && c.payloadTypes.every((pt) => pt && typeof pt.id === 'number'
                && typeof pt.name === 'string' && typeof pt.clockrate === 'number')))
            && (c.ssrcGroups === undefined || Array.isArray(c.ssrcGroups))
            && (c.rtpExtensions === undefined || Array.isArray(c.rtpExtensions))))
          return null
        break
      case 'Candidates':
        if (!Array.isArray(obj.candidates)
          || !obj.candidates.every((c) => c && typeof c.sdpString === 'string'))
          return null
        break
      case 'MediaState':
        if (typeof obj.muted !== 'boolean') return null
        break
    }
    return obj
  } catch { return null }
}

/* ---------- SDP -> signaling ---------- */

export interface LocalSdpInfo {
  ufrag: string; pwd: string; fingerprintHash: string; fingerprint: string
  contents: MediaContent[]
}

export function parseLocalSdp(sdp: string): LocalSdpInfo | null {
  const ufrag = /a=ice-ufrag:(\S+)/.exec(sdp)?.[1]
  const pwd = /a=ice-pwd:(\S+)/.exec(sdp)?.[1]
  const fp = /a=fingerprint:(\S+) (\S+)/.exec(sdp)
  if (!ufrag || !pwd || !fp) return null
  const contents: MediaContent[] = []
  for (const section of sdp.split(/^m=/m).slice(1)) {
    const kind = section.startsWith('audio') ? 'audio' : section.startsWith('video') ? 'video' : null
    if (!kind) continue
    const ssrc = /a=ssrc:(\d+)/.exec(section)?.[1]
    if (!ssrc) continue
    const payloadTypes: PayloadType[] = []
    for (const m of section.matchAll(/a=rtpmap:(\d+) ([^/\s]+)\/(\d+)(?:\/(\d+))?/g)) {
      const id = Number(m[1])
      const feedbackTypes = [...section.matchAll(new RegExp(`a=rtcp-fb:${id} (\\S+)(?: (\\S+))?`, 'g'))]
        .map((f) => ({ type: f[1], subtype: f[2] ?? '' }))
      const fmtp = new RegExp(`a=fmtp:${id} (.+)`).exec(section)?.[1]?.trim()
      const parameters: Record<string, string> = {}
      if (fmtp) for (const kv of fmtp.split(';')) {
        const [k, v] = kv.split('=').map((s) => s.trim())
        if (k) parameters[k] = v ?? ''
      }
      payloadTypes.push({
        id, name: m[2], clockrate: Number(m[3]),
        channels: m[4] ? Number(m[4]) : undefined,
        feedbackTypes: feedbackTypes.length ? feedbackTypes : undefined,
        parameters: Object.keys(parameters).length ? parameters : undefined,
      })
    }
    const ssrcGroups = [...section.matchAll(/a=ssrc-group:(\S+) ([\d ]+)/g)]
      .map((g) => ({ semantics: g[1], ssrcs: g[2].trim().split(/\s+/) }))
    const rtpExtensions = [...section.matchAll(/a=extmap:(\d+)(?:\/\S+)? (\S+)/g)]
      .map((e) => ({ id: Number(e[1]), uri: e[2] }))
    contents.push({
      type: kind, ssrc, payloadTypes,
      ssrcGroups: ssrcGroups.length ? ssrcGroups : undefined,
      rtpExtensions,
    })
  }
  return { ufrag, pwd, fingerprintHash: fp[1], fingerprint: fp[2], contents }
}

export function initialSetupJson(info: LocalSdpInfo, outgoing: boolean): string {
  const msg: InitialSetup = {
    '@type': 'InitialSetup', ufrag: info.ufrag, pwd: info.pwd, renomination: true,
    fingerprints: [{
      hash: info.fingerprintHash,
      setup: outgoing ? 'active' : 'passive',
      fingerprint: info.fingerprint,
    }],
  }
  return JSON.stringify(msg)
}

export function negotiateJson(exchangeId: number, contents: MediaContent[]): string {
  return JSON.stringify({ '@type': 'NegotiateChannels', exchangeId: String(exchangeId >>> 0), contents })
}

export function candidatesJson(sdpStrings: string[]): string {
  return JSON.stringify({ '@type': 'Candidates', candidates: sdpStrings.map((sdpString) => ({ sdpString })) })
}

export function mediaStateJson(muted: boolean, videoActive: boolean): string {
  return JSON.stringify({
    '@type': 'MediaState', muted, lowBattery: false,
    videoState: videoActive ? 'active' : 'inactive',
    videoRotation: 0, screencastState: 'inactive',
  })
}

/* ---------- signaling -> remote SDP (answer to our offer) ---------- */

/** Build a JSEP answer SDP from the peer's InitialSetup + their
    outgoing contents. m-line order must match our offer's audio/video
    sections; kinds we offered but peer lacks become port 0. */
export function buildRemoteAnswerSdp(
  setup: InitialSetup, remoteContents: MediaContent[], offeredKinds: ('audio' | 'video')[],
): string {
  const fp = setup.fingerprints[0]
  const lines = [
    'v=0', 'o=- 0 0 IN IP4 127.0.0.1', 's=-', 't=0 0',
    `a=group:BUNDLE ${offeredKinds.map((_, i) => i).join(' ')}`,
    'a=msid-semantic: WMS *',
  ]
  offeredKinds.forEach((kind, mid) => {
    const content = remoteContents.find((c) => c.type === kind)
    const pts = content?.payloadTypes ?? []
    if (!content || pts.length === 0) {
      lines.push(`m=${kind} 0 UDP/TLS/RTP/SAVPF 0`, 'c=IN IP4 0.0.0.0', `a=mid:${mid}`)
      return
    }
    lines.push(`m=${kind} 9 UDP/TLS/RTP/SAVPF ${pts.map((p) => p.id).join(' ')}`)
    lines.push('c=IN IP4 0.0.0.0')
    lines.push(`a=ice-ufrag:${setup.ufrag}`, `a=ice-pwd:${setup.pwd}`)
    lines.push('a=ice-options:trickle renomination')
    if (fp) lines.push(`a=fingerprint:${fp.hash} ${fp.fingerprint}`, `a=setup:${fp.setup}`)
    lines.push(`a=mid:${mid}`, 'a=sendrecv', 'a=rtcp-mux', 'a=rtcp-rsize')
    for (const ext of content.rtpExtensions ?? [])
      lines.push(`a=extmap:${ext.id} ${ext.uri}`)
    for (const pt of pts) {
      lines.push(`a=rtpmap:${pt.id} ${pt.name}/${pt.clockrate}${pt.channels ? `/${pt.channels}` : ''}`)
      for (const fb of pt.feedbackTypes ?? [])
        lines.push(`a=rtcp-fb:${pt.id} ${fb.type}${fb.subtype ? ` ${fb.subtype}` : ''}`)
      const params = Object.entries(pt.parameters ?? {})
      if (params.length)
        lines.push(`a=fmtp:${pt.id} ${params.map(([k, v]) => (v ? `${k}=${v}` : k)).join(';')}`)
    }
    lines.push(`a=ssrc:${content.ssrc} cname:tgcalls`)
    lines.push(`a=ssrc:${content.ssrc} msid:- ${kind}`)
    for (const group of content.ssrcGroups ?? []) {
      lines.push(`a=ssrc-group:${group.semantics} ${group.ssrcs.join(' ')}`)
      for (const s of group.ssrcs) if (s !== content.ssrc)
        lines.push(`a=ssrc:${s} cname:tgcalls`, `a=ssrc:${s} msid:- ${kind}`)
    }
  })
  return lines.join('\r\n') + '\r\n'
}

/* ---------- ICE servers from phoneCall connections ---------- */

export interface CallConnection {
  _: string; ip?: string; ipv6?: string; port?: number
  username?: string; password?: string; turn?: boolean; stun?: boolean
}

export function iceServersFromConnections(connections: CallConnection[] | undefined): RTCIceServer[] {
  const servers: RTCIceServer[] = []
  for (const c of connections ?? []) {
    /* A TURN entry without credentials (or a bogus port/host) makes
       the RTCPeerConnection constructor throw and kills the whole
       call; drop unusable entries instead. */
    if (c._ !== 'phoneConnectionWebrtc' || !c.port
      || !Number.isInteger(c.port) || c.port < 1 || c.port > 65535) continue
    const host = c.ip || c.ipv6
    if (!host || !/^[0-9a-fA-F.:]+$/.test(host)) continue
    if (c.turn && (!c.username || !c.password)) continue
    const bracketed = host.includes(':') ? `[${host}]` : host
    if (c.turn) servers.push({
      urls: [`turn:${bracketed}:${c.port}?transport=udp`, `turn:${bracketed}:${c.port}?transport=tcp`],
      username: c.username, credential: c.password,
    })
    else if (c.stun) servers.push({ urls: `stun:${bracketed}:${c.port}` })
  }
  return servers
}

export function formatCallDuration(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`
}
