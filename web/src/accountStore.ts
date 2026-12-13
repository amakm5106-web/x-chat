/* Multi-account slots. Each slot has its own local session store in this
   browser; switching just changes the active slot and reloads the app.
   Only display labels are kept here — never codes, passwords or sessions. */

import { sanitizeAccounts, purgeKeysFor, duplicateSlots, isEmptySlot, canAddToList, uniqueSlotName, MAX_ACCOUNTS, type AccountSlotLike } from './accountcore'

export type AccountSlot = AccountSlotLike

const LS_ACCOUNTS = 'xchat-accounts'
const LS_ACTIVE = 'xchat-active-account'
export const MAIN_SLOT = 'main'

export function loadAccounts(): AccountSlot[] {
  try {
    const list = sanitizeAccounts(JSON.parse(localStorage.getItem(LS_ACCOUNTS) ?? '[]'))
    // Backfill ids for slots recorded before the id field existed, from
    // their last-account markers, so duplicate detection sees them.
    for (const a of list) {
      if (!a.id) {
        const id = Number(localStorage.getItem(lastIdKey(a.slot))) || 0
        if (id) a.id = id
      }
    }
    if (list.length > 0) return list
  } catch { /* ignore */ }
  return [{ slot: MAIN_SLOT, label: 'အကောင့် ၁', username: null, phone: null }]
}

function saveAccounts(list: AccountSlot[]): boolean {
  try {
    const raw = JSON.stringify(list)
    localStorage.setItem(LS_ACCOUNTS, raw)
    return localStorage.getItem(LS_ACCOUNTS) === raw
  } catch { return false }
}

/** Switch/add reload into the target slot: only reload when the active
    marker really landed, else the reload silently returns to the old
    account and looks like the tap did nothing. */
function setActiveSlot(slot: string): boolean {
  try {
    localStorage.setItem(LS_ACTIVE, slot)
    return localStorage.getItem(LS_ACTIVE) === slot
  } catch { return false }
}

export function activeSlot(): string {
  try {
    const s = localStorage.getItem(LS_ACTIVE)
    if (s && loadAccounts().some((a) => a.slot === s)) return s
  } catch { /* ignore */ }
  return MAIN_SLOT
}

/** Local session store name for a slot. The first account keeps the
    original store so existing logins are preserved. */
export function storageNameFor(slot: string): string {
  return slot === MAIN_SLOT ? 'unofficial-telegram-web' : `unofficial-telegram-web-${slot}`
}

export function activeStorageName(): string {
  return storageNameFor(activeSlot())
}

/** Drafts are kept per account so they never leak across accounts. */
export function draftsKey(): string {
  const s = activeSlot()
  return s === MAIN_SLOT ? 'xchat-drafts' : `xchat-drafts-${s}`
}

/** Remember who the active slot belongs to (display label only). */
export function recordActiveAccount(label: string, username: string | null, phone: string | null, accountId = 0): void {
  const slot = activeSlot()
  let list = loadAccounts()
  // Same account signed into another slot too: drop the duplicate slot
  // (its session store + slot keys only — per-account caches belong to
  // the account and stay). Slot names are unique, so even if the store
  // delete is blocked by another tab it can never be reused/resurrect.
  for (const dup of duplicateSlots(list, slot, accountId)) {
    try { purgeKeysFor(dup, 0).forEach((k) => localStorage.removeItem(k)) } catch { /* ignore */ }
    try { indexedDB.deleteDatabase(storageNameFor(dup)) } catch { /* ignore */ }
  }
  list = list.filter((a) => !duplicateSlots(list, slot, accountId).includes(a.slot))
  const i = list.findIndex((a) => a.slot === slot)
  const entry: AccountSlot = { slot, label: label || 'အကောင့်', username, phone, ...(accountId ? { id: accountId } : {}) }
  if (i >= 0) list[i] = entry
  else list.push(entry)
  saveAccounts(list)
}

export function hasKnownSessionFor(slot: string): boolean {
  try { return Boolean(localStorage.getItem(knownKey(slot))) } catch { return false }
}

export function canAddAccount(): boolean {
  const list = loadAccounts()
  const known = new Set(list.filter((a) => hasKnownSessionFor(a.slot)).map((a) => a.slot))
  return canAddToList(list, activeSlot(), known)
}

/** Create a fresh slot, make it active and reload into the login screen. */
export function addAccountAndReload(): boolean {
  const list = loadAccounts()
  // Reuse an abandoned never-signed-in slot instead of piling up empties
  // toward the cap.
  const empty = list.find((a) => a.slot !== activeSlot() && isEmptySlot(a, hasKnownSessionFor(a.slot)))
  if (empty) {
    if (!setActiveSlot(empty.slot)) return false
    window.location.reload()
    return true
  }
  if (list.length >= MAX_ACCOUNTS) return false
  const slot = uniqueSlotName(list, Date.now())
  list.push({ slot, label: `အကောင့် ${list.length + 1}`, username: null, phone: null })
  // If the slot list cannot be saved, activating the slot would fall
  // back to main on reload — report instead of a phantom switch.
  if (!saveAccounts(list)) return false
  if (!setActiveSlot(slot)) return false
  window.location.reload()
  return true
}

