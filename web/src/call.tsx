/* Telegram 1-to-1 call: signaling + DH (Phase 1) + encrypted
   signaling channel and WebRTC media engine (Phase 2+3, callengine).
   Connected only on real ICE/DTLS connectionState — never faked. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CallEngine } from './callengine'
import { formatCallDuration, type CallConnection } from './callmedia'
import { tl, type Peer, type TgClient } from './telegram'
import { Avatar } from './avatar'
import { backStack } from './backnav'
import {
  CALL_PROTOCOL, bytesEqual, callErrorBurmese, callStatusBurmese, callTransition,
  dhKeyPair, dhSharedKey, discardReasonBurmese, fingerprintHex, incomingCallAction,
  isCallActive, isCallSetupPhase, keyFingerprintBits, sha1, sha256, validDhParams,
  type CallPhase, type DhParams,
} from './callcore'

type RawCall = tl.TypePhoneCall
type InputCall = { _: 'inputPhoneCall'; id: tl.Long; accessHash: tl.Long }
type DiscardReason =
  | 'phoneCallDiscardReasonHangup'
  | 'phoneCallDiscardReasonBusy'
  | 'phoneCallDiscardReasonMissed'

interface CallState {
  phase: CallPhase
  peer: Peer | null
  peerName: string
  video: boolean
  outgoing: boolean
  error: string | null
  endedText: string | null
  fingerprint: string | null
  muted: boolean
  cameraOn: boolean
  speaker: boolean
  remoteMuted: boolean
  remoteVideoActive: boolean
  connectedAt: number | null
  localStream: MediaStream | null
  remoteStream: MediaStream | null
}

const IDLE: CallState = {
  phase: 'idle', peer: null, peerName: '', video: false,
  outgoing: false, error: null, endedText: null, fingerprint: null,
  muted: false, cameraOn: false, speaker: false, remoteMuted: false,
  remoteVideoActive: true, connectedAt: null,
  localStream: null, remoteStream: null,
}

/** No setup stage (request/ring/accept/confirm/connect) may hang
    longer than this without progressing. */
const SETUP_TIMEOUT_MS = 60_000
const ENDED_LINGER_MS = 2600
const MAX_BUFFERED_SIGNALING = 100
const MAX_EARLY_UPDATES = 20

function longFromBits(like: tl.Long, low: number, high: number): tl.Long {
  const ctor = like.constructor as unknown as {
    fromBits: (low: number, high: number, unsigned?: boolean) => tl.Long
  }
  return ctor.fromBits(low, high, false)
}

function inputCallOf(call: { id: tl.Long; accessHash: tl.Long }): InputCall {
  return { _: 'inputPhoneCall', id: call.id, accessHash: call.accessHash }
}

/** DOMException name carries the useful part (NotAllowedError…). */
function errText(err: unknown): string {
  const e = err as { name?: string; message?: string } | null
  return [e?.name, e?.message ?? String(err)].filter(Boolean).join(' ')
}

