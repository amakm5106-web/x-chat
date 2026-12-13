/* Remux a WebM/Opus recording (Chrome/Android MediaRecorder) into an
 * Ogg/Opus file, which is the container Telegram voice notes use.
 * The Opus packets themselves are copied untouched — no re-encoding,
 * no extra dependencies. Returns null when the input is not WebM/Opus
 * (e.g. Safari records MP4/AAC), so the caller can fall back. */

const MASTER = new Set([
  0x1a45dfa3, // EBML
  0x18538067, // Segment
  0x1654ae6b, // Tracks
  0xae, // TrackEntry
  0x1f43b675, // Cluster
  0xa0, // BlockGroup
])

interface EbmlElement {
  id: number
  start: number // payload start
  end: number // payload end (exclusive)
  next: number // offset after this element
}

function readVint(buf: Uint8Array, pos: number, keepMarker: boolean): { value: number; length: number } | null {
  if (pos >= buf.length) return null
  const first = buf[pos]
  if (first === 0) return null
  let length = 1
  let mask = 0x80
  while (!(first & mask)) {
    length += 1
    mask >>= 1
    if (length > 8) return null
  }
  if (pos + length > buf.length) return null
  let value = keepMarker ? first : first & (mask - 1)
  for (let i = 1; i < length; i++) value = value * 256 + buf[pos + i]
  return { value, length }
}

function readElement(buf: Uint8Array, pos: number, limit: number): EbmlElement | null {
  const id = readVint(buf, pos, true)
  if (!id) return null
  const size = readVint(buf, pos + id.length, false)
  if (!size) return null
  const start = pos + id.length + size.length
  // Unknown size (all data bits set) — treat as extending to the limit.
  const unknown = size.value === Math.pow(2, 7 * size.length) - 1
  const end = unknown ? limit : Math.min(start + size.value, limit)
  return { id: id.value, start, end, next: end }
}

/* Opus frame duration in 48 kHz samples, from the TOC byte (RFC 6716 §3.1). */
function opusFrameSamples(toc: number): number {
  const config = toc >> 3
  let frameMs: number
  if (config < 12) frameMs = [10, 20, 40, 60][config % 4] // SILK
  else if (config < 16) frameMs = [10, 20][config % 2] // Hybrid
  else frameMs = [2.5, 5, 10, 20][config % 4] // CELT
  const code = toc & 0x03
  return Math.round(frameMs * 48) * (code === 3 ? 0 : 1) // code 3 handled by caller
}

function opusPacketSamples(packet: Uint8Array): number {
  if (packet.length === 0) return 0
  const toc = packet[0]
  const code = toc & 0x03
  if (code === 0) return opusFrameSamples(toc)
  if (code === 1 || code === 2) return opusFrameSamples(toc) * 2
  // code 3: frame count in next byte (low 6 bits)
  if (packet.length < 2) return 0
  const frames = packet[1] & 0x3f
  const config = toc >> 3
  let frameMs: number
  if (config < 12) frameMs = [10, 20, 40, 60][config % 4]
  else if (config < 16) frameMs = [10, 20][config % 2]
  else frameMs = [2.5, 5, 10, 20][config % 4]
  return Math.round(frameMs * 48) * frames
}

/* Split a (Simple)Block payload into Opus packets, handling lacing. */
function blockPackets(buf: Uint8Array, start: number, end: number): Uint8Array[] {
  const track = readVint(buf, start, false)
  if (!track) return []
  let pos = start + track.length + 2 // timecode int16
  if (pos >= end) return []
  const flags = buf[pos]
  pos += 1
  const lacing = (flags >> 1) & 0x03
  if (lacing === 0) return [buf.slice(pos, end)]
  if (pos >= end) return []
  const count = buf[pos] + 1
  pos += 1
  const sizes: number[] = []
  if (lacing === 1) {
    // Xiph lacing
    for (let i = 0; i < count - 1; i++) {
      let size = 0
      while (pos < end) {
        size += buf[pos]
        const done = buf[pos] < 255
        pos += 1
        if (done) break
      }
      sizes.push(size)
    }
  } else if (lacing === 2) {
    // Fixed-size lacing
    const each = Math.floor((end - pos) / count)
    for (let i = 0; i < count - 1; i++) sizes.push(each)
  } else {
    // EBML lacing: first size unsigned vint, rest signed vint deltas
    const first = readVint(buf, pos, false)
    if (!first) return []
    pos += first.length
    sizes.push(first.value)
    let prev = first.value
    for (let i = 1; i < count - 1; i++) {
      const raw = readVint(buf, pos, false)
      if (!raw) return []
      pos += raw.length
      const bias = Math.pow(2, 7 * raw.length - 1) - 1
      const size = prev + (raw.value - bias)
      sizes.push(size)
      prev = size
    }
  }
  const packets: Uint8Array[] = []
  for (const size of sizes) {
    packets.push(buf.slice(pos, pos + size))
    pos += size
  }
  packets.push(buf.slice(pos, end))
  return packets.filter((p) => p.length > 0)
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let r = i << 24
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
    table[i] = r >>> 0
  }
  return table
})()

