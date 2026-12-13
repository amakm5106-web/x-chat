/* Pure helpers for the generic sheets (overlays.tsx) — unit-testable
   without React or mtcute. */

export interface ForwardTarget {
  peerId: number
  name: string
  username?: string | null
}

/* Forward targets: main dialogs first, then archived ones not already
   listed. The picker used to receive only the main list, so a chat the
   user had archived could never be picked as a forward target even
   though it is a perfectly valid destination. */
export function forwardTargets<T extends ForwardTarget>(
  main: readonly T[], archived: readonly T[] | null | undefined,
): T[] {
  if (!archived || archived.length === 0) return [...main]
  const seen = new Set(main.map((d) => d.peerId))
  return [...main, ...archived.filter((d) => !seen.has(d.peerId))]
}

/* Search matches the display name or the @username (with or without
   the @). Same-named chats were indistinguishable and unfindable by
   the username the user actually remembers. */
export function filterForwardTargets<T extends ForwardTarget>(
  list: readonly T[], query: string,
): T[] {
  const q = query.trim().toLowerCase().replace(/^@+/, '')
  if (!q) return [...list]
  return list.filter((d) =>
    d.name.toLowerCase().includes(q)
    || (d.username != null && d.username.toLowerCase().includes(q)))
}

export const FORWARD_PAGE = 60

/* The picker rendered every loaded dialog at once (hundreds of rows
   with avatars) — window it like the folder/contact pick lists. */
export function windowForwardTargets<T>(
  list: readonly T[], limit: number,
): { shown: T[]; hasMore: boolean } {
  const cap = Math.max(0, limit)
  return { shown: list.slice(0, cap), hasMore: list.length > cap }
}

/* Self-destruct / view-once media only exists in private chats with a
   human. The preview sheet offered the chips in groups, channels, bot
   chats and Saved Messages too, where Telegram cannot honour them —
   the user believed the photo would vanish when it would not. */
export function mediaTtlAllowed(peer: {
  type: string; isBot?: boolean; isSelf?: boolean
} | null | undefined): boolean {
  return !!peer && peer.type === 'user' && !peer.isBot && !peer.isSelf
}

/* Shared-media history is only readable for a user, a chat we belong
   to, or a public chat (has a username). A private chat we have not
   joined returned an empty history, and the section showed a false
   "nothing yet" instead of being hidden. */
export function sharedMediaAllowed(peer: {
  type: string; isMember?: boolean; username?: string | null
} | null | undefined): boolean {
  if (!peer) return false
  if (peer.type === 'user') return true
  return !!peer.isMember || !!peer.username
}

/* Which peer-info edit steps a save must send, from a snapshot taken
   when Save was pressed. The description step is skipped unless the
   full info actually loaded ('ready'): on a load error the baseline
   is '' and the field is empty, so comparing them would let a typed
   description overwrite the real, unseen one on the server. Title,
   username and photo baselines come from the peer itself, so those
   steps stay saveable on error. */
/* Stored quick replies: junk rows dropped, duplicate ids keep the
   first row only. Duplicates (corrupt/merged storage) shared one
   React key and edit/delete hit every copy at once. Returns null
   when the stored value is not a list at all (caller uses defaults);
   an empty list is a real user choice and stays empty. */
export interface QuickReplyRow { id: string; title: string; text: string }
export function sanitizeQuickReplies(raw: unknown): QuickReplyRow[] | null {
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  const out: QuickReplyRow[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const row = r as { id?: unknown; title?: unknown; text?: unknown }
    if (typeof row.text !== 'string' || !row.text.trim()) continue
    const id = String(row.id ?? row.text)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ id, title: typeof row.title === 'string' ? row.title : '', text: row.text })
  }
  return out
}

export const MAX_SAVED_TAGS = 12

/* Adding a tag: 'duplicate' and 'full' must be told to the user.
   The sheet used to slice to the cap silently, so the 13th tag
   vanished while the draft cleared as if it had been added. */
export function tagAddCheck(
  mine: readonly string[], tag: string,
): 'ok' | 'duplicate' | 'full' {
  if (mine.includes(tag)) return 'duplicate'
  if (mine.length >= MAX_SAVED_TAGS) return 'full'
  return 'ok'
}

export interface PeerEditSavePlan {
  title: boolean; description: boolean; username: boolean; photo: boolean
}
export function peerEditSavePlan(s: {
  title: string; description: string; username: string; hasPhoto: boolean
  savedTitle: string; savedDescription: string; savedUsername: string
  fullState: 'loading' | 'ready' | 'error'
}): PeerEditSavePlan {
  return {
    title: s.title !== s.savedTitle,
    description: s.fullState === 'ready' && s.description !== s.savedDescription,
    username: s.username !== s.savedUsername,
    photo: s.hasPhoto,
  }
}

/* Deleting a poll answer must keep the quiz correct-answer marker on
   the same answer. The old code only reset when the marker was past
   the new end (to 0), so deleting an answer before the correct one
   silently moved the marker to the next answer, and deleting the
   last answer while it was correct left it out of range (send
   disabled, nothing highlighted). Deleting the correct answer
   itself returns -1 = none picked, so the user re-picks instead of
   the next answer quietly becoming "correct". */
export function pollCorrectAfterDelete(
  correct: number, deleted: number, newLength: number,
): number {
  if (correct < 0 || newLength <= 0) return -1
  if (deleted < correct) return correct - 1
  if (deleted === correct) return -1
  return Math.min(correct, newLength - 1)
}

/* Duplicate poll answers (after trim, case-insensitive) are rejected
   by the server with a generic error; catch them in the sheet. */
export function pollHasDuplicateAnswers(answers: readonly string[]): boolean {
  const seen = new Set<string>()
  for (const a of answers) {
    const k = a.trim().toLowerCase()
    if (!k) continue
    if (seen.has(k)) return true
    seen.add(k)
  }
  return false
}
