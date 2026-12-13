import { useCallback, useEffect, useRef, useState } from 'react'
import { mediaPermissionError } from './appcore'
import { playbackArbiter } from './mediacore'
import { recordTickDue } from './voicecore'

export interface VideoNoteResult {
  file: File
  duration: number
  width: number
  height: number
  thumb?: File
  /** true when recorded as MP4 (H.264) — the format Telegram round notes expect */
  isMp4: boolean
}

const MAX_SECONDS = 60
const MIN_SECONDS = 1
const SIZE = 480

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconCamera = () => (
  <svg {...ip}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z" /><circle cx="12" cy="13" r="4" /></svg>
)
const IconFlip = () => (
  <svg {...ip}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
)
const IconTrash = () => (
  <svg {...ip}><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></svg>
)
const IconClockSmall = () => (
  <svg {...ip}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
)
const IconSendSmall = () => (
  <svg {...ip}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></svg>
)
const IconPlay = () => (
  <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5Z" /></svg>
)
const IconPause = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
)
const IconExpandSmall = () => (
  <svg {...ip} width={16} height={16}><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M16 3h3a2 2 0 0 1 2 2v3" /><path d="M8 21H5a2 2 0 0 1-2-2v-3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></svg>
)

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/* MP4/H.264 first — Telegram round notes are square MP4. Chrome on
   Android/desktop can record MP4 when the device provides an H.264
   encoder, Safari records MP4 natively. WebM is the fallback; the
   send path retries as a regular video if the server rejects a
   WebM round note. */
const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]
function supportedMimes(): string[] {
  if (typeof MediaRecorder === 'undefined') return []
  return MIME_CANDIDATES.filter((m) => {
    try { return MediaRecorder.isTypeSupported(m) } catch { return false }
  })
}

/* ---------------- round playback ---------------- */
export function RoundVideoPlayer(props: {
  url: string | null
  duration: number
  poster?: string | null
  loading?: boolean
  failed?: boolean
  progress?: number
  onLoad?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const playToken = useRef<object>({})
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const wantPlayRef = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [current, setCurrent] = useState(0)
  const [total, setTotal] = useState(props.duration || 0)

  useEffect(() => {
    if (props.url && wantPlayRef.current) {
      wantPlayRef.current = false
      void videoRef.current?.play().catch(() => {})
    }
  }, [props.url])
  // Failed load: don't leave wantPlay armed to autoplay when the
  // file arrives later without a tap.
  useEffect(() => { if (props.failed) wantPlayRef.current = false }, [props.failed])

  const toggle = () => {
    const v = videoRef.current
    if (!props.url) {
      wantPlayRef.current = true
      props.onLoad?.()
      return
    }
    if (!v) return
    if (v.paused || v.ended) {
      if (v.ended) v.currentTime = 0
      void v.play().catch(() => {})
    } else v.pause()
  }
  const expand = (e: React.MouseEvent) => {
    e.stopPropagation()
    const el = wrapRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void el.requestFullscreen?.().catch(() => {})
  }
  const frac = total > 0 ? Math.min(1, current / total) : 0
  const R = 48
  const C = 2 * Math.PI * R
  return (
    <div className="round-video" ref={wrapRef}>
      {props.url ? (
        <video
          ref={videoRef}
          src={props.url}
          poster={props.poster ?? undefined}
          playsInline
          preload="metadata"
          muted={muted}
          onClick={toggle}
          onPlay={() => { playbackArbiter.claim(playToken.current, () => videoRef.current?.pause()); setPlaying(true) }}
          onPause={() => { playbackArbiter.release(playToken.current); setPlaying(false) }}
          onEnded={() => { playbackArbiter.release(playToken.current); setPlaying(false); setCurrent(0) }}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration
            if (Number.isFinite(d) && d > 0) setTotal(d)
          }}
          aria-label="ဗီဒီယို အဝိုင်း"
        />
      ) : props.poster ? (
        <img className="round-video-poster" src={props.poster} alt="ဗီဒီယို အဝိုင်း" onClick={toggle} />
      ) : (
        <button type="button" className="round-video-empty" onClick={toggle} aria-label="ဗီဒီယို အဝိုင်း ဖွင့်မယ်">
          {props.loading ? 'တင်နေတယ်…' : props.failed ? 'ဖွင့်လို့မရဘူး — ထပ်နှိပ်ပါ' : ''}
        </button>
      )}
      <svg className="round-video-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} className="round-ring-bg" />
        <circle
          cx="50" cy="50" r={R} className="round-ring-fg"
          strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
          transform="rotate(-90 50 50)"
        />
      </svg>
      {!playing && (
        <button type="button" className="round-video-play" onClick={toggle}
          aria-label={props.loading ? 'တင်နေတယ်' : 'ဖွင့်မယ်'}>
          {props.loading ? <span className="round-spinner" aria-hidden="true" /> : <IconPlay />}
        </button>
      )}
      {playing && (
        <button type="button" className="round-video-pausehit" onClick={toggle} aria-label="ရပ်မယ်">
          <span className="round-video-pauseicon"><IconPause /></span>
        </button>
      )}
      <span className="round-video-time">
        {formatDuration(playing || current > 0 ? current : total)}
        {props.progress !== undefined && props.progress < 100 ? ` · ${props.progress}%` : ''}
      </span>
      {props.url && (
        <>
          <button type="button" className="round-video-tool round-video-mute"
            aria-label={muted ? 'အသံဖွင့်မယ်' : 'အသံပိတ်မယ်'}
            onClick={(e) => { e.stopPropagation(); setMuted((m) => !m) }}>
            {muted ? 'အသံပိတ်' : 'အသံဖွင့်'}
          </button>
          <button type="button" className="round-video-tool round-video-expand"
            aria-label="အပြည့်မျက်နှာပြင် ကြည့်မယ်" onClick={expand}>
            <IconExpandSmall />
          </button>
        </>
      )}
    </div>
  )
}

