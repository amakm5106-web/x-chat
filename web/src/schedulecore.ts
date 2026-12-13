/* Pure helpers for scheduled messages. All wall-clock input/output in
   the schedule UI is Asia/Yangon (UTC+6:30, no DST), whatever timezone
   the device itself is in — the sheet note promises Yangon times. */

/** "Send when online" sentinel: schedule_date 0x7ffffffe (seconds).
    mtcute editMessage takes scheduleDate as Date | ms number. */
export const ONLINE_SCHEDULE_MS = 2147483646 * 1000

export function isOnlineScheduledDate(date: Date): boolean {
  return date.getTime() >= ONLINE_SCHEDULE_MS - 1000
}

/** datetime-local value showing `date` in Yangon wall time. */
export function yangonInputValue(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Yangon', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/** Parse a datetime-local value as Yangon wall time (not device-local).
    Returns null for malformed or impossible dates (e.g. Feb 30). */
export function parseYangonInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!m) return null
  const [, y, mo, d, h, mi] = m.map(Number)
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null
  const date = new Date(Date.UTC(y, mo - 1, d, h - 6, mi - 30))
  // Round-trip catches overflow dates Date.UTC would silently roll over.
  return yangonInputValue(date) === value ? date : null
}

/** 09:00 Yangon, `addDays` after the Yangon date of `now`. */
export function yangonMorning(addDays: number, now: Date): Date {
  const [y, mo, d] = yangonInputValue(now).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, d + addDays, 9 - 6, -30))
}

export type SchedulePreset = 'hour' | 'tomorrow' | 'week'

/** Preset instant computed fresh at tap time, so a sheet left open
    past the hour never schedules into the past. */
export function schedulePresetDate(kind: SchedulePreset, now: Date): Date {
  if (kind === 'hour') return new Date(now.getTime() + 60 * 60000)
  return yangonMorning(kind === 'tomorrow' ? 1 : 7, now)
}

/** Custom pick: Yangon wall time, must be at least 30s ahead. */
export function parseCustomSchedule(value: string, now: Date): Date | null {
  const date = parseYangonInput(value)
  return date && date.getTime() >= now.getTime() + 30000 ? date : null
}

/** Edit-save schedule: an unchanged time keeps the original instant
    even inside the 30s guard (text-only edit just before send time
    must not force a new time); a changed time must be future. */
export function resolveEditScheduleDate(
  input: string, original: Date, now: Date,
): Date | null {
  if (input === yangonInputValue(original)) return original
  return parseCustomSchedule(input, now)
}

/** Edit-save text validation. A media caption caps at 2048 (Premium;
    the server still rejects over 1024 without it), a plain message at
    4096 — the old check let a 4096-char caption through to a server
    error, and counted padding spaces the send path trims. Returns a
    Burmese error or null. */
export function scheduledEditTextError(hasMedia: boolean, text: string): string | null {
  const len = text.trim().length
  if (!hasMedia && len === 0) return 'စာသား အလွတ် ထားလို့ မရဘူး။'
  if (hasMedia && len > 2048)
    return 'စာသား အရမ်းရှည်နေတယ် — caption က စာလုံး ၂၀၄၈ လုံးအထိပဲ ရတယ်။'
  if (!hasMedia && len > 4096)
    return 'စာသား အရမ်းရှည်နေတယ် — စာလုံး ၄၀၉၆ လုံးအထိပဲ ရတယ်။'
  return null
}

/** An edit/confirm selection whose row vanished (sent at its time,
    deleted on another device) must not linger: no form is visible,
    yet its Back layer would swallow a Back press doing nothing. */
export function pruneScheduledSelection(
  selectedId: number | null, itemIds: readonly number[],
): number | null {
  return selectedId !== null && itemIds.includes(selectedId) ? selectedId : null
}
