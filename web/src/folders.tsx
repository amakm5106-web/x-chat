import { useEffect, useMemo, useRef, useState } from 'react'
import { tl } from '@mtcute/web'
import { Avatar } from './avatar'
import { errorToBurmese, type Peer, type TgClient } from './telegram'
import { useBackLayer } from './backnav'
import {
  folderDraftHasInclude, countUnresolved, unloadedPickedIds, pickWindow, PICK_PAGE,
  toggleFolderPick, limitFolderTitle, normalizeFolderTitle, pickMatchesQuery,
} from './foldercore'

/* ---------------- custom chat folders (real Telegram folders) ---------------- */

export interface FolderDialog {
  peer: Peer
  peerId: number
  name: string
  username?: string | null
  unread: number
  muted: boolean
  archived: boolean
  manuallyUnread: boolean
  kind: 'personal' | 'group' | 'channel'
}

export interface CustomFolder {
  id: number
  title: string
  chatlist: boolean
  contacts: boolean
  nonContacts: boolean
  groups: boolean
  broadcasts: boolean
  bots: boolean
  excludeMuted: boolean
  excludeRead: boolean
  excludeArchived: boolean
  includeIds: number[]
  excludeIds: number[]
  pinnedIds: number[]
  raw: tl.RawDialogFilter | null
}

/* Marked peer id from a raw input peer (bot-API style, same as Peer.id). */
function inputPeerId(p: tl.TypeInputPeer, meId: number | null): number | null {
  switch (p._) {
    case 'inputPeerUser': return p.userId
    case 'inputPeerChat': return -p.chatId
    case 'inputPeerChannel': return -1000000000000 - p.channelId
    case 'inputPeerSelf': return meId
    default: return null
  }
}

const idsOf = (peers: tl.TypeInputPeer[], meId: number | null): number[] =>
  peers.map((p) => inputPeerId(p, meId)).filter((x): x is number => x !== null)

export async function loadCustomFolders(client: TgClient, meId: number | null): Promise<CustomFolder[]> {
  const res = await client.getFolders()
  const out: CustomFolder[] = []
  for (const f of res.filters) {
    if (f._ === 'dialogFilter') {
      out.push({
        id: f.id, title: f.title.text || 'Folder', chatlist: false,
        contacts: !!f.contacts, nonContacts: !!f.nonContacts, groups: !!f.groups,
        broadcasts: !!f.broadcasts, bots: !!f.bots,
        excludeMuted: !!f.excludeMuted, excludeRead: !!f.excludeRead,
        excludeArchived: !!f.excludeArchived,
        includeIds: idsOf(f.includePeers, meId),
        excludeIds: idsOf(f.excludePeers, meId),
        pinnedIds: idsOf(f.pinnedPeers, meId),
        raw: f,
      })
    } else if (f._ === 'dialogFilterChatlist') {
      out.push({
        id: f.id, title: f.title.text || 'Folder', chatlist: true,
        contacts: false, nonContacts: false, groups: false, broadcasts: false, bots: false,
        excludeMuted: false, excludeRead: false, excludeArchived: false,
        includeIds: idsOf(f.includePeers, meId), excludeIds: [],
        pinnedIds: idsOf(f.pinnedPeers, meId),
        raw: null,
      })
    }
  }
  return out
}

export function folderMatches(f: CustomFolder, d: FolderDialog): boolean {
  if (f.excludeIds.includes(d.peerId)) return false
  if (f.includeIds.includes(d.peerId) || f.pinnedIds.includes(d.peerId)) return true
  if (f.excludeArchived && d.archived) return false
  if (f.excludeMuted && d.muted) return false
  if (f.excludeRead && d.unread === 0 && !d.manuallyUnread) return false
  if (d.kind === 'group') return f.groups
  if (d.kind === 'channel') return f.broadcasts
  const u = d.peer.type === 'user' ? d.peer : null
  if (u?.isBot) return f.bots
  return u?.isContact ? f.contacts : f.nonContacts
}

/* Pinned-in-folder chats first, keeping the dialog order otherwise. */
export function sortFolderDialogs<T extends FolderDialog>(f: CustomFolder, list: T[]): T[] {
  if (f.pinnedIds.length === 0) return list
  const rank = new Map(f.pinnedIds.map((id, i) => [id, i]))
  return [...list].sort((a, b) => (rank.get(a.peerId) ?? 1e9) - (rank.get(b.peerId) ?? 1e9))
}

