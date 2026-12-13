import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, type Message, type Peer, type TgClient } from './telegram'
import { IconChevronDown, IconClose } from './ui'
import { rewriteTgLinksInText } from './linkcore'

export interface BotCommand { command: string; description: string }
export interface BotInfo {
  commands: BotCommand[]
  menuText: string | null
  menuUrl: string | null
  description: string | null
}
const EMPTY: BotInfo = { commands: [], menuText: null, menuUrl: null, description: null }

/** Bot commands / menu button for a bot peer (from full user info). */
export function useBotInfo(client: TgClient | null, peer: Peer | null): BotInfo {
  const [info, setInfo] = useState<BotInfo>(EMPTY)
  const peerId = peer?.id ?? null
  const isBot = peer?.type === 'user' && peer.isBot
  useEffect(() => {
    setInfo(EMPTY)
    if (!client || !peer || !isBot) return
    let cancelled = false
    client.getFullUser(peer).then((full) => {
      if (cancelled) return
      const raw = full.full as unknown as {
        botInfo?: {
          commands?: { command: string; description: string }[]
          description?: string
          menuButton?: { _: string; text?: string; url?: string }
        }
      }
      const b = raw.botInfo
      if (!b) return
      setInfo({
        commands: (b.commands ?? []).filter((c) => c.command),
        menuText: b.menuButton?._ === 'botMenuButton' ? (b.menuButton.text ?? 'မီနူး') : null,
        menuUrl: b.menuButton?._ === 'botMenuButton' ? (b.menuButton.url ?? null) : null,
        description: b.description ?? null,
      })
    }).catch(() => { /* commands just won't show */ })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, peerId, isBot])
  return info
}

