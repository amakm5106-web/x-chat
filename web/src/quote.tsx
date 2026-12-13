import { quoteDisplay } from './appcore'
import { rewriteTgLinksInText } from './linkcore'
import { previewText, type Message } from './telegram'
import { maskedPreviewText } from './previewcore'

/** Reply quote block inside a bubble: original sender + text, tap jumps
 *  to the original. `original` undefined = not resolved yet (fetch in
 *  flight / not loaded), null = fetched and gone (deleted). */
export function ReplyQuote({ msg, original, fallbackName, onJump }: {
  msg: Message
  original?: Message | null
  fallbackName?: string
  onJump: (original: Message) => void
}) {
  const info = msg.replyToMessage
  if (!info) return null
  const { name, text } = quoteDisplay({
    quoteText: info.quoteText ? maskedPreviewText(info.quoteText, msg.chat?.id, info.sender && 'id' in info.sender ? info.sender.id : null) : info.quoteText,
    senderName: info.sender?.displayName,
    originalName: original?.sender.displayName,
    originalText: original ? previewText(original) : null,
    originalMissing: original === null,
    fallbackName,
  })
  const canJump = !!original
  return (
    <button type="button" className="msg-quote" disabled={!canJump}
      aria-label={name ? `${name} ရဲ့ မက်ဆေ့ချ်ကို ပြန်ဖြေထားတယ်` : 'ပြန်ဖြေထားတဲ့ မက်ဆေ့ချ်'}
      onClick={(e) => { e.stopPropagation(); if (original) onJump(original) }}>
      {name && <span className="msg-quote-name">{name}</span>}
      <span className="msg-quote-text">{rewriteTgLinksInText(text, 'display')}</span>
    </button>
  )
}

/** Optimistic (still sending) reply quote: sender + text captured at send. */
export function TempQuote({ name, text }: { name?: string; text: string }) {
  return (
    <div className="msg-quote">
      {name && <span className="msg-quote-name">{name}</span>}
      <span className="msg-quote-text">{rewriteTgLinksInText(text, 'display')}</span>
    </div>
  )
}