/* ---------------- recording ---------------- */
export function VideoNoteRecorder(props: {
  onSend: (result: VideoNoteResult) => void
  onSchedule?: (result: VideoNoteResult) => void
  onCancel: () => void
  onError: (message: string) => void
  onNotice: (message: string) => void
  onRecordingTick?: () => void
}) {
  const [starting, setStarting] = useState(true)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const previewRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const rafRef = useRef(0)
  const startedAtRef = useRef(0)
  const lastTickRef = useRef(0)
  const finishingRef = useRef<'send' | 'cancel' | 'schedule' | null>(null)
  const recordingRef = useRef(false)
  const flipBusyRef = useRef(false)
  const mountedRef = useRef(true)
  const streamGenRef = useRef(0)
  const facingRef = useRef(facing)
  facingRef.current = facing
  const propsRef = useRef(props)
  propsRef.current = props

  const stopTracks = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const drawLoop = useCallback(() => {
    const canvas = canvasRef.current
    const video = previewRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && video && ctx && video.readyState >= 2 && video.videoWidth > 0) {
      const side = Math.min(video.videoWidth, video.videoHeight)
      const sx = (video.videoWidth - side) / 2
      const sy = (video.videoHeight - side) / 2
      ctx.save()
      if (facingRef.current === 'user') {
        ctx.translate(SIZE, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(video, sx, sy, side, side, 0, 0, SIZE, SIZE)
      ctx.restore()
    }
    rafRef.current = requestAnimationFrame(drawLoop)
  }, [])

  const startStream = useCallback(async (mode: 'user' | 'environment', quiet = false): Promise<boolean> => {
    const gen = ++streamGenRef.current
    stopTracks()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 720 }, height: { ideal: 720 }, aspectRatio: { ideal: 1 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (e) {
      const name = (e as { name?: string })?.name ?? ''
      if (name === 'OverconstrainedError' || name === 'NotFoundError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        } catch (e2) {
          if (!quiet) propsRef.current.onError(mediaPermissionError('camera-mic', (e2 as { name?: string })?.name))
          return false
        }
      } else {
        if (!quiet) propsRef.current.onError(mediaPermissionError('camera-mic', name))
        return false
      }
    }
    // Unmounted (or superseded) while getUserMedia was pending:
    // assigning the stream + restarting the draw loop here kept the
    // camera/mic live after the sheet closed.
    if (!mountedRef.current || gen !== streamGenRef.current) {
      stream.getTracks().forEach((t) => t.stop())
      return false
    }
    streamRef.current = stream
    // Camera/mic revoked or unplugged: preview froze and recording
    // captured the frozen frame/silence until the 60s cap sent it.
    stream.getTracks().forEach((t) => {
      t.onended = () => {
        if (finishingRef.current || !mountedRef.current) return
        finishingRef.current = 'cancel'
        stopTracks()
        propsRef.current.onError('ကင်မရာ/မိုက်ခရိုဖုန်း ပြတ်တောက်သွားလို့ ရပ်လိုက်တယ်။')
        propsRef.current.onCancel()
      }
    })
    const preview = previewRef.current
    if (preview) {
      preview.srcObject = stream
      await preview.play().catch(() => {})
    }
    cancelAnimationFrame(rafRef.current)
    drawLoop()
    return true
  }, [stopTracks, drawLoop])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        propsRef.current.onError('ဒီ browser မှာ ဗီဒီယို ဖမ်းလို့မရဘူး။ Chrome နဲ့ စမ်းကြည့်ပါ။')
        propsRef.current.onCancel()
        return
      }
      const ok = await startStream('user')
      if (cancelled) { stopTracks(); return }
      if (!ok) { propsRef.current.onCancel(); return }
      setStarting(false)
    })()
    return () => {
      cancelled = true
      mountedRef.current = false
      streamGenRef.current++
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        finishingRef.current = 'cancel'
        try { recorderRef.current.stop() } catch { /* ignore */ }
      }
      stopTracks()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const captureThumb = useCallback(async (): Promise<File | undefined> => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    try {
      const small = document.createElement('canvas')
      small.width = 320; small.height = 320
      const ctx = small.getContext('2d')
      if (!ctx) return undefined
      ctx.drawImage(canvas, 0, 0, 320, 320)
      const blob = await new Promise<Blob | null>((r) => small.toBlob(r, 'image/jpeg', 0.82))
      return blob ? new File([blob], 'thumb.jpg', { type: 'image/jpeg' }) : undefined
    } catch { return undefined }
  }, [])

  const finish = useCallback((action: 'send' | 'cancel' | 'schedule') => {
    if (finishingRef.current) return
    finishingRef.current = action
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      stopTracks()
      propsRef.current.onCancel()
      return
    }
    recorder.stop()
  }, [stopTracks])

  const startRecording = useCallback(() => {
    const stream = streamRef.current
    const canvas = canvasRef.current
    // Synchronous latch: state-only `recording` let a same-tick
    // double-tap create two recorders, orphaning the first.
    if (!stream || recordingRef.current || finishingRef.current) return
    recordingRef.current = true
    let recordStream: MediaStream
    let square = true
    const capture = canvas && typeof canvas.captureStream === 'function'
      ? canvas.captureStream(30)
      : null
    if (capture) {
      recordStream = new MediaStream([
        ...capture.getVideoTracks(),
        ...stream.getAudioTracks(),
      ])
    } else {
      // Older Safari: record the camera stream as-is (not square-cropped).
      recordStream = stream
      square = false
    }
    const mimes = supportedMimes()
    let recorder: MediaRecorder | null = null
    for (const mime of [...mimes, '']) {
      try {
        recorder = new MediaRecorder(recordStream, {
          ...(mime ? { mimeType: mime } : {}),
          videoBitsPerSecond: 1_200_000,
          audioBitsPerSecond: 64_000,
        })
        recorder.start(250)
        break
      } catch {
        recorder = null
      }
    }
    if (!recorder) {
      recordingRef.current = false
      propsRef.current.onError('ဗီဒီယို ဖမ်းလို့မရဘူး။ Chrome နဲ့ စမ်းကြည့်ပါ။')
      return
    }
    recorderRef.current = recorder
    chunksRef.current = []
    const mimeUsed = recorder.mimeType || mimes[0] || 'video/webm'
    recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data) }
    recorder.onerror = () => {
      if (!finishingRef.current) {
        finishingRef.current = 'cancel'
        stopTracks()
        propsRef.current.onError('ဗီဒီယို ဖမ်းနေတုန်း အမှားဖြစ်သွားတယ်။ ထပ်စမ်းကြည့်ပါ။')
        propsRef.current.onCancel()
      }
    }
    recorder.onstop = () => {
      const action = finishingRef.current ?? 'cancel'
      const duration = (Date.now() - startedAtRef.current) / 1000
      const blob = new Blob(chunksRef.current, { type: mimeUsed })
      void (async () => {
        const thumb = action === 'cancel' ? undefined : await captureThumb()
        stopTracks()
        if (action === 'cancel') {
          propsRef.current.onCancel()
          return
        }
        if (duration < MIN_SECONDS || blob.size === 0) {
          propsRef.current.onNotice('အရမ်းတိုလို့ မပို့လိုက်ဘူး။ ခလုတ်နှိပ်ပြီး ခဏကြာ ဖမ်းပြီးမှ ပို့ပါ။')
          propsRef.current.onCancel()
          return
        }
        const isMp4 = mimeUsed.includes('mp4')
        const track = stream.getVideoTracks()[0]?.getSettings()
        const result: VideoNoteResult = {
          file: new File([blob], isMp4 ? 'video-note.mp4' : 'video-note.webm', { type: isMp4 ? 'video/mp4' : 'video/webm' }),
          duration: Math.max(1, Math.round(duration)),
          width: square ? SIZE : (track?.width ?? SIZE),
          height: square ? SIZE : (track?.height ?? SIZE),
          thumb,
          isMp4,
        }
        if (action === 'schedule' && propsRef.current.onSchedule) propsRef.current.onSchedule(result)
        else propsRef.current.onSend(result)
      })()
    }
    startedAtRef.current = Date.now()
    setElapsed(0)
    setRecording(true)
    lastTickRef.current = Date.now()
    propsRef.current.onRecordingTick?.()
  }, [captureThumb, stopTracks])

  useEffect(() => {
    if (!recording) return
    const id = setInterval(() => {
      const sec = (Date.now() - startedAtRef.current) / 1000
      setElapsed(Math.min(sec, MAX_SECONDS))
      if (recordTickDue(lastTickRef.current, Date.now())) {
        lastTickRef.current = Date.now()
        propsRef.current.onRecordingTick?.()
      }
      if (sec >= MAX_SECONDS) {
        propsRef.current.onNotice('၁ မိနစ် ပြည့်သွားလို့ အလိုအလျောက် ပို့လိုက်တယ်။')
        finish('send')
      }
    }, 150)
    return () => clearInterval(id)
  }, [recording, finish])

  const flip = async () => {
    // Synchronous latch: same-tick double-tap ran two startStreams
    // and leaked the first camera stream.
    if (recording || starting || flipBusyRef.current) return
    flipBusyRef.current = true
    const next = facing === 'user' ? 'environment' : 'user'
    setStarting(true)
    try {
      const ok = await startStream(next)
      if (ok) setFacing(next)
      else if (mountedRef.current) {
        // startStream already stopped the old stream; without a
        // restore the preview stayed black and Record silently did
        // nothing. Bring the previous camera back, or close.
        const restored = await startStream(facing, true)
        if (!restored && mountedRef.current) propsRef.current.onCancel()
      }
    } finally {
      flipBusyRef.current = false
      if (mountedRef.current) setStarting(false)
    }
  }

  const frac = Math.min(1, elapsed / MAX_SECONDS)
  const R = 48
  const C = 2 * Math.PI * R
  return (
    <div className="videonote-sheet" role="dialog" aria-label="ဗီဒီယို အဝိုင်း ဖမ်းမယ်">
      <div className="videonote-head">
        <strong>ဗီဒီယို အဝိုင်း</strong>
        <span className="videonote-time">{recording ? `${formatDuration(elapsed)} / 1:00` : 'အနီခလုတ် နှိပ်ပြီး စဖမ်းပါ'}</span>
      </div>
      <div className="videonote-preview-wrap">
        <video
          ref={previewRef}
          className={`videonote-preview ${facing === 'user' ? 'mirrored' : ''}`}
          playsInline
          muted
          aria-label="ကင်မရာ မြင်ကွင်း"
        />
        <svg className="round-video-ring videonote-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r={R} className="round-ring-bg" />
          <circle
            cx="50" cy="50" r={R}
            className={`round-ring-fg ${recording ? 'recording' : ''}`}
            strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
            transform="rotate(-90 50 50)"
          />
        </svg>
        {starting && <span className="videonote-starting">ကင်မရာ ဖွင့်နေတယ်…</span>}
        {recording && <span className="record-dot videonote-dot" aria-hidden="true" />}
      </div>
      <canvas ref={canvasRef} width={SIZE} height={SIZE} hidden aria-hidden="true" />
      <div className="videonote-controls">
        <button type="button" className="icon-btn record-cancel" title="ဖျက်မယ်" aria-label="ဗီဒီယို ဖမ်းတာ ဖျက်မယ်"
          onClick={() => finish('cancel')}><IconTrash /></button>
        <button type="button" className="icon-btn composer-icon" title="ကင်မရာ လှန်မယ်" aria-label="ကင်မရာ လှန်မယ်"
          disabled={starting || recording} onClick={() => void flip()}><IconFlip /></button>
        {!recording ? (
          <button type="button" className="videonote-record-btn" title="စဖမ်းမယ်" aria-label="ဗီဒီယို စဖမ်းမယ်"
            disabled={starting} onClick={startRecording}>
            <span aria-hidden="true" />
          </button>
        ) : (
          <>
            {props.onSchedule && (
              <button type="button" className="icon-btn composer-icon" title="အချိန်သတ်မှတ် ပို့မယ်" aria-label="အချိန်သတ်မှတ် ပို့မယ်"
                onClick={() => finish('schedule')}><IconClockSmall /></button>
            )}
            <button type="button" className="send-btn videonote-send" title="ဗီဒီယို အဝိုင်း ပို့မယ်" aria-label="ဗီဒီယို အဝိုင်း ပို့မယ်"
              onClick={() => finish('send')}><IconSendSmall /></button>
          </>
        )}
      </div>
    </div>
  )
}
