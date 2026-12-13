// Pure folder-editor rules, kept apart from folders.tsx so they can be
// unit-tested without pulling in mtcute/React.

export interface FolderFlags {
  contacts: boolean
  nonContacts: boolean
  groups: boolean
  broadcasts: boolean
  bots: boolean
  excludeMuted: boolean
  excludeRead: boolean
  excludeArchived: boolean
}

const INCLUDE_FLAG_KEYS = ['contacts', 'nonContacts', 'groups', 'broadcasts', 'bots'] as const

/* A folder needs something IN it: an include category or picked chats.
   Exclude flags alone (mute/read/archived) used to pass validation and
   create a folder that matches nothing (or that the server rejects). */
export function folderDraftHasInclude(flags: FolderFlags, includeIds: number[]): boolean {
  return includeIds.length > 0 || INCLUDE_FLAG_KEYS.some((k) => flags[k])
}

/* resolvePeerMany answers one slot per id, null when unresolvable.
   Count the nulls so the editor can refuse to save instead of silently
   dropping picked chats from the folder. */
export function countUnresolved<T>(resolved: (T | null)[]): number {
  return resolved.filter((p) => p === null).length
}

/* Picked ids that are not among the loaded dialogs (beyond the loaded
   pages, or archived-not-loaded): they still need a visible row in the
   editor or they can never be un-picked. */
export function unloadedPickedIds(pickedIds: number[], loadedIds: Iterable<number>): number[] {
  const loaded = new Set(loadedIds)
  return pickedIds.filter((id) => !loaded.has(id))
}

/* Window for the pick list: starts at one page, grows by a page per
   "show more" tap, never past the match count. */
export const PICK_PAGE = 60
export function pickWindow(limit: number, total: number): { shown: number; hasMore: boolean } {
  const shown = Math.min(Math.max(limit, 0), total)
  return { shown, hasMore: shown < total }
}

/* Toggle one picked chat. Pure + functional-update friendly: two rows
   tapped in the same tick (multi-touch) must both land — building the
   next draft from a stale closure dropped one of the picks. Picking a
   chat for one side also removes it from the other. */
export function toggleFolderPick(
  includeIds: number[], excludeIds: number[], mode: 'include' | 'exclude', peerId: number,
): { includeIds: number[]; excludeIds: number[] } {
  const flip = (list: number[]) => (list.includes(peerId)
    ? list.filter((x) => x !== peerId) : [...list, peerId])
  const drop = (list: number[]) => list.filter((x) => x !== peerId)
  return mode === 'include'
    ? { includeIds: flip(includeIds), excludeIds: drop(excludeIds) }
    : { includeIds: drop(includeIds), excludeIds: flip(excludeIds) }
}

/* Telegram caps folder titles at 12 characters. Count code points, not
   UTF-16 units: maxLength/slice(0, 12) halved emoji titles (6 emoji max)
   and could split a surrogate pair, sending a lone surrogate. */
export const FOLDER_TITLE_MAX = 12
export function limitFolderTitle(next: string, prev: string): string {
  const nextPts = Array.from(next)
  if (nextPts.length <= FOLDER_TITLE_MAX) return next
  /* An over-long title from another client stays editable: never chop
     it silently on the first keystroke, just don't let it grow. */
  if (Array.from(prev).length > FOLDER_TITLE_MAX) {
    return nextPts.length <= Array.from(prev).length ? next : prev
  }
  return nextPts.slice(0, FOLDER_TITLE_MAX).join('')
}
export function normalizeFolderTitle(raw: string): string {
  return Array.from(raw.trim()).slice(0, FOLDER_TITLE_MAX).join('')
}

/* Pick-list search: name substring, or @username (with or without the
   @) — searching a handle used to find nothing when the display name
   didn't contain it. */
export function pickMatchesQuery(name: string, username: string | null | undefined, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^@/, '')
  if (!q) return true
  if (name.toLowerCase().includes(q)) return true
  return !!username && username.toLowerCase().includes(q)
}

/* Which tabs read the archived list merged into the main one. Every
   custom folder does — even excludeArchived ones: an explicitly
   included/pinned archived chat belongs in the folder (folderMatches
   lets explicit picks override the exclude flags), so withholding the
   archived rows hid exactly those chats. Category matches that are
   archived are still filtered out by folderMatches. */
export function shouldMergeArchived(folder: string, hasActiveCustomFolder: boolean): boolean {
  return folder === 'unread' || hasActiveCustomFolder
}

/* Empty-state for the folder tabs: unread/custom folders also read the
   archived list, so "no chats" must wait for that load too — it used to
   flash (and stick if the archived load was slow) before archived
   matches arrived. */
export function shouldShowFolderEmpty(opts: {
  hasMe: boolean
  dialogsLoading: boolean
  archivedLoading: boolean
  folder: string
  filteredCount: number
}): boolean {
  if (!opts.hasMe || opts.dialogsLoading || opts.filteredCount > 0) return false
  const readsArchived = opts.folder === 'archived' || opts.folder === 'unread'
    || opts.folder.startsWith('custom:')
  return !(readsArchived && opts.archivedLoading)
}
