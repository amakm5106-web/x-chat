/* Telegram call media engine: RTCPeerConnection driven by tgcalls v2
   JSON signaling over the encrypted MTProto signaling channel.
   Connected is reported only on real ICE/DTLS connectionState. */
import {
  SeqWindow, buildRemoteAnswerSdp, candidatesJson, decryptSignaling,
  encryptSignaling, iceServersFromConnections, initialSetupJson,
  mediaStateJson, negotiateJson, parseLocalSdp, parseSigJson,
  SIG_TYPE_ACK, SIG_TYPE_CUSTOM, SIG_TYPE_EMPTY,
  type CallConnection, type InitialSetup, type MediaContent,
} from './callmedia.ts'

export interface CallEngineEvents {
  sendSignaling: (data: Uint8Array) => Promise<void>
  onConnected: () => void
  onFailed: (reason: string) => void
  onRemoteStream: (stream: MediaStream) => void
  onRemoteMediaState: (muted: boolean, videoActive: boolean) => void
}

export interface CallEngineOptions {
  /** ICE restarts before giving up (default 3). */
  maxRestarts?: number
  /** How long ICE may stay "disconnected" before a restart. */
  disconnectGraceMs?: number
  /** After a restart, how long to wait for reconnection before
      the next restart / failure. */
  restartWatchdogMs?: number
  /** Ignore repeat failure events this soon after a restart; the
      watchdog owns the next attempt. */
  restartCooldownMs?: number
}

const MAX_PENDING_CANDIDATES = 100

function randomExchangeId(): number {
  const buf = new Uint32Array(1)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf)
  else buf[0] = (Math.random() * 0xffffffff) >>> 0
  return buf[0] >>> 0
}

export class CallEngine {
  private pc: RTCPeerConnection | null = null
  private seq = 0
  private window = new SeqWindow()
  private exchangeId = randomExchangeId()
  private remoteSetup: InitialSetup | null = null
  private remoteContents: MediaContent[] | null = null
  private remoteApplied = false
  private appliedUfrag: string | null = null
  private pendingCandidates: string[] = []
  private offeredKinds: ('audio' | 'video')[] = ['audio', 'video']
  private closed = false
  private started = false // initial offer sent; packets queue until then
  private startCalled = false
  private preStartPackets: Uint8Array[] = []
  private pendingRestart = false
  private failed = false
  private packetChain: Promise<void> = Promise.resolve()
  private cameraChain: Promise<unknown> = Promise.resolve()
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null
  private restartAttempts = 0
  private restarting = false
  private lastRestartAt = 0
  private readonly maxRestarts: number
  private readonly disconnectGraceMs: number
  private readonly restartWatchdogMs: number
  private readonly restartCooldownMs: number
  localStream: MediaStream | null = null
  remoteStream = new MediaStream()
  muted = false
  cameraOn = false

  private authKey: Uint8Array
  private outgoing: boolean
  private events: CallEngineEvents

  constructor(
    authKey: Uint8Array,
    outgoing: boolean,
    events: CallEngineEvents,
    opts: CallEngineOptions = {},
  ) {
    this.authKey = authKey
    this.outgoing = outgoing
    this.events = events
    this.maxRestarts = opts.maxRestarts ?? 3
    this.disconnectGraceMs = opts.disconnectGraceMs ?? 3000
    this.restartWatchdogMs = opts.restartWatchdogMs ?? 12000
    this.restartCooldownMs = opts.restartCooldownMs ?? 5000
  }

