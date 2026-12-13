import { useCallback, useEffect, useRef, useState } from 'react'
import { webmOpusToOgg } from './ogg'
import { mediaPermissionError } from './appcore'
import { recordTickDue, interruptAction } from './voicecore'

export interface VoiceResult {
  file: File
  duration: number
  waveform: number[]
  /** true when the file is a proper Ogg/Opus voice note */
  isVoice: boolean
}

const MAX_SECONDS = 300
const MIN_SECONDS = 0.7

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconMic = () => (
  <svg {...ip}><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" /><path d="M12 18v3.5" /></svg>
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

function pickMime(): string {
  const candidates = [
    'audio/ogg;codecs=opus', // Firefox — already the voice-note container
    'audio/webm;codecs=opus', // Chrome / Android — remuxed to Ogg/Opus
    'audio/webm',
    'audio/mp4', // Safari — sent as an audio file (see below)
  ]
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return mime
  }
  return ''
}

async function computeWaveform(blob: Blob, fallbackLevels: number[]): Promise<number[]> {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    try {
      // Created outside a user gesture; may start suspended.
      await ctx.resume().catch(() => {})
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
      const data = buffer.getChannelData(0)
      const peaks: number[] = []
      const bucket = Math.max(1, Math.floor(data.length / 100))
      let max = 0
      for (let i = 0; i < 100; i++) {
        let peak = 0
        const start = i * bucket
        const step = Math.max(1, Math.floor(bucket / 64))
        for (let j = start; j < Math.min(start + bucket, data.length); j += step) {
          peak = Math.max(peak, Math.abs(data[j]))
        }
        peaks.push(peak)
        max = Math.max(max, peak)
      }
      if (max > 0) return peaks.map((p) => Math.max(1, Math.round((p / max) * 31)))
    } finally {
      void ctx.close().catch(() => {})
    }
  } catch { /* fall through to live levels */ }
  if (fallbackLevels.length) {
    const out: number[] = []
    for (let i = 0; i < 100; i++) {
      const v = fallbackLevels[Math.floor((i / 100) * fallbackLevels.length)] ?? 0
      out.push(Math.max(1, Math.min(31, Math.round(v * 31))))
    }
    return out
  }
  return Array.from({ length: 100 }, () => 8)
}

