/* Pure passcode helpers (no DOM/storage) so they can be unit-tested. */

export const AUTO_LOCK_CHOICES = [0, 1, 5, 30] as const

/** A corrupt/foreign autoLockMin (NaN, string, negative, huge) must never
 *  mean "never lock": fall back to 5 minutes. Only the offered choices
 *  are honoured. */
export function sanitizeAutoLockMin(value: unknown): number {
  return typeof value === 'number' && (AUTO_LOCK_CHOICES as readonly number[]).includes(value)
    ? value
    : 5
}

/** Foreground idle lock delay. 0 ("ချက်ချင်း") means lock as soon as the
 *  app is hidden; in the foreground it must not re-lock instantly after
 *  unlocking, so there is no idle timer for it. */
export function idleLockMs(autoLockMin: number): number | null {
  const min = sanitizeAutoLockMin(autoLockMin)
  return min === 0 ? null : min * 60_000
}

/** A stored record is only a passcode if salt/hash have the shape
 *  savePasscode writes (hex salt, 64-hex SHA-256). A corrupt record
 *  (number/object salt or hash from foreign writes) could never verify
 *  and would lock the user out forever, so it counts as no passcode. */
export function isPasscodeRecordShape(salt: unknown, hash: unknown): boolean {
  return typeof salt === 'string' && /^[0-9a-f]{16,}$/i.test(salt)
    && typeof hash === 'string' && /^[0-9a-f]{64}$/i.test(hash)
}

/** PIN entry accepts Myanmar digits (၀–၉) like the login screens do,
 *  strips everything else, caps at 8. */
export function normalizePinInput(value: string): string {
  return value
    .replace(/[၀-၉]/g, (d) => String('၀၁၂၃၄၅၆၇၈၉'.indexOf(d)))
    .replace(/\D/g, '')
    .slice(0, 8)
}

/** Failed-attempt lockout: first 4 wrong tries are free, then a wait
 *  that doubles per further failure, capped at 5 minutes. Persisted by
 *  the caller so reloading the page does not reset it. */
export function lockoutDelayMs(fails: number): number {
  if (!Number.isFinite(fails) || fails < 5) return 0
  return Math.min(5 * 60_000, 30_000 * 2 ** (Math.floor(fails) - 5))
}

export function lockoutRemainingMs(until: number, now: number): number {
  return Number.isFinite(until) ? Math.max(0, until - now) : 0
}

/** Foreground playback counts as activity for idle auto-lock: watching
 *  a video/story or listening to voice/music with no taps must not lock
 *  mid-playback. Looping media (animated stickers/GIFs autoplaying in
 *  an open chat) must NOT count, or an open chat would never lock. */
export function playbackCountsAsActivity(media: {
  paused: boolean; ended: boolean; loop: boolean
}): boolean {
  return !media.paused && !media.ended && !media.loop
}

/** Did the passcode itself change between two stored records (added,
 *  removed, or a different salt/hash)? An auto-lock-only change keeps
 *  the same salt/hash and must not lock other tabs. Unparseable records
 *  count as no passcode, matching readPasscode. */
export function passcodeIdentityChanged(
  oldRaw: string | null, newRaw: string | null,
): boolean {
  const identity = (raw: string | null): string | null => {
    if (!raw) return null
    try {
      const rec = JSON.parse(raw) as { salt?: unknown; hash?: unknown }
      return isPasscodeRecordShape(rec.salt, rec.hash)
        ? `${rec.salt as string}:${rec.hash as string}` : null
    } catch { return null }
  }
  return identity(oldRaw) !== identity(newRaw)
}