export function useTelegramCall(opts: {
  getClient: () => TgClient | null
  meIdRef: React.RefObject<number | null>
  lockedRef: React.RefObject<boolean>
  /** Passcode lock state: while locked the overlay stays mounted
      (remote audio keeps playing, covered by the lock screen) but
      owns no Back layer. */
  locked: boolean
  setNotice: (s: string | null) => void
}) {
  const [state, setState] = useState<CallState>(IDLE)
  const stateRef = useRef(state)
  stateRef.current = state
  /* Session generation: bumped when a call is claimed and when it
     finishes/resets. Every async continuation captures its gen and
     bails if it no longer matches — hanging up during
     getUserMedia/requestCall/accept/confirm used to resurrect the
     call or leave mic/camera live with no call. */
  const sessionRef = useRef(0)
  const finishedGenRef = useRef(-1)
  const dhRef = useRef<DhParams | null>(null)
  const secretRef = useRef<bigint | null>(null)
  const publicRef = useRef<Uint8Array | null>(null)
  const gAHashRef = useRef<Uint8Array | null>(null)
  const callRef = useRef<InputCall | null>(null)
  const authKeyRef = useRef<Uint8Array | null>(null)
  const signalingRef = useRef<{ id: string; data: Uint8Array }[]>([])
  /** Accepted/discarded updates that beat the requestCall response
      (we do not know our call id yet) — replayed once we do. */
  const earlyUpdatesRef = useRef<RawCall[]>([])
  const setupTimerRef = useRef<number | null>(null)
  const endedTimerRef = useRef<number | null>(null)
  const busyGenRef = useRef<number | null>(null)
  const endingGenRef = useRef<number | null>(null)
  const engineRef = useRef<CallEngine | null>(null)
  const engineStartingGenRef = useRef<number | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const connectionsRef = useRef<CallConnection[] | undefined>(undefined)
  const connectionIdRef = useRef<tl.Long | null>(null)
  const connectedAtRef = useRef<number | null>(null)
  const facingRef = useRef<'user' | 'environment'>('user')
  const mutedRef = useRef(false)
  const speakerRef = useRef(false)
  const cameraBusyRef = useRef(false)
  const optsRef = useRef(opts)
  optsRef.current = opts

  const isCurrent = useCallback((gen: number) => sessionRef.current === gen, [])

  const patch = useCallback((p: Partial<CallState>) => {
    setState((prev) => ({ ...prev, ...p }))
  }, [])
  const move = useCallback((event: Parameters<typeof callTransition>[1], p: Partial<CallState> = {}) => {
    setState((prev) => ({ ...prev, ...p, phase: callTransition(prev.phase, event) }))
  }, [])

  const clearTimers = useCallback(() => {
    if (setupTimerRef.current) { clearTimeout(setupTimerRef.current); setupTimerRef.current = null }
    if (endedTimerRef.current) { clearTimeout(endedTimerRef.current); endedTimerRef.current = null }
  }, [])

  const clearSecrets = useCallback(() => {
    engineRef.current?.close()
    engineRef.current = null
    for (const t of localStreamRef.current?.getTracks() ?? []) t.stop()
    localStreamRef.current = null
    connectionsRef.current = undefined
    connectionIdRef.current = null
    connectedAtRef.current = null
    secretRef.current = null
    publicRef.current = null
    gAHashRef.current = null
    authKeyRef.current = null
    signalingRef.current = []
    earlyUpdatesRef.current = []
    mutedRef.current = false
    speakerRef.current = false
    cameraBusyRef.current = false
  }, [])

  const discardSpecific = useCallback(async (
    call: InputCall, reason: DiscardReason, video: boolean,
    duration = 0, connectionId: tl.Long | null = null,
  ) => {
    const client = optsRef.current.getClient()
    if (!client) return
    /* Bounded: a hung discard must not wedge hangup/logout. The
       request may still land server-side after we stop waiting. */
    await Promise.race([
      client.call({
        _: 'phone.discardCall',
        video: video || undefined,
        peer: call,
        duration,
        reason: { _: reason },
        connectionId: connectionId ?? longFromBits(call.id, 0, 0),
      } as never).catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 5000) }),
    ])
  }, [])

  const discard = useCallback(async (reason: DiscardReason) => {
    const call = callRef.current
    if (!call) return
    const duration = connectedAtRef.current
      ? Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000)) : 0
    await discardSpecific(call, reason, stateRef.current.video, duration, connectionIdRef.current)
  }, [discardSpecific])

  const finish = useCallback((
    endedText: string | null, error: string | null = null,
    opts: { discardReason?: DiscardReason } = {},
  ) => {
    const gen = sessionRef.current
    if (finishedGenRef.current === gen) return // first finish wins
    finishedGenRef.current = gen
    sessionRef.current += 1 // invalidate every in-flight continuation
    const timerGen = sessionRef.current
    if (opts.discardReason && callRef.current) void discard(opts.discardReason)
    clearTimers()
    clearSecrets()
    callRef.current = null
    busyGenRef.current = null
    endingGenRef.current = null
    setState((prev) => ({
      ...prev, phase: 'ended', endedText, error,
      /* Nothing media-shaped may linger on the ended card: the
         remote video used to cover it and the duration kept
         ticking behind the "ended" text. */
      localStream: null, remoteStream: null, connectedAt: null,
      cameraOn: false, muted: false, speaker: false,
      remoteMuted: false, remoteVideoActive: false,
    }))
    endedTimerRef.current = window.setTimeout(() => {
      endedTimerRef.current = null
      /* Only this finish's linger may clear the card — a new call
         that started and ended inside the window keeps its own. */
      if (sessionRef.current === timerGen)
        setState((prev) => (prev.phase === 'ended' ? IDLE : prev))
    }, ENDED_LINGER_MS)
  }, [clearSecrets, clearTimers, discard])

  /** Immediate local teardown (logout / account change / unmount).
      With `discardFirst`, tells the peer before the session goes. */
  const resetCall = useCallback(async (discardFirst: boolean) => {
    const phase = stateRef.current.phase
    if (phase === 'idle' && !callRef.current && !engineRef.current) return
    if (discardFirst && isCallActive(phase) && phase !== 'ending') {
      await discard(phase === 'incoming-ringing'
        ? 'phoneCallDiscardReasonBusy' : 'phoneCallDiscardReasonHangup')
    }
    sessionRef.current += 1
    finishedGenRef.current = sessionRef.current
    clearTimers()
    clearSecrets()
    callRef.current = null
    busyGenRef.current = null
    endingGenRef.current = null
    setState(IDLE)
  }, [clearSecrets, clearTimers, discard])

  const claimSession = useCallback((): number => {
    sessionRef.current += 1
    clearTimers()
    clearSecrets()
    callRef.current = null
    signalingRef.current = []
    earlyUpdatesRef.current = []
    mutedRef.current = false
    speakerRef.current = false
    endingGenRef.current = null
    return sessionRef.current
  }, [clearSecrets, clearTimers])

  const armSetupTimeout = useCallback((gen: number) => {
    if (setupTimerRef.current) clearTimeout(setupTimerRef.current)
    setupTimerRef.current = window.setTimeout(() => {
      setupTimerRef.current = null
      if (!isCurrent(gen)) return
      const phase = stateRef.current.phase
      if (!isCallSetupPhase(phase)) return
      if (phase === 'outgoing-ringing') {
        finish('တစ်ဖက်လူ မကိုင်ဘူး', null, { discardReason: 'phoneCallDiscardReasonMissed' })
      } else if (phase === 'incoming-ringing') {
        finish('လွတ်သွားတဲ့ ခေါ်ဆိုမှု', null, { discardReason: 'phoneCallDiscardReasonMissed' })
      } else {
        finish(null, 'ချိတ်ဆက်တာ ကြာလွန်းလို့ ရပ်လိုက်တယ်။ လိုင်းစစ်ပြီး ထပ်စမ်းပါ။',
          { discardReason: 'phoneCallDiscardReasonHangup' })
      }
    }, SETUP_TIMEOUT_MS)
  }, [finish, isCurrent])

  const endCall = useCallback(async () => {
    const gen = sessionRef.current
    const phase = stateRef.current.phase
    if (!isCallActive(phase) || phase === 'ending') return
    if (endingGenRef.current === gen) return // double-tap latch
    endingGenRef.current = gen
    move('end-tapped')
    const reason: DiscardReason = phase === 'incoming-ringing'
      ? 'phoneCallDiscardReasonBusy'
      : 'phoneCallDiscardReasonHangup'
    await discard(reason)
    if (isCurrent(gen)) finish(null)
  }, [discard, finish, isCurrent, move])

  const dismissEnded = useCallback(() => {
    if (stateRef.current.phase !== 'ended') return
    clearTimers()
    sessionRef.current += 1
    setState(IDLE)
  }, [clearTimers])

  const loadDh = useCallback(async (client: TgClient): Promise<DhParams> => {
    if (dhRef.current) return dhRef.current
    const res = await client.call({
      _: 'messages.getDhConfig', version: 0, randomLength: 256,
    } as never) as unknown as tl.messages.TypeDhConfig
    if (res._ !== 'messages.dhConfig') throw new Error('DH config မရဘူး')
    const dh: DhParams = { g: res.g, p: res.p, version: res.version }
    if (!validDhParams(dh)) throw new Error('DH config မမှန်ဘူး')
    dhRef.current = dh
    return dh
  }, [])

  /** Secret = CSPRNG 256 bytes (server random is not trusted alone). */
  const makeKeyPair = useCallback((dh: DhParams) => {
    const random = new Uint8Array(256)
    crypto.getRandomValues(random)
    const pair = dhKeyPair(dh, random)
    secretRef.current = pair.secret
    publicRef.current = pair.publicValue
    return pair
  }, [])

  const acquireMedia = useCallback(async (video: boolean, gen: number): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('media unsupported')
    let stream: MediaStream
    let cameraOn = video
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      })
    } catch (err) {
      if (!video) throw err
      /* Camera denied/missing must not kill an otherwise possible
         call: fall back to audio-only, camera can be retried from
         the call screen. If the mic is denied too, that error is
         the one worth reporting. */
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      })
      cameraOn = false
      if (isCurrent(gen))
        optsRef.current.setNotice('Camera မရလို့ အသံပဲ ချိတ်ထားတယ်။ Call ထဲမှာ Camera ပြန်ဖွင့်ကြည့်ပါ။')
    }
    if (!isCurrent(gen)) {
      /* Hung up / logged out while the permission prompt was up. */
      for (const t of stream.getTracks()) t.stop()
      throw new Error('stale-call')
    }
    if (localStreamRef.current && localStreamRef.current !== stream)
      for (const t of localStreamRef.current.getTracks()) t.stop()
    localStreamRef.current = stream
    if (mutedRef.current)
      for (const t of stream.getAudioTracks()) t.enabled = false
    patch({ localStream: stream, cameraOn })
    return stream
  }, [isCurrent, patch])

  const startEngine = useCallback(async (gen: number) => {
    if (!isCurrent(gen) || engineRef.current) return
    if (engineStartingGenRef.current === gen) return
    engineStartingGenRef.current = gen
    try {
      const client = optsRef.current.getClient()
      const authKey = authKeyRef.current
      const call = callRef.current
      if (!client || !authKey || !call) return
      const stream = localStreamRef.current
        ?? await acquireMedia(stateRef.current.video, gen).catch(() => null)
      if (!isCurrent(gen)) return
      if (!stream) {
        finish(null, 'Microphone/camera permission မရလို့ အသံ ချိတ်လို့မရဘူး။ Browser ဆက်တင်မှာ ခွင့်ပြုပေးပါ။',
          { discardReason: 'phoneCallDiscardReasonHangup' })
        return
      }
      armSetupTimeout(gen)
      const engine = new CallEngine(authKey, stateRef.current.outgoing, {
        sendSignaling: async (data) => {
          if (engineRef.current !== engine || !isCurrent(gen)) return
          await client.call({ _: 'phone.sendSignalingData', peer: call, data } as never)
        },
        onConnected: () => {
          if (engineRef.current !== engine || !isCurrent(gen)) return
          if (stateRef.current.phase === 'ending' || stateRef.current.phase === 'ended') return
          if (setupTimerRef.current) { clearTimeout(setupTimerRef.current); setupTimerRef.current = null }
          if (!connectedAtRef.current) connectedAtRef.current = Date.now()
          move('established', { connectedAt: connectedAtRef.current })
        },
        onFailed: (reason) => {
          if (engineRef.current !== engine || !isCurrent(gen)) return
          if (stateRef.current.phase === 'ending' || stateRef.current.phase === 'ended') return
          /* Connecting or connected: a dead media path ends the
             call and tells the peer, instead of leaving a ghost
             "connected" call ticking forever. */
          finish(null, reason, { discardReason: 'phoneCallDiscardReasonHangup' })
        },
        onRemoteStream: (remoteStream) => {
          if (engineRef.current !== engine || !isCurrent(gen)) return
          patch({ remoteStream })
        },
        onRemoteMediaState: (remoteMuted, remoteVideoActive) => {
          if (engineRef.current !== engine || !isCurrent(gen)) return
          patch({ remoteMuted, remoteVideoActive })
        },
      })
      engine.muted = mutedRef.current
      engineRef.current = engine
      try {
        await engine.start(stream, connectionsRef.current)
      } catch (err) {
        if (isCurrent(gen))
          finish(null, `Media engine စလို့ မရဘူး: ${errText(err)}`,
            { discardReason: 'phoneCallDiscardReasonHangup' })
        return
      }
      if (!isCurrent(gen)) return
      const buffered = signalingRef.current.filter((p) => p.id === String(call.id))
      signalingRef.current = []
      for (const packet of buffered) {
        if (!isCurrent(gen)) return
        await engine.handlePacket(packet.data)
      }
    } finally {
      if (engineStartingGenRef.current === gen) engineStartingGenRef.current = null
    }
  }, [acquireMedia, armSetupTimeout, finish, isCurrent, move, patch])

  const startCall = useCallback(async (peer: Peer, video: boolean) => {
    const client = optsRef.current.getClient()
    if (!client || busyGenRef.current !== null || isCallActive(stateRef.current.phase)) return
    if (peer.type !== 'user' || peer.isBot || peer.id === optsRef.current.meIdRef.current) {
      optsRef.current.setNotice('ဒီလူကို call ခေါ်လို့မရဘူး။')
      return
    }
    const input = peer.inputPeer as { _: string }
    if (input._ !== 'inputPeerUser') {
      optsRef.current.setNotice('ဒီလူကို call ခေါ်လို့မရဘူး။')
      return
    }
    const gen = claimSession()
    busyGenRef.current = gen
    setState({
      ...IDLE, phase: 'outgoing-requesting', peer, peerName: peer.displayName,
      video, outgoing: true,
    })
    armSetupTimeout(gen)
    try {
      await acquireMedia(video, gen)
      if (!isCurrent(gen)) return
      const dh = await loadDh(client)
      if (!isCurrent(gen)) return
      const pair = makeKeyPair(dh)
      const gAHash = await sha256(pair.publicValue)
      if (!isCurrent(gen)) return
      const randomId = crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff
      const res = await client.call({
        _: 'phone.requestCall',
        video: video || undefined,
        userId: peer.inputPeer,
        randomId,
        gAHash,
        protocol: CALL_PROTOCOL,
      } as never) as unknown as { phoneCall: RawCall }
      const call = res.phoneCall
      if (!isCurrent(gen)) {
        /* Cancelled while requestCall was in flight: the peer is
           ringing for a call we already abandoned — discard it. */
        if (call._ === 'phoneCallWaiting' || call._ === 'phoneCallRequested'
          || call._ === 'phoneCallAccepted')
          void discardSpecific(inputCallOf(call), 'phoneCallDiscardReasonHangup', video)
        return
      }
      if (call._ === 'phoneCallWaiting' || call._ === 'phoneCallRequested' || call._ === 'phoneCallAccepted') {
        callRef.current = inputCallOf(call)
        move('request-sent')
        armSetupTimeout(gen)
        /* Updates/signaling that arrived before we knew the id. */
        const early = earlyUpdatesRef.current.filter((u) => String(u.id) === String(call.id))
        earlyUpdatesRef.current = []
        for (const update of early) {
          if (!isCurrent(gen)) return
          await handlePhoneCallUpdate(update)
        }
      } else if (call._ === 'phoneCallDiscarded') {
        finish(discardReasonBurmese(call.reason?._, true))
      } else {
        finish(null, 'Call စလို့ မရဘူး။ ထပ်စမ်းပါ။')
      }
    } catch (err) {
      if (!isCurrent(gen)) return
      finish(null, callErrorBurmese(errText(err)),
        callRef.current ? { discardReason: 'phoneCallDiscardReasonHangup' } : {})
    } finally {
      if (busyGenRef.current === gen) busyGenRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acquireMedia, armSetupTimeout, claimSession, discardSpecific, finish, isCurrent, loadDh, makeKeyPair, move])

  const acceptCall = useCallback(async () => {
    const client = optsRef.current.getClient()
    const call = callRef.current
    if (!client || !call || busyGenRef.current !== null) return
    if (stateRef.current.phase !== 'incoming-ringing') return
    const gen = sessionRef.current
    busyGenRef.current = gen
    move('accept-tapped')
    armSetupTimeout(gen)
    try {
      await acquireMedia(stateRef.current.video, gen)
      if (!isCurrent(gen)) return
      const dh = await loadDh(client)
      if (!isCurrent(gen)) return
      const pair = makeKeyPair(dh)
      const res = await client.call({
        _: 'phone.acceptCall',
        peer: call,
        gB: pair.publicValue,
        protocol: CALL_PROTOCOL,
      } as never) as unknown as { phoneCall: RawCall }
      if (!isCurrent(gen)) return
      const pc = res.phoneCall
      if (pc._ === 'phoneCall') {
        // gAOrB is caller's g_a; verify against the hash we were given.
        if (gAHashRef.current) {
          const hash = await sha256(pc.gAOrB)
          if (!isCurrent(gen)) return
          if (!bytesEqual(hash, gAHashRef.current)) {
            finish(null, 'လုံခြုံရေး key စစ်တာ မအောင်ဘူး။ Call ရပ်လိုက်တယ်။',
              { discardReason: 'phoneCallDiscardReasonHangup' })
            return
          }
        }
        const authKey = dhSharedKey(pc.gAOrB, pair.secret, dh.p)
        authKeyRef.current = authKey
        connectionsRef.current = pc.connections as CallConnection[]
        connectionIdRef.current = pc.connections[0]?.id ?? null
        const digest = await sha1(authKey)
        if (!isCurrent(gen)) return
        move('established', { fingerprint: fingerprintHex(digest) })
        void startEngine(gen)
      } else if (pc._ === 'phoneCallDiscarded') {
        finish(discardReasonBurmese(pc.reason?._, false))
      }
      // Otherwise accepted but the full phoneCall arrives via
      // update; stay in "accepting" under the setup deadline.
    } catch (err) {
      if (!isCurrent(gen)) return
      finish(null, callErrorBurmese(errText(err)),
        { discardReason: 'phoneCallDiscardReasonHangup' })
    } finally {
      if (busyGenRef.current === gen) busyGenRef.current = null
    }
  }, [acquireMedia, armSetupTimeout, finish, isCurrent, loadDh, makeKeyPair, move, startEngine])

  const handlePhoneCallUpdate = useCallback(async (pc: RawCall) => {
    const client = optsRef.current.getClient()
    const cur = stateRef.current
    if (pc._ === 'phoneCallRequested') {
      // Incoming call. adminId = caller, participantId = me.
      if (pc.participantId !== optsRef.current.meIdRef.current) return
      const sameCall = !!callRef.current && String(pc.id) === String(callRef.current.id)
      const action = incomingCallAction(cur.phase, sameCall)
      if (action === 'ignore') return
      if (action === 'busy') {
        // Busy in another call: refuse politely. (While passcode-
        // locked with no active call we still ring — hidden under
        // the lock screen — so unlocking in time can answer it.)
        void discardSpecific(inputCallOf(pc), 'phoneCallDiscardReasonBusy', !!pc.video)
        return
      }
      const gen = claimSession()
      callRef.current = inputCallOf(pc)
      gAHashRef.current = pc.gAHash
      setState({
        ...IDLE, phase: 'incoming-ringing', peerName: '…',
        video: !!pc.video, outgoing: false,
      })
      armSetupTimeout(gen)
      client?.call({ _: 'phone.receivedCall', peer: inputCallOf(pc) } as never).catch(() => {})
      try {
        const peer = await client?.getPeer(pc.adminId as never)
        if (peer && isCurrent(gen) && stateRef.current.phase === 'incoming-ringing')
          patch({ peer, peerName: peer.displayName })
      } catch { /* name stays … */ }
      return
    }
    if (!callRef.current) {
      /* Our outgoing call id is not known yet; an accept/discard
         racing the requestCall response must not be dropped. */
      if (cur.phase === 'outgoing-requesting'
        && (pc._ === 'phoneCallAccepted' || pc._ === 'phoneCallDiscarded' || pc._ === 'phoneCall')
        && earlyUpdatesRef.current.length < MAX_EARLY_UPDATES)
        earlyUpdatesRef.current.push(pc)
      return
    }
    if (String(pc.id) !== String(callRef.current.id)) return
    const gen = sessionRef.current
    if (pc._ === 'phoneCallAccepted') {
      // Caller side: peer accepted with g_b — confirm with g_a.
      if (!client || cur.phase !== 'outgoing-ringing') return
      move('accepted-by-peer')
      armSetupTimeout(gen)
      try {
        const dh = await loadDh(client)
        if (!isCurrent(gen)) return
        if (!secretRef.current || !publicRef.current) throw new Error('no secret')
        const authKey = dhSharedKey(pc.gB, secretRef.current, dh.p)
        authKeyRef.current = authKey
        const digest = await sha1(authKey)
        if (!isCurrent(gen)) return
        const bits = keyFingerprintBits(digest)
        const res = await client.call({
          _: 'phone.confirmCall',
          peer: callRef.current,
          gA: publicRef.current,
          keyFingerprint: longFromBits(pc.id, bits.low, bits.high),
          protocol: CALL_PROTOCOL,
        } as never) as unknown as { phoneCall: RawCall }
        if (!isCurrent(gen)) return
        if (res.phoneCall._ === 'phoneCallDiscarded') {
          finish(discardReasonBurmese(res.phoneCall.reason?._, true))
        } else {
          if (res.phoneCall._ === 'phoneCall') {
            connectionsRef.current = res.phoneCall.connections as CallConnection[]
            connectionIdRef.current = res.phoneCall.connections[0]?.id ?? null
          }
          move('confirmed', { fingerprint: fingerprintHex(digest) })
          void startEngine(gen)
        }
      } catch (err) {
        if (!isCurrent(gen)) return
        finish(null, callErrorBurmese(errText(err)),
          { discardReason: 'phoneCallDiscardReasonHangup' })
      }
      return
    }
    if (pc._ === 'phoneCall') {
      if (cur.phase === 'confirming') {
        /* Established info beat the confirmCall response; keep the
           connections so the engine does not start without ICE
           servers when the response lands. */
        connectionsRef.current = pc.connections as CallConnection[]
        connectionIdRef.current = pc.connections[0]?.id ?? null
        return
      }
      // Established signaling (callee path may land here via update).
      if (cur.phase === 'accepting' && secretRef.current && dhRef.current) {
        try {
          if (gAHashRef.current) {
            const hash = await sha256(pc.gAOrB)
            if (!isCurrent(gen)) return
            if (!bytesEqual(hash, gAHashRef.current)) {
              finish(null, 'လုံခြုံရေး key စစ်တာ မအောင်ဘူး။ Call ရပ်လိုက်တယ်။',
                { discardReason: 'phoneCallDiscardReasonHangup' })
              return
            }
          }
          const authKey = dhSharedKey(pc.gAOrB, secretRef.current, dhRef.current.p)
          authKeyRef.current = authKey
          connectionsRef.current = pc.connections as CallConnection[]
          connectionIdRef.current = pc.connections[0]?.id ?? null
          const digest = await sha1(authKey)
          if (!isCurrent(gen)) return
          move('established', { fingerprint: fingerprintHex(digest) })
          void startEngine(gen)
        } catch (err) {
          if (!isCurrent(gen)) return
          finish(null, callErrorBurmese(errText(err)),
            { discardReason: 'phoneCallDiscardReasonHangup' })
        }
      }
      return
    }
    if (pc._ === 'phoneCallDiscarded') {
      if (cur.phase !== 'ended' && cur.phase !== 'idle')
        finish(discardReasonBurmese(pc.reason?._, cur.outgoing))
    }
  }, [armSetupTimeout, claimSession, discardSpecific, finish, isCurrent, loadDh, move, patch, startEngine])

  /* Raw update handling: one listener, moved if the client instance
     changes and removed on unmount (it used to leak per client). */
  const registeredRef = useRef<{ client: TgClient; handler: (info: { update: tl.TypeUpdate }) => void } | null>(null)
  const register = useCallback(() => {
    const client = optsRef.current.getClient()
    if (!client || registeredRef.current?.client === client) return
    if (registeredRef.current)
      registeredRef.current.client.onRawUpdate.remove(registeredRef.current.handler)
    const handler = ({ update }: { update: tl.TypeUpdate }) => {
      if (update._ === 'updatePhoneCallSignalingData') {
        const id = String(update.phoneCallId)
        if (callRef.current && id === String(callRef.current.id)) {
          if (engineRef.current) void engineRef.current.handlePacket(update.data)
          else if (signalingRef.current.length < MAX_BUFFERED_SIGNALING)
            signalingRef.current.push({ id, data: update.data })
        } else if (stateRef.current.phase === 'outgoing-requesting'
          && signalingRef.current.length < MAX_BUFFERED_SIGNALING) {
          signalingRef.current.push({ id, data: update.data })
        }
        return
      }
      if (update._ !== 'updatePhoneCall') return
      void handlePhoneCallUpdate(update.phoneCall)
    }
    registeredRef.current = { client, handler }
    client.onRawUpdate.add(handler)
  }, [handlePhoneCallUpdate])

  useEffect(() => { register() })

  /* Unmount: no listener, timer, PC, or live mic/camera may outlive
     the hook. */
  useEffect(() => () => {
    if (registeredRef.current) {
      registeredRef.current.client.onRawUpdate.remove(registeredRef.current.handler)
      registeredRef.current = null
    }
    backStack.set(null, 'call')
    sessionRef.current += 1
    clearTimers()
    clearSecrets()
    callRef.current = null
  }, [clearSecrets, clearTimers])

  /* Back closes the call layer (decline/hang up/dismiss), like every
     other modal layer, instead of closing the chat behind it or
     exiting the app mid-call. While passcode-locked the lock screen
     owns Back, so the layer is withdrawn. */
  const phase = state.phase
  const locked = opts.locked
  useEffect(() => {
    if (phase === 'idle' || locked) {
      backStack.set(null, 'call')
      return
    }
    backStack.set({
      id: 'call',
      priority: 90,
      close: () => {
        if (stateRef.current.phase === 'ended') dismissEnded()
        else void endCall()
      },
    })
  }, [phase, locked, dismissEnded, endCall])

  const toggleMute = useCallback(() => {
    if (!isCallActive(stateRef.current.phase)) return
    const next = !mutedRef.current
    mutedRef.current = next
    if (engineRef.current) engineRef.current.setMuted(next)
    else for (const t of localStreamRef.current?.getAudioTracks() ?? []) t.enabled = !next
    patch({ muted: next })
  }, [patch])

  const toggleCamera = useCallback(async () => {
    if (cameraBusyRef.current) return
    const phaseNow = stateRef.current.phase
    if (phaseNow !== 'connecting' && phaseNow !== 'connected') return
    const gen = sessionRef.current
    const next = !stateRef.current.cameraOn
    cameraBusyRef.current = true
    try {
      if (engineRef.current) {
        const ok = await engineRef.current.setCamera(next, facingRef.current)
        if (!isCurrent(gen)) return
        if (ok) patch({ cameraOn: engineRef.current.cameraOn, localStream: localStreamRef.current })
        else if (next) optsRef.current.setNotice('Camera ဖွင့်လို့ မရဘူး။ Permission/device စစ်ပါ။')
        return
      }
      /* Engine still starting: toggle the local track directly so
         the tap is not silently dropped; the engine derives its
         camera state from the stream when it starts. */
      const stream = localStreamRef.current
      if (!stream) return
      if (!next) {
        for (const t of stream.getVideoTracks()) { t.stop(); stream.removeTrack(t) }
        patch({ cameraOn: false, localStream: stream })
      } else if (navigator.mediaDevices?.getUserMedia) {
        try {
          const cam = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: facingRef.current, width: { ideal: 1280 }, height: { ideal: 720 } },
          })
          const track = cam.getVideoTracks()[0]
          // Re-read after the await; TS narrowing from the earlier
          // engine check does not know it may have appeared since.
          const engineNow = engineRef.current as unknown as CallEngine | null
          if (!isCurrent(gen) || engineNow) {
            track?.stop()
            if (isCurrent(gen) && engineNow) {
              const ok = await engineNow.setCamera(true, facingRef.current)
              if (ok && isCurrent(gen))
                patch({ cameraOn: engineNow.cameraOn, localStream: localStreamRef.current })
            }
            return
          }
          if (track) {
            stream.addTrack(track)
            patch({ cameraOn: true, localStream: stream })
          }
        } catch {
          if (isCurrent(gen))
            optsRef.current.setNotice('Camera ဖွင့်လို့ မရဘူး။ Permission/device စစ်ပါ။')
        }
      }
    } finally {
      cameraBusyRef.current = false
    }
  }, [isCurrent, patch])

  const flipCamera = useCallback(async () => {
    if (cameraBusyRef.current || !stateRef.current.cameraOn) return
    const gen = sessionRef.current
    const prev = facingRef.current
    facingRef.current = prev === 'user' ? 'environment' : 'user'
    if (!engineRef.current) return // applies when camera next opens
    cameraBusyRef.current = true
    try {
      const ok = await engineRef.current.setCamera(true, facingRef.current)
      if (!isCurrent(gen)) return
      if (ok) patch({ localStream: localStreamRef.current })
      else {
        facingRef.current = prev
        optsRef.current.setNotice('Camera လှန်လို့ မရဘူး။')
      }
    } finally {
      cameraBusyRef.current = false
    }
  }, [isCurrent, patch])

  const toggleSpeaker = useCallback(() => {
    speakerRef.current = !speakerRef.current
    patch({ speaker: speakerRef.current })
  }, [patch])

  return {
    callState: state, startCall, acceptCall, endCall, resetCall,
    toggleMute, toggleCamera, flipCamera, toggleSpeaker,
  }
}

