// Pure multi-account rules, kept apart from accountStore.ts so they can be
// unit-tested without localStorage/IndexedDB.

export interface AccountSlotLike {
  slot: string
  label: string
  username: string | null
  phone: string | null
  /* Telegram user id, once known. Already kept in the per-slot
     last-account marker; storing it here lets duplicates be spotted. */
  id?: number
}

export const MAX_ACCOUNTS = 4

/** Stored slot list can be corrupt or hand-edited: keep only well-formed
    entries, first occurrence per slot, coerced field types, capped. */
export function sanitizeAccounts(raw: unknown): AccountSlotLike[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: AccountSlotLike[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const a = item as Record<string, unknown>
    if (typeof a.slot !== 'string' || !a.slot || seen.has(a.slot)) continue
    seen.add(a.slot)
    out.push({
      slot: a.slot,
      label: typeof a.label === 'string' && a.label ? a.label : 'အကောင့်',
      username: typeof a.username === 'string' && a.username ? a.username : null,
      phone: typeof a.phone === 'string' && a.phone ? a.phone : null,
      ...(typeof a.id === 'number' && Number.isFinite(a.id) && a.id > 0 ? { id: Math.trunc(a.id) } : {}),
    })
    if (out.length >= MAX_ACCOUNTS) break
  }
  return out
}

/** Settings rows must not show the full number (profile masks it too). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length <= 3) return '•••'
  return `+••• ••• ${digits.slice(-3)}`
}

/** Every localStorage key that belongs to one slot/account, so removing
    the account leaves nothing behind that could trust-enter or paint the
    removed account's cached rows on a later re-add. accountId is read
    from the slot's last-account marker before anything is deleted. */
export function purgeKeysFor(slot: string, accountId: number): string[] {
  const keys = [
    slot === 'main' ? 'xchat-drafts' : `xchat-drafts-${slot}`,
    `xchat-known-session:${slot}`,
    `xchat-last-account:${slot}`,
  ]
  if (slot === 'main') keys.push('xchat-last-account')
  if (accountId) {
    keys.push(
      `xchat-dialog-cache-v1:${accountId}`,
      `xchat-recent-searches:${accountId}`,
      `xchat-chat-notify:${accountId}`,
      `xchat-phoosar-token-${accountId}`,
      `xchat-phoosar-deleted-${accountId}`,
    )
  }
  return keys
}

/** A slot created by "add account" but never signed into: no label info
    and no known-session marker. It must not be shown as a signed-in
    account, count as a usable switch target, or pile up toward the cap. */
export function isEmptySlot(a: AccountSlotLike, known: boolean): boolean {
  return !known && !a.username && !a.phone
}

/** Other slots holding the SAME account as the active one (signed in
    twice via add-account). They waste a slot, switching shows the same
    account, and removing one purges per-account caches the other still
    uses — so recording the active account drops them. */
export function duplicateSlots(list: AccountSlotLike[], active: string, accountId: number): string[] {
  if (!accountId) return []
  return list.filter((a) => a.slot !== active && a.id === accountId).map((a) => a.slot)
}

/** Add-account is possible below the cap, or at the cap when an abandoned
    empty slot can be reused (the UI must not claim "full, delete one"
    while a reusable empty slot sits in the list). */
export function canAddToList(list: AccountSlotLike[], active: string, knownSlots: ReadonlySet<string>): boolean {
  if (list.length < MAX_ACCOUNTS) return true
  return list.some((a) => a.slot !== active && isEmptySlot(a, knownSlots.has(a.slot)))
}

/** Slot names key the session store: a collision (same millisecond,
    clock moved back) would silently share another account's session. */
export function uniqueSlotName(list: AccountSlotLike[], now: number): string {
  const taken = new Set(list.map((a) => a.slot))
  let slot = `a${now.toString(36)}`
  let n = 1
  while (taken.has(slot)) slot = `a${now.toString(36)}-${n++}`
  return slot
}
