/* Pure helpers for rendering message text (bubbles).
   No mtcute imports so node tests can load this directly. */

export interface RichEntity {
  offset: number
  length: number
  kind: string
  url?: string
  emojiId?: string
}

export interface RichNode {
  /* null = plain text run */
  entity: RichEntity | null
  start: number
  end: number
  children: RichNode[]
}

/* Build a containment tree from flat entities.
   Telegram entities nest (bold link, italic inside bold, spoiler
   over a mention…); the old renderer skipped every entity that
   started inside an earlier one, so nested formatting vanished and
   a bold-wrapped link/mention was not tappable at all.
   Partial overlaps (rare, malformed) are clipped to the parent. */
export function entityTree(entities: RichEntity[], textLength: number): RichNode[] {
  const clean = entities
    .filter((e) => e.length > 0 && e.offset < textLength && e.offset + e.length > 0)
    .map((e) => {
      const start = Math.max(0, e.offset)
      const end = Math.min(textLength, e.offset + e.length)
      return { ...e, offset: start, length: end - start }
    })
    .filter((e) => e.length > 0)
    /* exact duplicates (same kind+span) add nothing */
    .filter((e, i, all) => all.findIndex((x) =>
      x.kind === e.kind && x.offset === e.offset && x.length === e.length) === i)
    /* outer first: earlier start, then longer span */
    .sort((a, b) => a.offset - b.offset || b.length - a.length)

  const root: RichNode = { entity: null, start: 0, end: textLength, children: [] }
  const stack: RichNode[] = [root]
  for (const e of clean) {
    const start = e.offset
    const end = e.offset + e.length
    /* pop until the top fully contains this entity (or is root) */
    while (stack.length > 1) {
      const top = stack[stack.length - 1]
      if (start >= top.start && start < top.end) break
      stack.pop()
    }
    const parent = stack[stack.length - 1]
    if (start < parent.start || start >= parent.end) continue
    /* exact duplicate of the parent span+kind adds nothing */
    if (parent.entity && parent.entity.kind === e.kind
      && parent.start === start && parent.end === end) continue
    const node: RichNode = {
      entity: e, start, end: Math.min(end, parent.end), children: [],
    }
    if (node.end <= node.start) continue
    /* a sibling starting before this one already claimed the text:
       clip this entity to start after it, drop if nothing remains */
    const prev = parent.children[parent.children.length - 1]
    if (prev && node.start < prev.end) {
      node.start = prev.end
      if (node.end <= node.start) continue
    }
    parent.children.push(node)
    stack.push(node)
  }
  return root.children
}

export interface AutoSegment {
  kind: 'text' | 'url' | 'hashtag' | 'mention'
  text: string
}

const TRAILING_PUNCT = new Set([...'.,;:!?၊။…\'"»›)]}>'])
const OPEN_TO_CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}' }

/* Trim sentence punctuation glued to the end of a bare URL:
   "ကြည့် https://x.com/a။" / "(https://x.com/a)" — the old regex
   swallowed 。/။/')' into the href. Balanced brackets that are
   part of the URL (Wikipedia-style) are kept. */
export function trimUrlTail(url: string): string {
  let end = url.length
  while (end > 0) {
    const ch = url[end - 1]
    if (TRAILING_PUNCT.has(ch)) {
      if (ch === ')' || ch === ']' || ch === '}') {
        const open = Object.keys(OPEN_TO_CLOSE).find((o) => OPEN_TO_CLOSE[o] === ch)!
        const slice = url.slice(0, end)
        const opens = slice.split(open).length - 1
        const closes = slice.split(ch).length - 1
        if (opens >= closes) break /* balanced: part of the URL */
      }
      end--
    } else break
  }
  return url.slice(0, end)
}

/* \p{M} matters: Burmese vowel signs/medials are combining marks,
   without them #မြန်မာ truncated to #မ */
const AUTO_RE = /https?:\/\/[^\s]+|#[\p{L}\p{M}\p{N}_]+|@[a-zA-Z][a-zA-Z0-9_]{3,}/gu
const WORD_CHAR = /[\p{L}\p{N}_]/u

/* Split plain text (no entities) into text/url/hashtag/mention runs.
   A '#' or '@' glued to a word is not a tag/mention: "user@gmail.com"
   used to render "@gmail" as a mention button and break the email,
   "C#code" became a hashtag. */
export function splitAutolinks(text: string): AutoSegment[] {
  const out: AutoSegment[] = []
  let pos = 0
  for (const m of text.matchAll(AUTO_RE)) {
    const raw = m[0]
    const start = m.index
    if (start < pos) continue
    const isUrl = raw.startsWith('http')
    if (!isUrl && start > 0 && WORD_CHAR.test(text[start - 1])) continue
    const seg = isUrl ? trimUrlTail(raw) : raw
    if (!seg) continue
    if (start > pos) out.push({ kind: 'text', text: text.slice(pos, start) })
    out.push({
      kind: isUrl ? 'url' : raw.startsWith('#') ? 'hashtag' : 'mention',
      text: seg,
    })
    pos = start + seg.length
  }
  if (pos < text.length) out.push({ kind: 'text', text: text.slice(pos) })
  return out
}
