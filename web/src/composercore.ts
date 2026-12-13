/* Pure composer helpers. No mtcute/React imports so node tests can
   load this directly (same pattern as navcore/richcore). */

/**
 * Filter text for the bot-command panel. Only a bare "/partial" draft
 * filters the list: opening the panel from the bot menu button while
 * an ordinary draft ("hello") was typed used to filter by that draft,
 * match nothing, and the panel silently never appeared.
 */
export function botCommandFilter(draft: string): string {
  const t = draft.trim()
  return /^\/[\w]*$/.test(t) ? t : ''
}

/**
 * Draft to restore when the media-preview sheet is cancelled. The
 * caption starts as the composer draft, so cancelling must hand the
 * (possibly edited) caption back instead of dropping the edits and
 * resurrecting the pre-attach text. A blank caption clears the draft.
 */
export function draftAfterCaptionCancel(caption: string): string {
  return caption.trim() ? caption : ''
}

/**
 * The reply target to attach to a send in `peerId`, or null. A reply
 * picked in another chat must never ride along (message ids are only
 * unique per chat, so a stale target would reply to a random message
 * with the same id in this chat).
 */
export function replyForPeer<T extends { chat: { id: number } }>(
  reply: T | null, peerId: number,
): T | null {
  return reply && reply.chat.id === peerId ? reply : null
}

/** Identity of a bot reply keyboard: message ids repeat across chats,
    so hiding one chat's keyboard must not hide another chat's. */
export function replyKeyboardKey(peerId: number, msgId: number): string {
  return `${peerId}:${msgId}`
}

/**
 * Draft after a scheduled send fails. The failed text must come back
 * even if the user already typed a new draft in that chat while the
 * request was in flight (the old code kept the new draft and silently
 * dropped the scheduled text). Failed text goes first: it was written
 * first. Identical text is not duplicated.
 */
export function restoredDraftAfterFailure(current: string | undefined, failed: string): string {
  if (!current?.trim()) return failed
  if (current.trim() === failed.trim()) return current
  return `${failed}\n${current}`
}

/**
 * Whether a failed edit/schedule may re-arm its composer context
 * (editing target / reply bar). Only in the same chat and only when
 * the user has not since started editing or replying to something
 * else — restoring blindly clobbered that newer context and lost its
 * text. When this is false the caller preserves the text as a draft
 * instead (restoredDraftAfterFailure).
 */
export function canRestoreComposerContext(args: {
  sameChat: boolean; hasEditing: boolean; hasReply: boolean
}): boolean {
  return args.sameChat && !args.hasEditing && !args.hasReply
}

/**
 * Whether a delete update removes the message the composer is editing
 * or replying to. Channel deletes carry the channel id (message ids
 * repeat across chats); other deletes have no channel id. Leaving a
 * deleted target armed made every edit-save fail and re-arm itself,
 * and replies quote a message that no longer exists.
 */
export function isDeletedComposerTarget(
  target: { id: number; chatId: number } | null,
  deletedIds: ReadonlySet<number>,
  channelId: number | null,
): boolean {
  return !!target && deletedIds.has(target.id)
    && (channelId === null || channelId === target.chatId)
}

/**
 * Whether composer overlays (attach/poll/contact/quick/effect sheets,
 * media preview, schedule picker, recorders) must be dropped when a
 * chat opens. They capture no peer: their send handlers read the
 * currently selected chat, so a sheet opened in chat A and left up
 * while a notification/deep link opened chat B sent A's file, poll,
 * contact or scheduled draft into B. Reopening the same chat keeps
 * them (the sheet still belongs there).
 */
export function shouldClearComposerOverlays(
  currentPeerId: number | null, nextPeerId: number,
): boolean {
  return currentPeerId !== nextPeerId
}

/**
 * Whether a failed inline-bot send may put its "@bot query" draft
 * back. The draft is cleared before sending; on failure it was lost
 * entirely. Restore only in the same chat and only when the user has
 * not typed a newer draft meanwhile.
 */
export function shouldRestoreInlineDraft(args: {
  sameChat: boolean; currentDraft: string
}): boolean {
  return args.sameChat && !args.currentDraft.trim()
}

/**
 * Toggle a formatting mark around the composer selection. Tapping
 * Bold on already-bold text used to wrap it again (***text***),
 * which parsed as bold "*text" plus a stray star instead of
 * removing the bold. Unwrap when the selection itself carries the
 * mark or the mark sits immediately around it; otherwise wrap
 * (inserting the placeholder for an empty selection). A lone '*'
 * next to another '*' is bold, not italic, so italic never unwraps
 * one star out of a '**' pair.
 */
export function toggleFormatMark(
  draft: string, start: number, end: number, mark: string,
  placeholder = 'စာသား',
): { text: string; selStart: number; selEnd: number } {
  const lo = Math.max(0, Math.min(start, draft.length))
  const hi = Math.max(lo, Math.min(end, draft.length))
  const selected = draft.slice(lo, hi)
  const m = mark.length
  const starPair = (at: number) => mark === '*' && draft[at] === '*'
  // Selection includes the marks: **text** selected whole.
  if (selected.length > 2 * m && selected.startsWith(mark)
    && selected.endsWith(mark)
    && !(mark === '*' && (selected[1] === '*' || selected[selected.length - 2] === '*'))) {
    const inner = selected.slice(m, -m)
    return {
      text: draft.slice(0, lo) + inner + draft.slice(hi),
      selStart: lo, selEnd: lo + inner.length,
    }
  }
  // Marks sit around the selection: **|text|** (cursor may be empty).
  if (lo >= m && draft.slice(lo - m, lo) === mark
    && draft.slice(hi, hi + m) === mark
    && !starPair(lo - m - 1) && !starPair(hi + m)) {
    return {
      text: draft.slice(0, lo - m) + selected + draft.slice(hi + m),
      selStart: lo - m, selEnd: hi - m,
    }
  }
  const inner = selected || placeholder
  return {
    text: draft.slice(0, lo) + mark + inner + mark + draft.slice(hi),
    selStart: lo + m, selEnd: lo + m + inner.length,
  }
}

/**
 * Whether a send consumes the composer draft. A plain send does; an
 * override send (bot command / reply keyboard / quick reply) only
 * does when the draft is the "/partial" it came from. With an
 * ordinary draft typed, the override used to still clear the reply
 * target, the link-preview toggle and the typing indicator that
 * belonged to that preserved draft.
 */
export function sendClearsDraft(args: {
  editing: boolean; override: boolean; draft: string
}): boolean {
  if (args.editing) return false
  return !args.override || args.draft.trim().startsWith('/')
}
