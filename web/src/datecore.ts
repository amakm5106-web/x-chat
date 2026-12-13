/* One Burmese date/time format for the whole app (bug #26).
   Before this, every surface rolled its own: chat list showed the
   browser locale's "Sat" / "12/05/26", message meta "09:42 PM",
   downloads/live-location "9:42 PM", stories/stats English
   "12 Dec 2026", admin/privacy my-MM numerals, scheduled a my-MM
   short form, and the date separator full Burmese. Same instant,
   five different strings. Everything now goes through here:
     clock        9:42 PM
     date         12 ဒီဇင်ဘာ            (year added when not this year)
     date + year  12 ဒီဇင်ဘာ 2026
     separator    ဒီနေ့ / မနေ့က / စနေ / 12 ဒီဇင်ဘာ
     dialog list  clock / မနေ့က / စနေ / 12 ဒီဇင်ဘာ
   Latin digits throughout, matching the rest of the UI. */

export const MY_WEEKDAYS = [
  'တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ',
]
export const MY_MONTHS = [
  'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
  'ဇူလိုင်', 'သြဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
]

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** Whole calendar days from `date` to `now` (1 = date was yesterday). */
export function dayDiff(date: Date, now: Date = new Date()): number {
  return Math.round((startOfDay(now) - startOfDay(date)) / 86400000)
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** 9:42 PM — no leading zero, same everywhere a clock time shows. */
export function formatClock(date: Date): string {
  const h24 = date.getHours()
  const suffix = h24 < 12 ? 'AM' : 'PM'
  const h = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h}:${String(date.getMinutes()).padStart(2, '0')} ${suffix}`
}

/** 12 ဒီဇင်ဘာ, with the year when it is not the current one
    (or always, for archive/stats/admin rows). */
export function formatDateLabel(
  date: Date, now: Date = new Date(), alwaysYear = false,
): string {
  const year = alwaysYear || date.getFullYear() !== now.getFullYear()
    ? ` ${date.getFullYear()}` : ''
  return `${date.getDate()} ${MY_MONTHS[date.getMonth()]}${year}`
}

/** 12 ဒီဇင်ဘာ 2026 · 9:42 PM — tooltips, sessions, joined dates. */
export function formatDateTimeLabel(date: Date): string {
  return `${formatDateLabel(date, new Date(), true)} · ${formatClock(date)}`
}

/** Burmese label for the date separator pill between message days. */
export function dateSeparatorLabel(date: Date, now: Date = new Date()): string {
  const diff = dayDiff(date, now)
  if (diff === 0) return 'ဒီနေ့'
  if (diff === 1) return 'မနေ့က'
  if (diff >= 2 && diff <= 6) return MY_WEEKDAYS[date.getDay()]
  return formatDateLabel(date, now)
}

/** Chat-list / search-result time: clock today, မနေ့က, weekday this
    week, then the same date label as the separator. Future dates
    (scheduled) say မနက်ဖြန် / the date instead of a bare clock. */
export function formatDialogTime(date: Date, now: Date = new Date()): string {
  const diff = dayDiff(date, now)
  if (diff === 0) return formatClock(date)
  if (diff === 1) return 'မနေ့က'
  if (diff === -1) return 'မနက်ဖြန်'
  if (diff >= 2 && diff <= 6) return MY_WEEKDAYS[date.getDay()]
  return formatDateLabel(date, now)
}

/** Scheduled-send label in Asia/Yangon time, same shapes as above:
    စနေ 12 ဒီဇင်ဘာ · 9:42 PM (year added when not this Yangon year). */
export function formatYangon(date: Date, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Yangon', weekday: 'short',
    day: 'numeric', month: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const weekday = MY_WEEKDAYS[Math.max(0, weekdays.indexOf(get('weekday')))]
  const year = Number(get('year'))
  const nowYear = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Yangon', year: 'numeric',
  }).format(now))
  const yearText = year !== nowYear ? ` ${year}` : ''
  const clock = `${get('hour')}:${get('minute')} ${get('dayPeriod')}`
  return `${weekday} ${get('day')} ${MY_MONTHS[Number(get('month')) - 1]}${yearText} · ${clock}`
}

export interface SepPos { top: number; height: number; label: string }

/**
 * Which day the single floating date pill should name while scrolling
 * (bug #26: every in-flow separator was position:sticky, so all of
 * them stuck at the same top offset and stacked into double pills
 * over the bubbles). The floating pill names the day at the top of
 * the viewport, and stays hidden while that day's own in-flow
 * separator is still visible at the top — never two pills for one day.
 */
export function floatingDateLabel(seps: SepPos[], scrollTop: number): string | null {
  let current: SepPos | null = null
  for (const sep of seps) {
    if (sep.top <= scrollTop + 40) current = sep
    else break
  }
  if (!current) return null
  if (current.top + current.height > scrollTop + 4) return null
  return current.label
}
