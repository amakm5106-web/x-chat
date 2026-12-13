import { useEffect, useRef, useState } from 'react'
import { IconClose, IconLock } from './ui'
import type { TgClient } from './telegram'

/* Message effects: pick an effect for the next text message.
   The list comes from Telegram (getAvailableMessageEffects) and is
   cached for the session; sending passes the effect id to sendText.
   All UI text Burmese; thin line icons only (the effect glyph itself
   is Telegram content, like a reaction). */

export type EffectItem = Awaited<ReturnType<TgClient['getAvailableMessageEffects']>>[number]
export interface PickedEffect { id: EffectItem['id']; emoji: string }

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconSparkle = () => (
  <svg {...ip} aria-hidden="true">
    <path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7Z" />
    <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" />
  </svg>
)

/* Cache is per client: after logout/login as another account the
   sheet used to await the previous (disconnected) client's in-flight
   request, which could hang on the loading spinner forever with no
   retry, or serve the old session's list. */
let cached: { client: TgClient; list: EffectItem[] } | null = null
let inflight: { client: TgClient; promise: Promise<EffectItem[]> } | null = null

function loadEffects(client: TgClient): Promise<EffectItem[]> {
  if (cached?.client === client) return Promise.resolve(cached.list)
  if (inflight?.client !== client) {
    const promise = client.getAvailableMessageEffects()
      .then((list) => { cached = { client, list }; return list })
      .finally(() => { if (inflight?.promise === promise) inflight = null })
    inflight = { client, promise }
  }
  return inflight.promise
}

export function EffectSheet({ client, isPremium, picked, onPick, onClose }: {
  client: TgClient
  isPremium: boolean
  picked: PickedEffect | null
  onPick: (effect: PickedEffect | null) => void
  onClose: () => void
}) {
  const [list, setList] = useState<EffectItem[] | null>(
    cached?.client === client ? cached.list : null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  /* One pick per sheet: close is by state, so a same-tick two-finger
     tap on two effects (or none + an effect) ran both picks. */
  const pickedRef = useRef(false)
  const pick = (effect: PickedEffect | null) => {
    if (pickedRef.current) return
    pickedRef.current = true
    onPick(effect)
    onClose()
  }

  useEffect(() => {
    let alive = true
    setFailed(false)
    loadEffects(client)
      .then((items) => { if (alive) setList(items) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [client, attempt])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="မက်ဆေ့ချ် effect ရွေးမယ်">
        <div className="sheet-head">
          <strong>မက်ဆေ့ချ် effect</strong>
          <button type="button" className="icon-btn" aria-label="ပိတ်မယ်" onClick={onClose}><IconClose /></button>
        </div>
        <p className="sheet-note">
          ရွေးထားတဲ့ effect နဲ့ နောက်ပို့မယ့် မက်ဆေ့ချ်မှာ အန်နီမေးရှင်း ပြမယ်။
          တစ်ခါပို့ပြီးရင် အလိုအလျောက် ပျောက်သွားမယ်။
        </p>
        <button type="button" className={`effect-none${picked ? '' : ' active'}`}
          aria-pressed={!picked}
          onClick={() => pick(null)}>
          effect မပါဘဲ ပို့မယ်
        </button>
        {failed ? (
          <>
            <p className="sheet-note" role="alert">Effect စာရင်း ယူလို့မရဘူး။ အင်တာနက် စစ်ပြီး ထပ်ကြိုးစားပါ။</p>
            <button type="button" className="effect-none" onClick={() => setAttempt((v) => v + 1)}>
              ထပ်ကြိုးစားမယ်
            </button>
          </>
        ) : !list ? (
          <div className="effect-loading" role="status" aria-label="Effect တွေ ယူနေတယ်">
            <div className="spinner" aria-hidden="true" />
            <span>Effect တွေ ယူနေတယ်…</span>
          </div>
        ) : list.length === 0 ? (
          <p className="sheet-note">သုံးလို့ရတဲ့ effect မရှိသေးဘူး။</p>
        ) : (
          <div className="effect-grid" role="group" aria-label="Effect များ">
            {list.map((item) => {
              const locked = item.isPremiumRequired && !isPremium
              const active = !!picked && picked.id.toString() === item.id.toString()
              return (
                <button key={item.id.toString()} type="button"
                  className={`effect-cell${active ? ' active' : ''}${locked ? ' locked' : ''}`}
                  disabled={locked}
                  aria-pressed={active}
                  aria-label={locked ? `${item.emoji} effect (Premium လိုတယ်)` : `${item.emoji} effect`}
                  title={locked ? 'Premium လိုတယ်' : undefined}
                  onClick={() => pick({ id: item.id, emoji: item.emoji })}>
                  <span className="effect-emoji" aria-hidden="true">{item.emoji}</span>
                  {locked && <span className="effect-lock" aria-hidden="true"><IconLock /></span>}
                </button>
              )
            })}
          </div>
        )}
        {!isPremium && list && list.some((i) => i.isPremiumRequired) && (
          <p className="sheet-note">သော့ခတ်ထားတာတွေက Premium အကောင့်မှ သုံးလို့ရမယ်။</p>
        )}
      </div>
    </div>
  )
}
