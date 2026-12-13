import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, type Message, type TgClient } from './telegram'
import { transcriptCacheKey, cachePutBounded } from './voicecore'

/* Voice message -> text, via messages.transcribeAudio (raw TL, verified in
   installed @mtcute types). While the server reports `pending`, re-ask every
   2s (up to ~40s) so partial text grows into the final transcript.
   Results are cached per message for the session so scrolling away and
   back does not spend another transcription. */

interface Transcript {
  text: string
  transcriptionId: unknown
  trialRemainsNum?: number
}

const cache = new Map<string, Transcript>()

function transcribeError(e: unknown): string {
  const t = e instanceof Error ? e.message : String(e)
  if (t.includes('PREMIUM_ACCOUNT_REQUIRED'))
    return 'စာသားပြောင်းတာက Premium အကောင့်အတွက်ပဲ ရတယ် (အခမဲ့ စမ်းသပ်ခွင့် ကုန်သွားပြီ)။'
  if (t.includes('MSG_VOICE_TOO_LONG'))
    return 'ဒီ အသံက ရှည်လွန်းလို့ စာသား ပြောင်းလို့ မရဘူး။'
  if (t.includes('MSG_VOICE_MISSING'))
    return 'ဒီ message မှာ အသံ မတွေ့ဘူး။'
  if (t.includes('TRANSCRIPTION_FAILED'))
    return 'စာသား ပြောင်းတာ မအောင်မြင်ဘူး။ ခဏနေမှ ထပ်စမ်းပါ။'
  return errorToBurmese(e)
}

const ip = {
  width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconText = () => (
  <svg {...ip}><path d="M4 6h16M4 12h16M4 18h10" /></svg>
)
const IconCopy = () => (
  <svg {...ip}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h9" /></svg>
)
const IconThumb = ({ down }: { down?: boolean }) => (
  <svg {...ip} style={down ? { transform: 'rotate(180deg)' } : undefined}>
    <path d="M7 11v9H4v-9h3Zm0 0 4.2-7.2c1.6 0 2.8 1.2 2.8 2.7L13.4 11H20a1 1 0 0 1 1 1.2l-1.2 6A2 2 0 0 1 17.8 20H7" />
  </svg>
)

export function VoiceTranscript({ client, msg, accountId }: {
  client: TgClient; msg: Message; accountId: number | null
}) {
  // Account-scoped: chat/message ids repeat across accounts, and an
  // unscoped key showed one account's transcript under another.
  const key = transcriptCacheKey(accountId, msg.chat.id, msg.id)
  const [result, setResult] = useState<Transcript | null>(() => cache.get(key) ?? null)
  const [busy, setBusy] = useState(false)
  const [partial, setPartial] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const [rated, setRated] = useState<boolean | null>(null)
  const alive = useRef(true)
  const busyRef = useRef(false)
  const rateRef = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const run = async () => {
    // Synchronous latch: state-only busy let a same-tick double tap
    // start two polling loops and spend two trial transcriptions.
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(null); setPartial('')
    try {
      for (let attempt = 0; attempt < 20; attempt++) {
        const res = await client.call({
          _: 'messages.transcribeAudio',
          peer: msg.chat.inputPeer,
          msgId: msg.id,
        })
        if (res.pending) {
          // Keep polling even if the bubble scrolled away: abandoning
          // mid-transcription wasted the trial and re-spent it on
          // return. Only the state writes are mount-guarded.
          if (res.text && alive.current) setPartial(res.text)
          await new Promise((r) => setTimeout(r, 2000))
          continue
        }
        const done: Transcript = {
          text: res.text,
          transcriptionId: res.transcriptionId,
          trialRemainsNum: res.trialRemainsNum,
        }
        cachePutBounded(cache, key, done, 100)
        if (alive.current) { setResult(done); setHidden(false) }
        return
      }
      if (alive.current) setError('စာသား ပြောင်းနေတာ ကြာနေတယ်။ ခဏနေမှ ထပ်နှိပ်ပါ။')
    } catch (e) {
      if (alive.current) setError(transcribeError(e))
    } finally {
      busyRef.current = false
      if (alive.current) setBusy(false)
    }
  }

  const rate = async (good: boolean) => {
    // Latch: two-finger good+bad both saw rated===null and sent
    // contradictory ratings for the same transcript.
    if (!result || rateRef.current) return
    rateRef.current = true
    setRated(good)
    try {
      await client.call({
        _: 'messages.rateTranscribedAudio',
        peer: msg.chat.inputPeer,
        msgId: msg.id,
        transcriptionId: result.transcriptionId as never,
        good,
      })
    } catch {
      rateRef.current = false
      if (alive.current) setRated(null)
    }
  }

  if (!result && !busy && !error) {
    return (
      <button type="button" className="transcribe-btn" onClick={() => void run()}>
        <IconText /> စာသားပြောင်းမယ်
      </button>
    )
  }
  return (
    <div className="transcribe-box">
      {busy && (
        <p className="transcribe-note">
          {partial ? partial : 'စာသား ပြောင်းနေတယ်…'}
        </p>
      )}
      {error && (
        <>
          <p className="transcribe-note">{error}</p>
          <button type="button" className="transcribe-btn" onClick={() => void run()}>
            <IconText /> ထပ်စမ်းမယ်
          </button>
        </>
      )}
      {result && !hidden && (
        <>
          <p className="transcribe-text">
            {result.text || '(အသံထဲက စာသား မကြားရဘူး)'}
          </p>
          {typeof result.trialRemainsNum === 'number' && (
            <p className="transcribe-note">
              အခမဲ့ စမ်းသပ်ခွင့် {result.trialRemainsNum} ကြိမ် ကျန်သေးတယ်။
            </p>
          )}
          <div className="transcribe-actions">
            <button type="button" className="transcribe-btn" aria-label="စာသား ကူးမယ်"
              disabled={!result.text}
              onClick={() => {
                void (async () => {
                  try {
                    if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
                    await navigator.clipboard.writeText(result.text)
                    if (!alive.current) return
                    setCopyError(false)
                    setCopied(true)
                    setTimeout(() => { if (alive.current) setCopied(false) }, 1500)
                  } catch {
                    // Was silent: no clipboard API / denied permission
                    // looked exactly like a successful copy.
                    if (alive.current) setCopyError(true)
                  }
                })()
              }}>
              <IconCopy /> {copied ? 'ကူးပြီးပြီ' : 'ကူးမယ်'}
            </button>
            <button type="button" className={`transcribe-btn${rated === true ? ' transcribe-rated' : ''}`}
              aria-label="စာသား မှန်တယ်" aria-pressed={rated === true}
              disabled={rated !== null} onClick={() => void rate(true)}>
              <IconThumb />
            </button>
            <button type="button" className={`transcribe-btn${rated === false ? ' transcribe-rated' : ''}`}
              aria-label="စာသား မှားတယ်" aria-pressed={rated === false}
              disabled={rated !== null} onClick={() => void rate(false)}>
              <IconThumb down />
            </button>
            <button type="button" className="transcribe-btn" onClick={() => setHidden(true)}>
              ဖျောက်မယ်
            </button>
          </div>
          {copyError && (
            <p className="transcribe-note">ကူးလို့မရဘူး။ စာသားကို ဖိထားပြီး ကူးပါ။</p>
          )}
        </>
      )}
      {result && hidden && (
        <button type="button" className="transcribe-btn" onClick={() => setHidden(false)}>
          <IconText /> စာသား ပြမယ်
        </button>
      )}
    </div>
  )
}
