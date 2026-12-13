/* Contacts A-Z index: section letter per contact + section map over the
   sorted list. Pure helpers (no mtcute import) so they stay testable.
   Bug #31: ~900 contacts had no index at all — finding a name meant
   scrolling the whole windowed list or searching. */

import { graphemes } from './avatarcore.ts'
import { phoneSearchDigits } from './authcore.ts'

/**
 * Section letter for a display name: Latin folds to A-Z, a Burmese name
 * sections under its first consonant (က-ဪ, U+1000-U+102A; combining
 * marks stripped so ကျ/ကြ/ကီ all sit under က), other scripts keep their
 * first grapheme uppercased, digits/symbols/emoji/empty go to '#'.
 */
export function contactInitial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '#'
  const first = graphemes(trimmed)[0] ?? ''
  const base = [...first][0] ?? ''
  if (/[a-z]/i.test(base)) return base.toUpperCase()
  const code = base.codePointAt(0) ?? 0
  if (code >= 0x1000 && code <= 0x102a) return base
  if (/\p{L}/u.test(base)) return first.toUpperCase()
  return '#'
}

/**
 * Does a contact match the search box? Name/@username substring, plus
 * phone digits — but ONLY when the whole query is phone-shaped
 * (digits, +, spaces, dashes, parentheses, dots; Myanmar digits too)
 * and carries at least 3 digits. The old filter extracted digits from
 * ANY query, so searching a name with a digit ("Aung2") or a username
 * matched every contact whose phone contained that digit, and "09"
 * matched nearly every Myanmar number (rewritten to 959…).
 */
export function contactMatchesQuery(
  contact: { displayName: string; username?: string | null; phoneNumber?: string | null },
  query: string,
): boolean {
  const needle = query.trim().replace(/^@/, '').toLowerCase()
  if (!needle) return true
  if (contact.displayName.toLowerCase().includes(needle)) return true
  if ((contact.username ?? '').toLowerCase().includes(needle)) return true
  const raw = query.trim()
  if (!/^\+?[\d၀-၉\s\-().]+$/.test(raw)) return false
  // Count digits as typed, before the 09… -> 959… rewrite inflates it.
  if ((raw.match(/[\d၀-၉]/g) ?? []).length < 3) return false
  const digits = phoneSearchDigits(raw)
  return (contact.phoneNumber ?? '').replace(/\D/g, '').includes(digits)
}

export interface ContactSection {
  letter: string
  /** index of the section's first contact in the sorted list */
  start: number
  count: number
}

/**
 * Sections in first-seen order over an already-sorted list. A letter
 * that recurs non-consecutively (mixed-script sort quirks) merges into
 * its first section so the index rail never shows a letter twice and a
 * rail tap always lands on the first occurrence.
 */
export function contactSections<T extends { displayName: string }>(
  list: T[],
): ContactSection[] {
  const byLetter = new Map<string, ContactSection>()
  list.forEach((c, i) => {
    const letter = contactInitial(c.displayName)
    const existing = byLetter.get(letter)
    if (existing) existing.count += 1
    else byLetter.set(letter, { letter, start: i, count: 1 })
  })
  return [...byLetter.values()]
}

/**
 * Window size needed so a rail tap can scroll to `section`: render the
 * section start plus a page of context below it, never shrink a window
 * the user already grew by scrolling.
 */
export type UsernameCheckState =
  | 'idle' | 'checking' | 'free' | 'taken' | 'invalid' | 'unknown'

/**
 * Classify a failed username-availability probe (getPeer). Only a
 * USERNAME_NOT_OCCUPIED reply proves the name is free — a network or
 * flood error used to paint 'free' too, so the user created the
 * channel believing the name was theirs and only learned otherwise
 * from the post-create warning. Anything unrecognised is 'unknown'
 * (creation stays allowed; the set-username step reports honestly).
 */
export function usernameCheckFromError(rpcText: string): UsernameCheckState {
  if (rpcText.includes('USERNAME_NOT_OCCUPIED')) return 'free'
  if (rpcText.includes('USERNAME_OCCUPIED')
    || rpcText.includes('USERNAME_PURCHASE_AVAILABLE')) return 'taken'
  if (rpcText.includes('USERNAME_INVALID')) return 'invalid'
  return 'unknown'
}

export function windowForSection(
  section: ContactSection,
  currentVisible: number,
  page: number,
  total: number,
): number {
  return Math.min(total, Math.max(currentVisible, section.start + page))
}