export function VoiceRecorder(props: {
  onSend: (result: VoiceResult) => void
  onSchedule?: (result: VoiceResult) => void
  onCancel: () => void
  onError: (message: string) => void
  onNotice: (message: string) => void
  onRecordingTick?: () => void
}) {
  const [elapsed, setElapsed] = useState(0)
  const [levels, setLevels] = useState<number[]>([])
  const [starting, setStarting] = useState(true)
  const [finishing, setFinishing] = useState<'send' | 'cancel' | 'schedule' | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef(0)
  const levelsRef = useRef<number[]>([])
  const finishingRef = useRef<'send' | 'cancel' | 'schedule' | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const rafRef = useRef(0)
  const lastTickRef = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props

  const cleanup = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => {})
    audioCtxRef.current = null
  }, [])

  const finish = useCallback((action: 'send' | 'cancel' | 'schedule') => {
    if (finishingRef.current) return
    finishingRef.current = action
    setFinishing(action)
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      cleanup()
      propsRef.current.onCancel()
      return
    }
    recorder.stop()
  }, [cleanup])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        propsRef.current.onError('ဒီ browser မှာ အသံဖမ်းလို့မရဘူး။ Chrome နဲ့ စမ်းကြည့်ပါ။')
        propsRef.current.onCancel()
        return
      }
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
      } catch (e) {
        if (cancelled) return
        propsRef.current.onError(mediaPermissionError('mic', (e as { name?: string })?.name))
        propsRef.current.onCancel()
        return
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const mime = pickMime()
      let recorder: MediaRecorder
      try {
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined)
      } catch {
        // Constructor can throw despite isTypeSupported (encoder
        // busy); unhandled, the bar sat on 'မိုက်ဖွင့်နေတယ်…' with the
        // mic held open and no way out but reload.
        cleanup()
        propsRef.current.onError('အသံဖမ်းလို့မရဘူး။ နောက်တစ်ခါ စမ်းကြည့်ပါ။')
        propsRef.current.onCancel()
        return
      }
      recorderRef.current = recorder
      chunksRef.current = []
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data) }
      // Mic revoked/unplugged or a call interrupts: without this the bar
      // sat recording silence until the 5-minute cap auto-sent it.
      const onInterrupt = () => {
        if (interruptAction(finishingRef.current) === 'ignore') return
        finishingRef.current = 'cancel'
        cleanup()
        propsRef.current.onError('မိုက်ခရိုဖုန်း ပြတ်တောက်သွားလို့ အသံဖမ်းတာ ရပ်လိုက်တယ်။')
        propsRef.current.onCancel()
      }
      recorder.onerror = onInterrupt
      stream.getAudioTracks().forEach((t) => { t.onended = onInterrupt })
      recorder.onstop = () => {
        const action = finishingRef.current ?? 'cancel'
        const duration = (Date.now() - startedAtRef.current) / 1000
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime || 'audio/webm' })
        const liveLevels = levelsRef.current
        cleanup()
        if (action === 'cancel') {
          propsRef.current.onCancel()
          return
        }
        if (duration < MIN_SECONDS || blob.size === 0) {
          propsRef.current.onNotice('အရမ်းတိုလို့ မပို့လိုက်ဘူး။ မိုက်ခလုတ်နှိပ်ပြီး စကားပြောပြီးမှ ပို့ပါ။')
          propsRef.current.onCancel()
          return
        }
        void (async () => {
         try {
          let file: File
          let isVoice = false
          let finalDuration = duration
          const type = blob.type
          if (type.includes('ogg')) {
            file = new File([blob], 'voice.ogg', { type: 'audio/ogg' })
            isVoice = true
          } else if (type.includes('webm')) {
            const converted = webmOpusToOgg(new Uint8Array(await blob.arrayBuffer()))
            if (converted) {
              file = new File([converted.blob], 'voice.ogg', { type: 'audio/ogg' })
              isVoice = true
              if (converted.duration > 0) finalDuration = converted.duration
            } else {
              file = new File([blob], 'voice.webm', { type: 'audio/webm' })
            }
          } else {
            // Safari MP4/AAC — Telegram voice notes are Ogg/Opus, so this
            // goes as a playable audio file instead of a voice bubble.
            const ext = type.includes('mp4') ? 'm4a' : 'audio'
            file = new File([blob], `voice.${ext}`, { type: type || 'audio/mp4' })
          }
          const waveform = await computeWaveform(blob, liveLevels)
          const result = { file, duration: Math.round(finalDuration), waveform, isVoice }
          if (action === 'schedule' && propsRef.current.onSchedule) propsRef.current.onSchedule(result)
          else propsRef.current.onSend(result)
         } catch {
          propsRef.current.onError('အသံဖိုင် ပြင်ဆင်တာ မအောင်မြင်ဘူး။ နောက်တစ်ခါ စမ်းကြည့်ပါ။')
          propsRef.current.onCancel()
         }
        })()
      }
      startedAtRef.current = Date.now()
      try {
        recorder.start(250)
      } catch {
        finishingRef.current = 'cancel'
        cleanup()
        propsRef.current.onError('အသံဖမ်းလို့မရဘူး။ နောက်တစ်ခါ စမ်းကြည့်ပါ။')
        propsRef.current.onCancel()
        return
      }
      setStarting(false)
      lastTickRef.current = Date.now()
      propsRef.current.onRecordingTick?.()

      /* live level meter */
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        const ctx = new Ctx()
        // Created after the getUserMedia await, so it can start
        // suspended and the level meter would stay flat.
        void ctx.resume().catch(() => {})
        audioCtxRef.current = ctx
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        source.connect(analyser)
        const data = new Uint8Array(analyser.frequencyBinCount)
        let lastPush = 0
        const loop = () => {
          analyser.getByteTimeDomainData(data)
          let peak = 0
          for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128)
          const now = Date.now()
          if (now - lastPush > 90) {
            lastPush = now
            levelsRef.current.push(Math.min(1, peak * 1.6))
            setLevels(levelsRef.current.slice(-36))
          }
          rafRef.current = requestAnimationFrame(loop)
        }
        loop()
      } catch { /* meter is optional */ }
    })()
    return () => {
      cancelled = true
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        finishingRef.current = 'cancel'
        try { recorderRef.current.stop() } catch { /* ignore */ }
      }
      cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (starting) return
    const id = setInterval(() => {
      if (finishingRef.current) return
      const sec = (Date.now() - startedAtRef.current) / 1000
      setElapsed(sec)
      if (recordTickDue(lastTickRef.current, Date.now())) {
        lastTickRef.current = Date.now()
        propsRef.current.onRecordingTick?.()
      }
      if (sec >= MAX_SECONDS) {
        propsRef.current.onNotice('၅ မိနစ် ပြည့်သွားလို့ အလိုအလျောက် ပို့လိုက်တယ်။')
        finish('send')
      }
    }, 200)
    return () => clearInterval(id)
  }, [starting, finish])

  const mm = Math.floor(elapsed / 60)
  const ss = String(Math.floor(elapsed % 60)).padStart(2, '0')
  return (
    <div className="composer recording-bar" role="status" aria-label="အသံဖမ်းနေတယ်">
      <button type="button" className="icon-btn record-cancel" title="ဖျက်မယ်" aria-label="အသံဖမ်းတာ ဖျက်မယ်"
        disabled={finishing !== null} onClick={() => finish('cancel')}><IconTrash /></button>
      <span className="record-dot" aria-hidden="true" />
      <span className="record-time">{starting ? 'မိုက်ဖွင့်နေတယ်…' : `${mm}:${ss}`}</span>
      {starting ? (
        <span className="record-hint">ခွင့်ပြုချက် တောင်းရင် Allow နှိပ်ပါ</span>
      ) : (
        <span className="record-levels" aria-hidden="true">
          {levels.map((v, i) => (
            <span key={i} style={{ height: `${4 + v * 24}px` }} />
          ))}
        </span>
      )}
      {props.onSchedule && (
        <button type="button" className="icon-btn composer-icon" title="အချိန်သတ်မှတ် ပို့မယ်" aria-label="အချိန်သတ်မှတ် ပို့မယ်"
          disabled={starting || finishing !== null} onClick={() => finish('schedule')}><IconClockSmall /></button>
      )}
      <button type="button" className="send-btn" title="အသံမက်ဆေ့ချ် ပို့မယ်" aria-label="အသံမက်ဆေ့ချ် ပို့မယ်"
        disabled={starting || finishing !== null} onClick={() => finish('send')}><IconSendSmall /></button>
    </div>
  )
}