export function switchAccountAndReload(slot: string): boolean {
  const current = activeSlot()
  if (slot === current) return true
  // Leaving a never-signed-in slot (add-account then back): drop it so it
  // does not linger as a fake signed-in account eating the cap. Main is
  // kept — it owns the original session store.
  if (current !== MAIN_SLOT) {
    const list = loadAccounts()
    const cur = list.find((a) => a.slot === current)
    if (cur && isEmptySlot(cur, hasKnownSessionFor(current))) {
      saveAccounts(list.filter((a) => a.slot !== current))
      try { purgeKeysFor(current, 0).forEach((k) => localStorage.removeItem(k)) } catch { /* ignore */ }
    }
  }
  if (!setActiveSlot(slot)) return false
  window.location.reload()
  return true
}

/** Remove a non-active account from this device: its local session store,
    drafts, trust markers and per-account caches are deleted. The account
    itself is not logged out elsewhere. Resolves false when the session
    store could not be deleted (e.g. another tab holds it open) — the slot
    then stays listed so the user can retry, instead of reporting the
    account gone while its session would resurrect on re-add. */
export function removeAccount(slot: string): Promise<boolean> {
  // Another tab may have switched INTO this slot while Settings sat
  // open: deleting the now-active session store under it is never what
  // the tap meant.
  if (slot === activeSlot()) return Promise.resolve(false)
  // Read the account id before anything is deleted: per-account cache
  // keys are keyed by it. Logout clears the last-account marker, so fall
  // back to the id stored on the slot — otherwise dialog cache and the
  // PhooSar token of a logged-out account survived its removal.
  let accountId = 0
  try { accountId = Number(localStorage.getItem(lastIdKey(slot))) || 0 } catch { /* ignore */ }
  if (!accountId) accountId = loadAccounts().find((a) => a.slot === slot)?.id ?? 0
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.deleteDatabase(storageNameFor(slot))
    } catch { resolve(false); return }
    let settled = false
    req.onsuccess = () => {
      // A blocked delete still completes once the other tab closes,
      // after we already reported failure: finish the purge then too
      // (unless the slot became active meanwhile), instead of leaving
      // a listed slot whose session is gone but markers/caches remain.
      if (slot !== activeSlot()) {
        try { purgeKeysFor(slot, accountId).forEach((k) => localStorage.removeItem(k)) } catch { /* ignore */ }
        const list = loadAccounts().filter((a) => a.slot !== slot)
        saveAccounts(list.length > 0 ? list : [{ slot: MAIN_SLOT, label: 'အကောင့် ၁', username: null, phone: null }])
      }
      if (!settled) { settled = true; resolve(true) }
    }
    req.onerror = () => { if (!settled) { settled = true; resolve(false) } }
    req.onblocked = () => { if (!settled) { settled = true; resolve(false) } }
  })
}

/* Trust-local-session entry: a slot that has signed in before enters the
   app shell immediately on reload; session validation runs in the
   background and only a definitive unauthorized response returns to
   login. The marker is per slot so switching accounts never trusts (or
   shows cached rows of) another account. */
const knownKey = (slot: string) => `xchat-known-session:${slot}`
const lastIdKey = (slot: string) => `xchat-last-account:${slot}`

export function markKnownSession(accountId: number): void {
  try {
    localStorage.setItem(knownKey(activeSlot()), '1')
    localStorage.setItem(lastIdKey(activeSlot()), String(accountId))
    // Legacy key is the main slot's fallback only; writing it for any slot
    // made main trust-enter/paint another account's id.
    if (activeSlot() === MAIN_SLOT) localStorage.setItem('xchat-last-account', String(accountId))
  } catch { /* ignore */ }
}

export function clearKnownSession(): void {
  try {
    localStorage.removeItem(knownKey(activeSlot()))
    localStorage.removeItem(lastIdKey(activeSlot()))
    if (activeSlot() === MAIN_SLOT) localStorage.removeItem('xchat-last-account')
  } catch { /* ignore */ }
}

export function lastKnownAccountId(): number {
  try {
    const perSlot = Number(localStorage.getItem(lastIdKey(activeSlot())))
    if (perSlot) return perSlot
    if (activeSlot() === MAIN_SLOT) return Number(localStorage.getItem('xchat-last-account')) || 0
  } catch { /* ignore */ }
  return 0
}

/** True when this slot has a local session worth trusting for instant
    entry: explicit marker, or (pre-marker installs) a recorded account
    label / legacy last-account id. */
export function hasKnownSession(): boolean {
  try {
    if (localStorage.getItem(knownKey(activeSlot()))) return true
  } catch { /* ignore */ }
  if (lastKnownAccountId()) return true
  const slot = loadAccounts().find((a) => a.slot === activeSlot())
  return Boolean(slot && (slot.username || slot.phone))
}