  async start(localStream: MediaStream, connections: CallConnection[] | undefined): Promise<void> {
    if (this.closed || this.startCalled) return
    this.startCalled = true
    this.localStream = localStream
    const pc = new RTCPeerConnection({
      iceServers: iceServersFromConnections(connections),
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    })
    this.pc = pc
    const audioTrack = localStream.getAudioTracks()[0]
    const videoTrack = localStream.getVideoTracks()[0]
    this.cameraOn = !!videoTrack
    /* The track is the source of truth: a mute tapped while the
       engine was still starting toggled the track before we existed,
       and our MediaState must agree with what the peer hears. */
    if (audioTrack) this.muted = !audioTrack.enabled
    pc.addTransceiver(audioTrack ?? 'audio', { direction: 'sendrecv', streams: [localStream] })
    pc.addTransceiver(videoTrack ?? 'video', { direction: 'sendrecv', streams: [localStream] })
    pc.ontrack = (e) => {
      if (this.closed) return
      for (const track of e.streams[0]?.getTracks() ?? [e.track]) {
        if (!this.remoteStream.getTracks().includes(track)) this.remoteStream.addTrack(track)
        track.onended = () => {
          this.remoteStream.removeTrack(track)
          if (!this.closed) this.events.onRemoteStream(this.remoteStream)
        }
      }
      this.events.onRemoteStream(this.remoteStream)
    }
    pc.onicecandidate = (e) => {
      if (!this.closed && e.candidate?.candidate)
        void this.send(candidatesJson([e.candidate.candidate]))
    }
    pc.oniceconnectionstatechange = () => {
      if (this.closed) return
      if (pc.iceConnectionState === 'disconnected') this.scheduleDisconnectRestart()
      else if (pc.iceConnectionState === 'failed') void this.attemptRestart()
      else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        /* A restart that worked may never produce a fresh
           connectionState "connected" event (it stayed connected);
           without this reset, repeated successful peer restarts
           over a long call would exhaust the restart budget. */
        this.restartAttempts = 0
        this.lastRestartAt = 0
        this.clearTimer('disconnect')
        this.clearTimer('watchdog')
      }
    }
    pc.onconnectionstatechange = () => {
      if (this.closed) return
      if (pc.connectionState === 'connected') {
        this.restartAttempts = 0
        this.lastRestartAt = 0
        this.clearTimer('disconnect')
        this.clearTimer('watchdog')
        this.events.onConnected()
      } else if (pc.connectionState === 'failed') {
        /* Not an instant death sentence: an ICE restart may still
           recover it. attemptRestart reports failure only once the
           restart budget is exhausted — previously a failure while
           "connecting" killed the call before any restart, and a
           failure after "connected" was ignored forever. */
        void this.attemptRestart()
      }
    }
    try {
      const offer = await pc.createOffer()
      if (this.closed) return
      await pc.setLocalDescription(offer)
      if (this.closed) return
      const info = parseLocalSdp(pc.localDescription?.sdp ?? '')
      if (!info) throw new Error('local SDP parse failed')
      await this.send(initialSetupJson(info, this.outgoing))
      await this.send(negotiateJson(this.exchangeId, info.contents))
      await this.send(mediaStateJson(this.muted, this.cameraOn))
      /* Signaling that arrived while our offer was being built was
         queued, not applied to a half-built PC (it used to be stored
         and then never applied, wedging the call in "connecting").
         Drain it in packet order before returning. */
      const drain = this.packetChain.then(async () => {
        this.started = true
        while (this.preStartPackets.length && !this.closed) {
          const queued = this.preStartPackets
          this.preStartPackets = []
          for (const packet of queued) await this.processPacket(packet)
        }
      })
      this.packetChain = drain.catch(() => {})
      await drain
      if (this.pendingRestart && !this.closed) {
        this.pendingRestart = false
        void this.attemptRestart()
      }
    } catch (err) {
      this.close()
      throw err
    }
  }

  private clearTimer(which: 'disconnect' | 'watchdog'): void {
    if (which === 'disconnect' && this.disconnectTimer) {
      clearTimeout(this.disconnectTimer)
      this.disconnectTimer = null
    }
    if (which === 'watchdog' && this.watchdogTimer) {
      clearTimeout(this.watchdogTimer)
      this.watchdogTimer = null
    }
  }

  private scheduleDisconnectRestart(): void {
    if (this.disconnectTimer || this.closed) return
    this.disconnectTimer = setTimeout(() => {
      this.disconnectTimer = null
      if (!this.closed && this.pc?.iceConnectionState === 'disconnected')
        void this.attemptRestart()
    }, this.disconnectGraceMs)
  }

  private failOnce(reason: string): void {
    if (this.closed || this.failed) return
    this.failed = true
    this.clearTimer('disconnect')
    this.clearTimer('watchdog')
    this.events.onFailed(reason)
    this.close()
  }

  private async send(json: string): Promise<void> {
    if (this.closed) return
    this.seq += 1
    const packet = await encryptSignaling(this.authKey, this.outgoing, this.seq, json)
    if (this.closed) return
    await this.events.sendSignaling(packet).catch(() => {})
  }

  /** Packets are processed one at a time: concurrent decrypt/apply
      used to race setRemoteDescription and fail the call. */
  handlePacket(packet: Uint8Array): Promise<void> {
    const run = this.packetChain.then(() => this.processPacket(packet))
    this.packetChain = run.catch(() => {})
    return run
  }

  private async processPacket(packet: Uint8Array): Promise<void> {
    if (this.closed) return
    if (!this.started) {
      if (this.preStartPackets.length < MAX_PENDING_CANDIDATES)
        this.preStartPackets.push(packet)
      return
    }
    const messages = await decryptSignaling(this.authKey, this.outgoing, packet)
    if (!messages || this.closed) return
    for (const msg of messages) {
      if (this.closed) return
      if (!this.window.accept(msg.seq)) continue
      if (msg.type === SIG_TYPE_ACK || msg.type === SIG_TYPE_EMPTY) continue
      if (msg.type !== SIG_TYPE_CUSTOM) continue
      const json = parseSigJson(msg.body)
      if (!json) continue
      if (json['@type'] === 'InitialSetup') {
        const isNewUfrag = this.appliedUfrag !== null && json.ufrag !== this.appliedUfrag
        this.remoteSetup = json
        if (isNewUfrag) {
          /* Peer restarted ICE: their old candidates/answer are
             stale. We need a fresh local offer before the new
             answer can be applied (signalingState is stable). */
          this.remoteApplied = false
          this.pendingCandidates = []
          await this.attemptRestart(true)
        } else {
          await this.maybeApplyRemote()
        }
      } else if (json['@type'] === 'NegotiateChannels') {
        if (Number(json.exchangeId) === this.exchangeId) continue // answer to our offer
        this.remoteContents = json.contents
        // Accept their channels: echo contents with their exchangeId.
        await this.send(negotiateJson(Number(json.exchangeId), json.contents))
        await this.maybeApplyRemote()
      } else if (json['@type'] === 'Candidates') {
        for (const c of json.candidates.slice(0, MAX_PENDING_CANDIDATES)) {
          if (this.remoteApplied) await this.addCandidate(c.sdpString)
          else if (this.pendingCandidates.length < MAX_PENDING_CANDIDATES)
            this.pendingCandidates.push(c.sdpString)
        }
      } else if (json['@type'] === 'MediaState') {
        this.events.onRemoteMediaState(!!json.muted, json.videoState === 'active')
      }
    }
  }

  private async addCandidate(sdpString: string): Promise<void> {
    try {
      await this.pc?.addIceCandidate({ candidate: sdpString, sdpMid: '0', sdpMLineIndex: 0 })
    } catch { /* stale/duplicate candidate */ }
  }

  private async maybeApplyRemote(): Promise<void> {
    if (!this.pc || this.closed || this.remoteApplied || !this.remoteSetup || !this.remoteContents) return
    try {
      const sdp = buildRemoteAnswerSdp(this.remoteSetup, this.remoteContents, this.offeredKinds)
      await this.pc.setRemoteDescription({ type: 'answer', sdp })
      if (this.closed) return
      this.remoteApplied = true
      this.appliedUfrag = this.remoteSetup.ufrag
      const pending = this.pendingCandidates
      this.pendingCandidates = []
      for (const c of pending) await this.addCandidate(c)
    } catch (err) {
      if (!this.closed)
        this.failOnce(`Remote media description လက်မခံနိုင်ဘူး: ${String((err as Error)?.message ?? err)}`)
    }
  }

  /** One bounded ICE restart. `peerRestarted` means a fresh remote
      InitialSetup is already stored and must be applied after our
      new offer; otherwise the stored setup is the stale one and is
      dropped so we wait for the peer's new ufrag instead of
      re-applying the old answer (which wedged every restart). */
  private async attemptRestart(peerRestarted = false): Promise<void> {
    const pc = this.pc
    if (!pc || this.closed || this.failed || this.restarting) return
    if (!this.started) { this.pendingRestart = true; return }
    const now = Date.now()
    if (!peerRestarted && this.lastRestartAt
      && now - this.lastRestartAt < this.restartCooldownMs) return
    if (this.restartAttempts >= this.maxRestarts) {
      this.failOnce('အသံ/ရုပ် ချိတ်ဆက်မှု မအောင်ဘူး (network/NAT ပြဿနာ ဖြစ်နိုင်တယ်)။')
      return
    }
    this.restarting = true
    this.restartAttempts += 1
    this.lastRestartAt = now
    this.clearTimer('disconnect')
    try {
      if (this.remoteSetup && this.remoteSetup.ufrag === this.appliedUfrag) {
        this.remoteSetup = null
        this.pendingCandidates = []
      }
      this.remoteApplied = false
      this.exchangeId = randomExchangeId()
      pc.restartIce()
      const offer = await pc.createOffer({ iceRestart: true })
      if (this.closed) return
      await pc.setLocalDescription(offer)
      if (this.closed) return
      const info = parseLocalSdp(pc.localDescription?.sdp ?? '')
      if (!info) return
      await this.send(initialSetupJson(info, this.outgoing))
      await this.send(negotiateJson(this.exchangeId, info.contents))
      await this.send(mediaStateJson(this.muted, this.cameraOn))
      await this.maybeApplyRemote()
    } catch { /* watchdog below retries / fails */ } finally {
      this.restarting = false
    }
    if (this.closed || this.failed) return
    this.clearTimer('watchdog')
    this.watchdogTimer = setTimeout(() => {
      this.watchdogTimer = null
      if (this.closed || this.failed) return
      const state = this.pc?.connectionState
      const ice = this.pc?.iceConnectionState
      if (state !== 'connected' && ice !== 'connected' && ice !== 'completed')
        void this.attemptRestart()
      else {
        this.restartAttempts = 0
        this.lastRestartAt = 0
      }
    }, this.restartWatchdogMs)
  }

  setMuted(muted: boolean): void {
    if (this.closed) return
    this.muted = muted
    for (const t of this.localStream?.getAudioTracks() ?? []) t.enabled = !muted
    if (this.started) void this.send(mediaStateJson(muted, this.cameraOn))
  }

  /** Serialized: double-taps / flip races used to interleave
      getUserMedia + replaceTrack and leak a live camera track. */
  setCamera(on: boolean, facingMode: 'user' | 'environment' = 'user'): Promise<boolean> {
    const run = this.cameraChain.then(() => this.doSetCamera(on, facingMode))
    this.cameraChain = run.catch(() => {})
    return run
  }

  private async doSetCamera(on: boolean, facingMode: 'user' | 'environment'): Promise<boolean> {
    const pc = this.pc
    if (!pc || this.closed) return false
    const sender = pc.getTransceivers()[1]?.sender
    if (!sender) return false
    if (!on) {
      await sender.replaceTrack(null).catch(() => {})
      if (this.closed) return false
      for (const t of this.localStream?.getVideoTracks() ?? []) {
        t.stop()
        this.localStream?.removeTrack(t)
      }
      this.cameraOn = false
    } else {
      if (!navigator.mediaDevices?.getUserMedia) return false
      let track: MediaStreamTrack
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        track = stream.getVideoTracks()[0]
        if (!track) return false
      } catch { return false }
      /* Hung up while the permission prompt was up: the freshly
         granted camera must not stay live with no call. */
      if (this.closed) { track.stop(); return false }
      const oldTracks = this.localStream?.getVideoTracks() ?? []
      this.localStream?.addTrack(track)
      try {
        await sender.replaceTrack(track)
      } catch {
        track.stop()
        this.localStream?.removeTrack(track)
        return false
      }
      if (this.closed) { track.stop(); return false }
      for (const t of oldTracks) {
        t.stop()
        this.localStream?.removeTrack(t)
      }
      this.cameraOn = true
    }
    if (this.started) void this.send(mediaStateJson(this.muted, this.cameraOn))
    return true
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.clearTimer('disconnect')
    this.clearTimer('watchdog')
    if (this.pc) {
      this.pc.ontrack = null
      this.pc.onicecandidate = null
      this.pc.oniceconnectionstatechange = null
      this.pc.onconnectionstatechange = null
      this.pc.close()
      this.pc = null
    }
    for (const t of this.remoteStream.getTracks()) {
      t.onended = null
      t.stop()
      this.remoteStream.removeTrack(t)
    }
    for (const t of this.localStream?.getTracks() ?? []) t.stop()
    this.localStream = null
    this.pendingCandidates = []
    this.preStartPackets = []
    this.remoteSetup = null
    this.remoteContents = null
  }
}
