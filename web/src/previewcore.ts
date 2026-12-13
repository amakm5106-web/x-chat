/* Pure preview-masking rules, kept apart from telegram.ts so they can
   be unit-tested without the mtcute client. Telegram's service chat
   (777000) sends login codes; no preview surface (chat list, search
   results, notifications, pinned bar, reply/quote snippets, boot
   cache) may ever show the digits. The message bubble inside the
   service chat itself still shows the full text, like official apps. */

export const SERVICE_PEER_ID = 777000

export function isServicePeer(chatId: number | null | undefined, senderId?: number | null): boolean {
  return chatId === SERVICE_PEER_ID || senderId === SERVICE_PEER_ID
}

/** Mask every run of 4+ digits (allowing space/dash/dot separators
    between digits, e.g. "12 345" or "123-45") in service text. */
export function maskServiceText(text: string): string {
  return text.replace(/\d(?:[ .-]?\d){3,}/g, '••••')
}

/** Preview text for a message-like shape: masked for the service
    chat, untouched otherwise. Caller supplies the media label. */
export function maskedPreviewText(
  text: string | null | undefined,
  chatId: number | null | undefined,
  senderId?: number | null,
): string {
  const t = (text ?? '').trim()
  if (!t) return ''
  return isServicePeer(chatId, senderId) ? maskServiceText(t) : t
}