export function CallOverlay({ client, state, hidden = false, onAccept, onEnd, onMute, onCamera, onFlip, onSpeaker }: {
  client: TgClient | null
  state: CallState
  /** Passcode-locked: stay mounted so remote audio keeps playing
      under the (opaque, higher) lock screen, but invisible/inert. */
  hidden?: boolean
  onAccept: () => void
  onEnd: () => void
  onMute?: () => void
  onCamera?: () => void
  onFlip?: () => void
  onSpeaker?: () => void
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!state.connectedAt || state.phase !== 'connected') return
    /* Sub-second tick so the displayed duration flips on the real
       second boundary instead of up to a second late. */
    const t = window.setInterval(() => setTick((n) => n + 1), 250)
    return () => window.clearInterval(t)
  }, [state.connectedAt, state.phase])
  if (state.phase === 'idle') return null
  const incoming = state.phase === 'incoming-ringing'
  const inCall = state.phase === 'connecting' || state.phase === 'connected'
  const duration = state.connectedAt
    ? formatCallDuration((Date.now() - state.connectedAt) / 1000) : null
  const status = state.error ?? state.endedText
    ?? (state.phase === 'connected' && duration
      ? `${duration}${state.remoteMuted ? ' · တစ်ဖက်လူ အသံပိတ်ထားတယ်' : ''}`
      : callStatusBurmese(state.phase, state.video, state.outgoing))
  const hasRemoteVideo = state.remoteVideoActive
    && !!state.remoteStream?.getVideoTracks().length
  return (
    <div className={`call-overlay${hidden ? ' call-overlay-hidden' : ''}`} role="dialog" aria-modal="true"
      aria-hidden={hidden || undefined} inert={hidden || undefined}
      aria-label={state.video ? 'ဗီဒီယို ခေါ်ဆိုမှု' : 'အသံ ခေါ်ဆိုမှု'}>
      {state.remoteStream && (
        <video className="call-remote-video"
          autoPlay playsInline
          ref={(el) => {
            if (!el) return
            if (el.srcObject !== state.remoteStream) el.srcObject = state.remoteStream
            const sinkId = state.speaker ? 'default' : ''
            if (el.dataset.sinkId !== sinkId) {
              el.dataset.sinkId = sinkId
              const sink = el as HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }
              sink.setSinkId?.(sinkId).catch(() => {})
            }
          }}
          style={{ display: hasRemoteVideo ? 'block' : 'none' }} />
      )}
      {state.localStream && state.cameraOn && (
        <video className="call-local-video"
          autoPlay playsInline muted
          ref={(el) => { if (el && el.srcObject !== state.localStream) el.srcObject = state.localStream }} />
      )}
      <div className="call-card">
        {!hasRemoteVideo && (state.peer
          ? <Avatar client={client} peer={state.peer} size={96} />
          : <span className="avatar avatar-initials" style={{ width: 96, height: 96 }} aria-hidden="true" />)}
        <strong className="call-name">{state.peerName || '…'}</strong>
        <p className={`call-status${state.error ? ' call-status-error' : ''}`} role="status">{status}</p>
        {inCall && state.fingerprint && (
          <p className="call-fingerprint">Key fingerprint: {state.fingerprint}</p>
        )}
        <div className="call-actions">
          {inCall && onMute && (
            <button type="button" className="call-btn" onClick={onMute}
              aria-label={state.muted ? 'အသံ ပြန်ဖွင့်မယ်' : 'အသံ ပိတ်မယ်'} aria-pressed={state.muted}>
              <IconMic off={state.muted} /><span>{state.muted ? 'အသံဖွင့်' : 'အသံပိတ်'}</span>
            </button>
          )}
          {inCall && onCamera && (
            <button type="button" className="call-btn" onClick={onCamera}
              aria-label={state.cameraOn ? 'Camera ပိတ်မယ်' : 'Camera ဖွင့်မယ်'} aria-pressed={state.cameraOn}>
              <IconVideoCall /><span>{state.cameraOn ? 'Camera ပိတ်' : 'Camera ဖွင့်'}</span>
            </button>
          )}
          {inCall && state.cameraOn && onFlip && (
            <button type="button" className="call-btn" onClick={onFlip} aria-label="Camera လှန်မယ်">
              <IconFlip /><span>လှန်မယ်</span>
            </button>
          )}
          {inCall && onSpeaker && (
            <button type="button" className="call-btn" onClick={onSpeaker}
              aria-label="Speaker" aria-pressed={state.speaker}>
              <IconSpeaker /><span>Speaker</span>
            </button>
          )}
          {incoming && (
            <button type="button" className="call-btn call-btn-accept" onClick={onAccept}
              aria-label="Call ကိုင်မယ်">
              <IconPhone /><span>ကိုင်မယ်</span>
            </button>
          )}
          {state.phase !== 'ended' && (
            <button type="button" className="call-btn call-btn-end" onClick={onEnd}
              aria-label={incoming ? 'Call ငြင်းမယ်' : 'Call ချမယ်'}>
              <IconPhoneDown /><span>{incoming ? 'ငြင်းမယ်' : 'ချမယ်'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export const IconMic = ({ size = 20, off = false }: { size?: number; off?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0M12 19v3" />
    {off && <path d="m3 3 18 18" />}
  </svg>
)
export const IconSpeaker = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </svg>
)
export const IconFlip = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />
  </svg>
)

export const IconPhone = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9Z" />
  </svg>
)
export const IconPhoneDown = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m10.7 13.3-2.6 2.6a16 16 0 0 1-6-6l2.6-2.6" />
    <path d="m22 16.9-2.3-2.3a2 2 0 0 0-2.1-.45c-.9.34-1.84.57-2.8.7" />
    <path d="M9.1 6.6c-.34-.9-.57-1.84-.7-2.8A2 2 0 0 0 6.6 2.1" />
    <path d="m2 2 20 20" />
  </svg>
)
export const IconVideoCall = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m22 8-6 4 6 4V8Z" />
    <rect x="2" y="6" width="14" height="12" rx="2" />
  </svg>
)
