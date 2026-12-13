// Pure helpers for voice / round-video recording.

/** Telegram typing actions expire after ~5s; refresh a bit sooner. */
export const RECORD_TICK_MIN_GAP_MS = 3500

/**
 * The recording timer ticks every 200ms. The old check
 * (floor(sec) % 4 === 0) fired ~5 times inside each 4s window, so
 * record_voice / record_round typing actions were spammed. Fire only
 * when the minimum gap since the last tick has passed.
 */
export function recordTickDue(lastTickAt: number, now: number): boolean {
  return now - lastTickAt >= RECORD_TICK_MIN_GAP_MS
}

/**
 * Where a finished recording belongs. The peer is captured when
 * recording starts; conversion (webm->ogg, waveform) is async, so by
 * send time the user may have switched chats. The recording must go
 * to the captured chat, never to whichever chat is open now.
 * 'same' = still in that chat (show the optimistic bubble),
 * 'other' = send to the captured chat without touching this list.
 */
export function recordingTarget(capturedPeerId: number | null, currentPeerId: number | null): 'same' | 'other' | 'none' {
  if (capturedPeerId == null) return 'none'
  return capturedPeerId === currentPeerId ? 'same' : 'other'
}

/**
 * Mic track ended / recorder errored mid-recording (revoked, unplugged,
 * call interruption). If the user already chose send/cancel/schedule,
 * the normal stop flow owns the outcome; otherwise cancel with an
 * error instead of silently recording nothing until the 5-minute cap
 * auto-sends silence.
 */
export function interruptAction(finishing: 'send' | 'cancel' | 'schedule' | null): 'cancel-with-error' | 'ignore' {
  return finishing == null ? 'cancel-with-error' : 'ignore'
}

/**
 * Ogg/Opus (and WebM) blob URLs often report duration === Infinity in
 * Chrome until the file is seeked to the end, so seek/progress gated
 * on a finite element duration never worked for voice notes. Fall
 * back to the duration Telegram sent with the message.
 */
export function effectiveDuration(elementDuration: number, declaredDuration: number): number {
  if (Number.isFinite(elementDuration) && elementDuration > 0) return elementDuration
  return Number.isFinite(declaredDuration) && declaredDuration > 0 ? declaredDuration : 0
}

/**
 * Transcript cache key. Chat/message ids repeat across accounts, so
 * without the account id a transcript fetched under one account was
 * shown (and its text leaked) under another account for the same
 * peer/message ids.
 */
export function transcriptCacheKey(accountId: number | null, chatId: number, msgId: number): string {
  return `${accountId ?? 'anon'}:${chatId}:${msgId}`
}

/** Insert into a Map cache, evicting oldest entries past `max`. */
export function cachePutBounded<K, V>(cache: Map<K, V>, key: K, value: V, max: number): void {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > max) {
    const oldest = cache.keys().next().value as K
    cache.delete(oldest)
  }
}

/**
 * Waveform bar height in px. Server waveform bytes should be 0-31,
 * but a junk/NaN value made the bar vanish or overflow the bubble.
 */
export function barHeightPx(value: number): number {
  const v = Number.isFinite(value) ? Math.min(31, Math.max(0, value)) : 4
  return 4 + (v / 31) * 22
}
