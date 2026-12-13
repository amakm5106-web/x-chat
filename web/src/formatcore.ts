import type { tl } from '@mtcute/web'

type EntityKind =
  | 'messageEntityBold' | 'messageEntityItalic' | 'messageEntityCode'
  | 'messageEntityUnderline' | 'messageEntityStrike' | 'messageEntitySpoiler'

const PATTERNS: { mark: string; kind: EntityKind }[] = [
  { mark: '**', kind: 'messageEntityBold' },
  { mark: '||', kind: 'messageEntitySpoiler' },
  { mark: '~~', kind: 'messageEntityStrike' },
  { mark: '__', kind: 'messageEntityUnderline' },
  { mark: '`', kind: 'messageEntityCode' },
  { mark: '*', kind: 'messageEntityItalic' },
]

/* Find the closing mark for an opener at `i`, or -1. A single '*'
   (italic) must skip over '**bold**' spans inside it instead of
   closing on their first star; a '**' closer that is really the
   last two stars of '***' (bold+italic) shifts by one so the inner
   italic keeps its closing star. */
function findClosing(s: string, i: number, mark: string): number {
  const from = i + mark.length
  if (mark === '*') {
    let j = from
    while (j < s.length) {
      if (s[j] !== '*') { j += 1; continue }
      if (s[j + 1] === '*') {
        const boldEnd = s.indexOf('**', j + 2)
        if (boldEnd > j + 2) { j = boldEnd + 2; continue }
        return j
      }
      return j > from ? j : -1
    }
    return -1
  }
  const end = s.indexOf(mark, from)
  if (end <= from) return -1
  if (mark === '**' && s[end + 2] === '*') return end + 1
  return end
}

function parseSegment(s: string, depth = 0): { text: string; entities: tl.TypeMessageEntity[] } {
  /* A pasted wall of nested marks must not blow the stack. */
  if (depth > 32) return { text: s, entities: [] }
  const entities: tl.TypeMessageEntity[] = []
  let out = ''
  let i = 0
  while (i < s.length) {
    let matched = false
    for (const p of PATTERNS) {
      if (!s.startsWith(p.mark, i)) continue
      const end = findClosing(s, i, p.mark)
      if (end < 0) continue
      const innerRaw = s.slice(i + p.mark.length, end)
      /* Code is literal: marks inside backticks stay visible text.
         Every other mark recurses, so **bold *italic*** and
         *italic **bold** end* keep both entities instead of
         leaving the inner marks as literal characters. */
      const inner = p.kind === 'messageEntityCode'
        ? { text: innerRaw, entities: [] as tl.TypeMessageEntity[] }
        : parseSegment(innerRaw, depth + 1)
      entities.push({ _: p.kind, offset: out.length, length: inner.text.length })
      for (const e of inner.entities)
        entities.push({ ...e, offset: e.offset + out.length })
      out += inner.text
      i = end + p.mark.length
      matched = true
      break
    }
    if (!matched) {
      out += s[i]
      i += 1
    }
  }
  return { text: out, entities }
}

/* Parse **bold**, *italic*, __underline__, ~~strike~~, ||spoiler||, `code` into entities. */
export function parseFormatting(input: string): { text: string; entities?: tl.TypeMessageEntity[] } {
  const { text, entities } = parseSegment(input)
  return entities.length ? { text, entities } : { text: input }
}