export function BotCommandPanel(props: {
  commands: BotCommand[]
  filter: string
  onPick: (command: string) => void
  onClose: () => void
}) {
  const f = props.filter.replace(/^\//, '').toLowerCase()
  const list = props.commands.filter((c) => !f || c.command.toLowerCase().includes(f))
  if (list.length === 0) return null
  return (
    <div className="bot-panel" role="listbox" aria-label="Bot command များ">
      <div className="bot-panel-head">
        <span>Command ရွေးပါ</span>
        <button type="button" className="bot-panel-close" aria-label="ပိတ်မယ်" onClick={props.onClose}><IconClose /></button>
      </div>
      {list.map((c) => (
        <button key={c.command} type="button" className="bot-row" onClick={() => props.onPick(c.command)}>
          <span className="bot-cmd">/{c.command}</span>
          <span className="bot-desc">{c.description}</span>
        </button>
      ))}
    </div>
  )
}

export interface InlineItem { id: string; queryId: string; title: string; description: string; type: string }

/** Typing "@bot query" in the composer shows inline results from that bot. */
export function InlineBotPanel(props: {
  client: TgClient
  peer: Peer
  username: string
  query: string
  onSend: (item: InlineItem) => void
  onStartBot: (username: string, param: string) => void
  onError: (s: string) => void
}) {
  const [items, setItems] = useState<InlineItem[]>([])
  const [switchPm, setSwitchPm] = useState<{ text: string; startParam: string } | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'notbot' | 'empty'>('loading')
  const runRef = useRef(0)

  useEffect(() => {
    const runId = ++runRef.current
    setState('loading')
    const t = setTimeout(async () => {
      try {
        const bot = await props.client.getPeer(props.username)
        if (runRef.current !== runId) return
        if (bot.type !== 'user' || !bot.isBot) { setState('notbot'); setItems([]); return }
        const res = await props.client.call({
          _: 'messages.getInlineBotResults',
          bot: { _: 'inputUser', userId: bot.id, accessHash: bot.raw.accessHash } as never,
          peer: props.peer.inputPeer,
          query: props.query, offset: '',
        }) as unknown as {
          queryId: string
          switchPm?: { text: string; startParam: string }
          results?: { id: string; type: string; title?: string; description?: string; url?: string }[]
        }
        if (runRef.current !== runId) return
        setSwitchPm(res.switchPm ?? null)
        const list = (res.results ?? []).map((r) => ({
          id: r.id, queryId: String(res.queryId), type: r.type,
          title: r.title || r.description || r.type,
          description: r.title ? (r.description ?? r.url ?? '') : (r.url ?? ''),
        }))
        setItems(list)
        setState(list.length ? 'ready' : 'empty')
      } catch (e) {
        if (runRef.current !== runId) return
        setItems([]); setSwitchPm(null); setState('empty')
        props.onError(errorToBurmese(e))
      }
    }, 450)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.username, props.query, props.peer.id])

  if (state === 'notbot') return null
  return (
    <div className="bot-panel" role="listbox" aria-label={`@${props.username} ရလဒ်များ`}>
      <div className="bot-panel-head"><span>@{props.username}</span></div>
      {/* Previous query's results stay in state while the next query
          loads; rendering them let a tap send a stale result (often
          an expired queryId) for text the user already replaced. */}
      {state !== 'loading' && switchPm && (
        <button type="button" className="bot-row bot-switch"
          onClick={() => props.onStartBot(props.username, switchPm.startParam)}>
          <span className="bot-cmd">{switchPm.text}</span>
        </button>
      )}
      {state === 'loading' && <p className="list-status">ရှာနေတယ်…</p>}
      {state === 'empty' && <p className="list-status">ရလဒ် မရှိဘူး။ စကားလုံး ပြောင်းကြည့်ပါ။</p>}
      {state !== 'loading' && items.map((it) => (
        <button key={it.id} type="button" className="bot-row" onClick={() => props.onSend(it)}>
          <span className="bot-inline-main">
            <span className="bot-inline-title">{it.title}</span>
            {it.description && <span className="bot-desc">{it.description}</span>}
          </span>
          <span className="bot-type">{it.type}</span>
        </button>
      ))}
    </div>
  )
}

interface RawBtn {
  text: string
  type: {
    _: string; url?: string; data?: Uint8Array; query?: string; samePeer?: boolean
    copyText?: string; userId?: number; requiresPassword?: boolean; quiz?: boolean
  }
  style?: { bgPrimary?: boolean; bgDanger?: boolean; bgSuccess?: boolean }
}
const btnClass = (b: RawBtn) =>
  `bot-kb-btn${b.style?.bgPrimary ? ' primary' : ''}${b.style?.bgDanger ? ' danger' : ''}${b.style?.bgSuccess ? ' success' : ''}`

/** Inline keyboard buttons attached under a bot message. */
export function InlineKeyboard(props: {
  client: TgClient
  peer: Peer
  msg: Message
  onNotice: (s: string) => void
  onError: (s: string) => void
  onOpenUrl: (url: string) => void
  onSwitchInline: (botUsername: string, query: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const busyRef = useRef(false)
  const markup = props.msg.markup
  if (!markup || markup.type !== 'inline') return null
  const rows = markup.buttons as unknown as RawBtn[][]
  if (!rows.length) return null

  const press = async (b: RawBtn, key: string) => {
    const t = b.type
    /* Callback/copy presses latch synchronously and block the whole
       keyboard: busy state disabled only the tapped button, so a
       double tap (or tap on a second button) fired the bot action
       twice — confirm/buy style callbacks are not idempotent. */
    const latch = t._ === 'inlineButtonTypeCallback' || t._ === 'inlineButtonTypeGame'
      || t._ === 'inlineButtonTypeCopy'
    if (latch) {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(key)
    }
    try {
      if (t._ === 'inlineButtonTypeUrl' || t._ === 'inlineButtonTypeWebView' || t._ === 'inlineButtonTypeUrlAuth') {
        if (t.url) props.onOpenUrl(t.url)
      } else if (t._ === 'inlineButtonTypeCallback' || t._ === 'inlineButtonTypeGame') {
        if (t.requiresPassword) { props.onError('ဒီ button က password အတည်ပြုချက် လိုတယ်။ Telegram app မှာ နှိပ်ပါ။'); return }
        setBusy(key)
        const ans = await props.client.call({
          _: 'messages.getBotCallbackAnswer',
          peer: props.peer.inputPeer, msgId: props.msg.id,
          ...(t._ === 'inlineButtonTypeGame' ? { game: true } : { data: t.data }),
        } as never) as unknown as { message?: string; url?: string; alert?: boolean }
        if (ans.message) props.onNotice(ans.message)
        if (ans.url) props.onOpenUrl(ans.url)
        if (!ans.message && !ans.url) props.onNotice('ပြီးပြီ။')
      } else if (t._ === 'inlineButtonTypeSwitchInline') {
        const uname = props.msg.sender.type === 'user' ? props.msg.sender.username : null
        if (uname) props.onSwitchInline(uname, t.query ?? '')
        else props.onError('Bot username မသိလို့ inline ဖွင့်လို့မရဘူး။')
      } else if (t._ === 'inlineButtonTypeCopy') {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
        await navigator.clipboard.writeText(rewriteTgLinksInText(t.copyText ?? b.text, 'copy'))
        props.onNotice('ကူးထားပြီ။')
      } else if (t._ === 'inlineButtonTypeBuy') {
        props.onError('ငွေပေးချေမှုကို ဒီ app မှာ မလုပ်နိုင်သေးဘူး။ Telegram app မှာ ဆက်လုပ်ပါ။')
      } else if (t._ === 'inlineButtonTypeUserProfile') {
        props.onNotice('Profile ကို chat header ကနေ ကြည့်နိုင်တယ်။')
      } else if (t._ === 'inlineButtonTypeDisabled') {
        /* disabled: do nothing */
      }
    } catch (e) { props.onError(errorToBurmese(e)) } finally { busyRef.current = false; setBusy(null) }
  }

  return (
    <div className="bot-kb" aria-label="Bot button များ">
      {rows.map((row, i) => (
        <div key={i} className="bot-kb-row">
          {row.map((b, j) => {
            const key = `${i}-${j}`
            return (
              <button key={key} type="button" className={btnClass(b)}
                disabled={busy !== null || b.type._ === 'inlineButtonTypeDisabled'}
                onClick={() => void press(b, key)}>
                {busy === key ? '…' : b.text}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** Reply keyboard (custom keyboard) from the latest bot message that has one. */
export function ReplyKeyboard(props: {
  rows: RawBtn[][]
  onText: (text: string) => void
  onRequestGeo: () => void
  onRequestPoll: () => void
  onRequestPhone: () => void
  onOpenUrl: (url: string) => void
  onHide: () => void
}) {
  if (!props.rows.length) return null
  const press = (b: RawBtn) => {
    const t = b.type
    if (t._ === 'buttonTypeRequestGeoLocation') props.onRequestGeo()
    else if (t._ === 'buttonTypeRequestPoll') props.onRequestPoll()
    else if (t._ === 'buttonTypeRequestPhone') props.onRequestPhone()
    else if (t._ === 'buttonTypeSimpleWebView' && t.url) props.onOpenUrl(t.url)
    else if (t._ === 'buttonTypeRequestPeer') props.onText(b.text)
    else props.onText(b.text)
  }
  return (
    <div className="bot-reply-kb" aria-label="Bot keyboard">
      <button type="button" className="bot-reply-hide" aria-label="Keyboard ဖျောက်မယ်" onClick={props.onHide}><IconChevronDown /></button>
      {props.rows.map((row, i) => (
        <div key={i} className="bot-kb-row">
          {row.map((b, j) => (
            <button key={j} type="button" className={btnClass(b)} onClick={() => press(b)}>{b.text}</button>
          ))}
        </div>
      ))}
    </div>
  )
}

export type { RawBtn }