/* ---------------- editor sheet ---------------- */

const IconClose = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
)
const IconCheck = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 12.5 5 5 10-11" /></svg>
)
const IconPlus = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
)
const IconEdit = () => (
  <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M16.9 4.6a2.1 2.1 0 0 1 3 3L8 19.5 3.8 20.7 5 16.5Z" /></svg>
)
const IconUp = () => (
  <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="m5 15 7-7 7 7" /></svg>
)
const IconDown = () => (
  <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="m5 9 7 7 7-7" /></svg>
)

type FlagKey = 'contacts' | 'nonContacts' | 'groups' | 'broadcasts' | 'bots'
  | 'excludeMuted' | 'excludeRead' | 'excludeArchived'

const INCLUDE_FLAGS: [FlagKey, string, string][] = [
  ['contacts', 'အဆက်အသွယ်များ', 'ကိုယ့် contact ထဲက လူတွေ'],
  ['nonContacts', 'အဆက်အသွယ်မဟုတ်သူများ', 'contact ထဲ မရှိတဲ့လူတွေ'],
  ['groups', 'Group များ', 'group chat အားလုံး'],
  ['broadcasts', 'Channel များ', 'channel အားလုံး'],
  ['bots', 'Bot များ', 'bot chat အားလုံး'],
]
const EXCLUDE_FLAGS: [FlagKey, string, string][] = [
  ['excludeMuted', 'အသံပိတ်ထားတာ ဖယ်မယ်', 'mute လုပ်ထားတဲ့ chat တွေ မပါဘူး'],
  ['excludeRead', 'ဖတ်ပြီးသား ဖယ်မယ်', 'မဖတ်ရသေးတာပဲ ပြမယ်'],
  ['excludeArchived', 'သိမ်းထားတာ ဖယ်မယ်', 'archive ထဲက chat တွေ မပါဘူး'],
]

interface Draft {
  id: number | null
  title: string
  /* Title as loaded, so an untouched title keeps its raw object even
     when normalising (trim/cap) would change the text. */
  origTitle: string | null
  flags: Record<FlagKey, boolean>
  includeIds: number[]
  excludeIds: number[]
}

const emptyFlags = (): Record<FlagKey, boolean> => ({
  contacts: false, nonContacts: false, groups: false, broadcasts: false, bots: false,
  excludeMuted: false, excludeRead: false, excludeArchived: false,
})