function oggPage(packets: Uint8Array[], granule: number, serial: number, seq: number, headerType: number): Uint8Array {
  const segments: number[] = []
  let bodyLen = 0
  for (const p of packets) {
    let remaining = p.length
    while (remaining >= 255) {
      segments.push(255)
      remaining -= 255
    }
    segments.push(remaining)
    bodyLen += p.length
  }
  const page = new Uint8Array(27 + segments.length + bodyLen)
  const view = new DataView(page.buffer)
  page.set([0x4f, 0x67, 0x67, 0x53], 0) // "OggS"
  page[4] = 0
  page[5] = headerType
  view.setBigUint64(6, BigInt(granule), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, seq, true)
  page[26] = segments.length
  page.set(segments, 27)
  let offset = 27 + segments.length
  for (const p of packets) {
    page.set(p, offset)
    offset += p.length
  }
  let crc = 0
  for (let i = 0; i < page.length; i++) {
    crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ page[i]) & 0xff]) >>> 0
  }
  view.setUint32(22, crc, true)
  return page
}

export interface OggOpusResult {
  blob: Blob
  /** Duration in seconds derived from Opus granule positions. */
  duration: number
}

/** Convert WebM/Opus bytes to an Ogg/Opus Blob, or null if not WebM/Opus. */
export function webmOpusToOgg(input: Uint8Array): OggOpusResult | null {
  let opusHead: Uint8Array | null = null
  let isOpus = false
  const packets: Uint8Array[] = []

  const walk = (start: number, end: number, depth: number) => {
    let pos = start
    while (pos < end) {
      const el = readElement(input, pos, end)
      if (!el || el.next <= pos) break
      if (MASTER.has(el.id) && depth < 8) {
        walk(el.start, el.end, depth + 1)
      } else if (el.id === 0x86) {
        // CodecID
        const codec = new TextDecoder().decode(input.slice(el.start, el.end))
        if (codec === 'A_OPUS') isOpus = true
      } else if (el.id === 0x63a2) {
        // CodecPrivate — for Opus this is the OpusHead packet
        const priv = input.slice(el.start, el.end)
        if (priv.length >= 19 && new TextDecoder().decode(priv.slice(0, 8)) === 'OpusHead') opusHead = priv
      } else if (el.id === 0xa3 || el.id === 0xa1) {
        // SimpleBlock / Block
        packets.push(...blockPackets(input, el.start, el.end))
      }
      pos = el.next
    }
  }
  walk(0, input.length, 0)

  if (!isOpus || !opusHead || packets.length === 0) return null
  const head: Uint8Array = opusHead
  const preSkip = head[10] | (head[11] << 8)

  const vendor = new TextEncoder().encode('X Chat')
  const tags = new Uint8Array(8 + 4 + vendor.length + 4)
  tags.set(new TextEncoder().encode('OpusTags'), 0)
  new DataView(tags.buffer).setUint32(8, vendor.length, true)
  tags.set(vendor, 12)

  const serial = Math.floor(Math.random() * 0xffffffff)
  const pages: Uint8Array[] = []
  let seq = 0
  pages.push(oggPage([head], 0, serial, seq++, 0x02)) // BOS
  pages.push(oggPage([tags], 0, serial, seq++, 0x00))

  let granule = 0
  const GROUP = 25 // ~0.5s of 20ms frames per page
  for (let i = 0; i < packets.length; i += GROUP) {
    const group = packets.slice(i, i + GROUP)
    for (const p of group) granule += opusPacketSamples(p)
    const isLast = i + GROUP >= packets.length
    pages.push(oggPage(group, Math.max(0, granule - preSkip), serial, seq++, isLast ? 0x04 : 0x00))
  }

  const duration = Math.max(0, (granule - preSkip) / 48000)
  return { blob: new Blob(pages as BlobPart[], { type: 'audio/ogg' }), duration }
}