export function FolderManagerSheet(props: {
  client: TgClient
  folders: CustomFolder[]
  dialogs: FolderDialog[]
  /* Awaited after every mutation while busy stays latched; resolves
     false when the refreshed list could not be loaded. */
  onChanged: () => Promise<boolean>
  onNotice: (s: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const [pickMode, setPickMode] = useState<'include' | 'exclude'>('include')
  const [pickQuery, setPickQuery] = useState('')
  const [pickLimit, setPickLimit] = useState(PICK_PAGE)
  const mountedRef = useRef(true)
  /* Synchronous latch beside the busy state: state lags a tick, so a
     same-tick double-tap on save/delete/move used to re-enter (two
     concurrent creates could duplicate or collide on folder id). */
  const busyRef = useRef(false)
  const beginBusy = () => { busyRef.current = true; setBusy(true) }
  const endBusy = () => { busyRef.current = false; if (mountedRef.current) setBusy(false) }
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  // Above the manager itself (58, in App) and Settings' layers (50/55),
  // so Back steps draft/confirm -> manager -> Settings -> list in order.
  // While a save/delete/move is in flight Back is locked (66, no-op):
  // closing mid-request lost the draft and landed the notice on a
  // sheet that was already gone.
  useBackLayer('folders:draft', 60, !!draft && !busy, () => setDraft(null))
  useBackLayer('folders:confirm', 65, confirmDelete !== null && !busy, () => setConfirmDelete(null))
  useBackLayer('folders:busy', 66, busy, () => { /* locked while busy */ })

  const tryClose = () => { if (!busy) props.onClose() }

  /* Busy stays latched until the refreshed list lands: ending it at
     the mutation let the next tap act on stale rows (a second move
     re-sent the same order, a deleted folder could be re-deleted or
     edited). A failed refresh says so instead of lying by omission. */
  const refreshOrError = async () => {
    const ok = await props.onChanged()
    if (!ok && mountedRef.current) {
      setError('လုပ်ပြီးပေမယ့် folder စာရင်း ပြန်တင်မရဘူး။ ဒီစာရင်းက အဟောင်းဖြစ်နိုင်တယ် — ပိတ်ပြီး ပြန်ဖွင့်ကြည့်ပါ။')
    }
  }

  const pickMatches = useMemo(
    () => props.dialogs.filter((d) => pickMatchesQuery(d.name, d.username, pickQuery)),
    [props.dialogs, pickQuery],
  )
  const pickWin = pickWindow(pickLimit, pickMatches.length)
  const pickList = pickMatches.slice(0, pickWin.shown)
  /* Picked chats beyond the loaded dialog pages have no row above;
     show them separately so they can still be un-picked. */
  const unloadedPicked = useMemo(() => {
    if (!draft) return []
    const picked = pickMode === 'include' ? draft.includeIds : draft.excludeIds
    return unloadedPickedIds(picked, props.dialogs.map((d) => d.peerId))
  }, [draft, pickMode, props.dialogs])

  const startNew = () => {
    setError(null); setConfirmDelete(null); setPickQuery(''); setPickMode('include'); setPickLimit(PICK_PAGE)
    setDraft({ id: null, title: '', origTitle: null, flags: emptyFlags(), includeIds: [], excludeIds: [] })
  }
  const startEdit = (f: CustomFolder) => {
    setError(null); setConfirmDelete(null); setPickQuery(''); setPickMode('include'); setPickLimit(PICK_PAGE)
    const flags = emptyFlags()
    ;(Object.keys(flags) as FlagKey[]).forEach((k) => { flags[k] = f[k] })
    setDraft({ id: f.id, title: f.title, origTitle: f.title, flags, includeIds: [...f.includeIds], excludeIds: [...f.excludeIds] })
  }

  const save = async () => {
    if (!draft || busyRef.current) return
    const title = normalizeFolderTitle(draft.title)
    if (!title) { setError('Folder နာမည် ရေးပေးပါ။'); return }
    /* Exclude flags alone put nothing in the folder — they used to
       count as "a flag was picked" and save a useless folder. */
    if (!folderDraftHasInclude(draft.flags, draft.includeIds)) {
      setError('Chat အမျိုးအစား တစ်ခုခု ရွေးပါ၊ ဒါမှမဟုတ် chat တွေ ထည့်ပါ။'); return
    }
    beginBusy(); setError(null)
    try {
      const [includeResolved, excludeResolved] = await Promise.all([
        draft.includeIds.length ? props.client.resolvePeerMany(draft.includeIds) : Promise.resolve([]),
        draft.excludeIds.length ? props.client.resolvePeerMany(draft.excludeIds) : Promise.resolve([]),
      ])
      /* A picked chat that no longer resolves (deleted/blocked peer)
         must not vanish from the folder silently on an unrelated
         edit: refuse the save and let the user un-pick it. */
      const missing = countUnresolved(includeResolved) + countUnresolved(excludeResolved)
      if (missing > 0) {
        if (mountedRef.current) {
          setError(`ရွေးထားတဲ့ chat ${missing} ခု ရှာမတွေ့တော့ဘူး။ အဲဒီ chat တွေကို ဖြုတ်ပြီးမှ သိမ်းပါ။`)
        }
        return
      }
      const includePeers = includeResolved.filter((p): p is tl.TypeInputPeer => p !== null)
      const excludePeers = excludeResolved.filter((p): p is tl.TypeInputPeer => p !== null)
      const raw = draft.id === null
        ? null : props.folders.find((f) => f.id === draft.id)?.raw ?? null
      /* Keep the original title object (custom-emoji entities) when the
         text is untouched; rewriting it with entities: [] stripped
         the emoji on any unrelated edit. */
      const titleObj = raw && draft.title === draft.origTitle
        ? raw.title
        : { _: 'textWithEntities' as const, text: title, entities: [] }
      const modification = { title: titleObj, ...draft.flags, includePeers, excludePeers }
      if (draft.id === null) {
        await props.client.createFolder(modification)
        if (mountedRef.current) props.onNotice('Folder အသစ် ဖန်တီးပြီးပြီ။')
      } else {
        await props.client.editFolder({ folder: raw ?? draft.id, modification })
        if (mountedRef.current) props.onNotice('Folder ပြင်ပြီးပြီ။')
      }
      if (!mountedRef.current) return
      setDraft(null)
      await refreshOrError()
    } catch (e) {
      if (mountedRef.current) setError(errorToBurmese(e))
    } finally { endBusy() }
  }

  const remove = async (f: CustomFolder) => {
    if (busyRef.current) return
    beginBusy(); setError(null)
    try {
      await props.client.deleteFolder(f.id)
      if (!mountedRef.current) return
      setConfirmDelete(null)
      props.onNotice('Folder ဖျက်ပြီးပြီ။')
      await refreshOrError()
    } catch (e) {
      if (mountedRef.current) setError(errorToBurmese(e))
    } finally { endBusy() }
  }

  const move = async (index: number, dir: -1 | 1) => {
    if (busyRef.current) return
    /* Reordering disarms a pending delete confirm: it must not stay
       latched while the user does other things in the list. */
    setConfirmDelete(null)
    const ids = props.folders.map((f) => f.id)
    const j = index + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    beginBusy(); setError(null)
    try {
      await props.client.setFoldersOrder([0, ...ids])
      if (mountedRef.current) await refreshOrError()
    } catch (e) {
      if (mountedRef.current) setError(errorToBurmese(e))
    } finally { endBusy() }
  }

  const togglePick = (peerId: number) => {
    if (busyRef.current) return
    /* Functional update: two rows tapped in the same tick (multi-touch)
       each build on the latest draft instead of overwriting each other. */
    setDraft((prev) => (prev
      ? { ...prev, ...toggleFolderPick(prev.includeIds, prev.excludeIds, pickMode, peerId) }
      : prev))
  }

  return (
    <div className="sheet-backdrop" onClick={tryClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Chat folder များ">
        <div className="sheet-head">
          <strong>{draft ? (draft.id === null ? 'Folder အသစ်' : 'Folder ပြင်မယ်') : 'Chat folder များ'}</strong>
          <button type="button" className="clear-btn" disabled={busy} onClick={tryClose} aria-label="ပိတ်မယ်"><IconClose /></button>
        </div>
        {error && <div className="banner banner-error banner-inline">{error}</div>}

        {!draft && (
          <>
            <p className="sheet-note">ကိုယ်ပိုင် folder တွေ လုပ်ထားရင် chat တွေကို အမျိုးအစားခွဲပြီး ကြည့်လို့ရတယ်။ ဒီ folder တွေက တခြား device တွေမှာလည်း ပေါ်မယ်။</p>
            {props.folders.length === 0 && <p className="list-status">ကိုယ်ပိုင် folder မရှိသေးဘူး</p>}
            <div className="sheet-list folder-manage-list">
              {props.folders.map((f, i) => (
                <div key={f.id} className="folder-manage-row">
                  <span className="folder-manage-main">
                    <strong>{f.title}</strong>
                    <span>{f.chatlist ? 'မျှဝေထားတဲ့ folder' : `${f.includeIds.length} chat ရွေးထား`}</span>
                  </span>
                  <button type="button" className="clear-btn" disabled={busy || i === 0}
                    aria-label="အပေါ်ရွှေ့မယ်" onClick={() => void move(i, -1)}><IconUp /></button>
                  <button type="button" className="clear-btn" disabled={busy || i === props.folders.length - 1}
                    aria-label="အောက်ရွှေ့မယ်" onClick={() => void move(i, 1)}><IconDown /></button>
                  {!f.chatlist && (
                    <button type="button" className="clear-btn" disabled={busy}
                      aria-label="ပြင်မယ်" onClick={() => startEdit(f)}><IconEdit /></button>
                  )}
                  {confirmDelete === f.id ? (
                    <button type="button" className="btn-secondary inline-btn danger-text" disabled={busy}
                      onClick={() => void remove(f)}>ဖျက်မယ်</button>
                  ) : (
                    <button type="button" className="btn-ghost danger-text" disabled={busy}
                      onClick={() => setConfirmDelete(f.id)}>ဖျက်</button>
                  )}
                </div>
              ))}
            </div>
            <button type="button" className="btn-primary" disabled={busy} onClick={startNew}>
              <IconPlus /> Folder အသစ် လုပ်မယ်
            </button>
          </>
        )}

        {draft && (
          <>
            <label className="sheet-label">Folder နာမည်
              <input className="sheet-input" value={draft.title} autoFocus disabled={busy}
                placeholder="ဥပမာ အလုပ်" aria-label="Folder နာမည်"
                onChange={(e) => {
                  const next = e.target.value
                  setDraft((prev) => (prev ? { ...prev, title: limitFolderTitle(next, prev.title) } : prev))
                }} />
            </label>
            <p className="sheet-section">ပါဝင်မယ့် chat အမျိုးအစား</p>
            {INCLUDE_FLAGS.map(([key, label, hint]) => (
              <label key={key} className="toggle-row">
                <span className="toggle-main"><strong>{label}</strong><span>{hint}</span></span>
                <input type="checkbox" className="toggle-input" checked={draft.flags[key]} disabled={busy}
                  onChange={(e) => { const v = e.target.checked; setDraft((prev) => (prev ? { ...prev, flags: { ...prev.flags, [key]: v } } : prev)) }} />
                <span className="toggle-switch" aria-hidden="true" />
              </label>
            ))}
            <p className="sheet-section">ဖယ်ထားမယ့်အရာ</p>
            {EXCLUDE_FLAGS.map(([key, label, hint]) => (
              <label key={key} className="toggle-row">
                <span className="toggle-main"><strong>{label}</strong><span>{hint}</span></span>
                <input type="checkbox" className="toggle-input" checked={draft.flags[key]} disabled={busy}
                  onChange={(e) => { const v = e.target.checked; setDraft((prev) => (prev ? { ...prev, flags: { ...prev.flags, [key]: v } } : prev)) }} />
                <span className="toggle-switch" aria-hidden="true" />
              </label>
            ))}
            <p className="sheet-section">Chat တစ်ခုချင်း ရွေးမယ်</p>
            <div className="segmented" role="group" aria-label="Chat ရွေးနည်း">
              <button type="button" className={pickMode === 'include' ? 'active' : ''} aria-pressed={pickMode === 'include'}
                disabled={busy}
                onClick={() => { setPickMode('include'); setPickLimit(PICK_PAGE) }}>ထည့်မယ် ({draft.includeIds.length})</button>
              <button type="button" className={pickMode === 'exclude' ? 'active' : ''} aria-pressed={pickMode === 'exclude'}
                disabled={busy}
                onClick={() => { setPickMode('exclude'); setPickLimit(PICK_PAGE) }}>ဖယ်မယ် ({draft.excludeIds.length})</button>
            </div>
            <input className="sheet-input" value={pickQuery} placeholder="Chat ရှာမယ်" disabled={busy}
              aria-label="Chat ရှာမယ်" autoCapitalize="none" autoCorrect="off"
              onChange={(e) => { setPickQuery(e.target.value); setPickLimit(PICK_PAGE) }} />
            <div className="sheet-list folder-pick-list">
              {unloadedPicked.map((peerId) => (
                <button key={`unloaded-${peerId}`} type="button" className="folder-pick-row picked"
                  aria-pressed={true} disabled={busy} onClick={() => togglePick(peerId)}>
                  <span className="folder-pick-name">ရွေးထားတဲ့ chat (စာရင်းထဲ မပေါ်သေး) — နှိပ်ရင် ဖြုတ်မယ်</span>
                  <span className="folder-pick-check"><IconCheck /></span>
                </button>
              ))}
              {pickList.map((d) => {
                const picked = (pickMode === 'include' ? draft.includeIds : draft.excludeIds).includes(d.peerId)
                return (
                  <button key={d.peerId} type="button" className={`folder-pick-row ${picked ? 'picked' : ''}`}
                    aria-pressed={picked} disabled={busy} onClick={() => togglePick(d.peerId)}>
                    <Avatar client={props.client} peer={d.peer} size={40} />
                    <span className="folder-pick-name">{d.name}</span>
                    {picked && <span className="folder-pick-check"><IconCheck /></span>}
                  </button>
                )
              })}
              {pickList.length === 0 && unloadedPicked.length === 0 && <p className="list-status">Chat မတွေ့ဘူး</p>}
              {pickWin.hasMore && (
                <button type="button" className="btn-ghost" disabled={busy}
                  onClick={() => setPickLimit((n) => n + PICK_PAGE)}>
                  နောက်ထပ် chat တွေ ပြမယ် ({pickMatches.length - pickWin.shown} ခု ကျန်သေးတယ်)
                </button>
              )}
            </div>
            <div className="folder-edit-actions">
              <button type="button" className="btn-secondary" disabled={busy}
                onClick={() => setDraft(null)}>နောက်သို့</button>
              <button type="button" className="btn-primary" disabled={busy}
                onClick={() => void save()}>{busy ? 'သိမ်းနေတယ်…' : 'သိမ်းမယ်'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
