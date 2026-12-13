import { useEffect, useRef, useState } from 'react'
import { Avatar } from './avatar'
import { errorToBurmese, tl, type ChatMember, type Peer, type TgClient } from './telegram'
import { formatDateLabel } from './datecore'
import {
  mergeMemberPage, memberHasMore, memberListKey, memberAppendAllowed,
  memberRetryAppend, MEMBER_PAGE, MEMBER_MAX,
} from './admincore'

/* Default member permissions for groups: the stored object lists what is
   NOT allowed (banned rights); a toggle ON here means members may do it.
   Unknown flags from the server are preserved unchanged on every save. */
type Banned = Omit<tl.RawChatBannedRights, '_' | 'untilDate'>
type PermKey = keyof Banned
const PERMS: { key: PermKey; title: string; desc?: string; needs?: PermKey }[] = [
  { key: 'sendMessages', title: 'စာပို့မယ်', desc: 'ပိတ်ထားရင် Admin မဟုတ်တဲ့သူတွေ ဘာမှ ပို့လို့ မရဘူး' },
  { key: 'sendPlain', title: 'စာသားသက်သက် ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendPhotos', title: 'ဓာတ်ပုံ ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendVideos', title: 'ဗီဒီယို ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendRoundvideos', title: 'အဝိုင်း ဗီဒီယို ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendVoices', title: 'အသံစာ ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendAudios', title: 'အသံဖိုင် ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendDocs', title: 'ဖိုင် ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendStickers', title: 'Sticker ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendGifs', title: 'GIF ပို့မယ်', needs: 'sendMessages' },
  { key: 'sendPolls', title: 'Poll လုပ်မယ်', needs: 'sendMessages' },
  { key: 'embedLinks', title: 'လင့်ခ် အစမ်းမြင် ထည့်မယ်', needs: 'sendMessages' },
  { key: 'sendInline', title: 'Inline bot သုံးမယ်', needs: 'sendMessages' },
  { key: 'sendReactions', title: 'Reaction ပေးမယ်' },
  { key: 'changeInfo', title: 'Group အချက်အလက် ပြောင်းမယ်', desc: 'နာမည်၊ ဓာတ်ပုံ စတာတွေ' },
  { key: 'inviteUsers', title: 'လူအသစ် ဖိတ်ခေါ်မယ်' },
  { key: 'pinMessages', title: 'စာ Pin လုပ်မယ်' },
  { key: 'manageTopics', title: 'Topic တွေ စီမံမယ်' },
]

function bannedFrom(peer: Peer): Banned {
  const raw = peer.type === 'chat' ? peer.defaultPermissions?.raw : undefined
  if (!raw) return {}
  const { _: _ignored, untilDate: _until, ...rest } = raw
  return rest
}

export function stripBanned(raw: tl.RawChatBannedRights): Banned {
  const { _: _ignored, untilDate: _until, ...rest } = raw
  return rest
}

type MemberTab = 'all' | 'admins' | 'restricted' | 'banned' | 'bots'
const TABS: [MemberTab, string][] = [
  ['all', 'အားလုံး'], ['admins', 'Admin များ'], ['restricted', 'ကန့်သတ်ထား'],
  ['banned', 'ပိတ်ပင်ထား'], ['bots', 'Bot များ'],
]
const SLOW: [number, string][] = [
  [0, 'ပိတ်ထား'], [10, '၁၀ စက္ကန့်'], [30, '၃၀ စက္ကန့်'], [60, '၁ မိနစ်'],
  [300, '၅ မိနစ်'], [900, '၁၅ မိနစ်'], [3600, '၁ နာရီ'],
]

function roleLabel(m: ChatMember): string {
  if (m.title) return m.title
  switch (m.status) {
    case 'creator': return 'ပိုင်ရှင်'
    case 'admin': return 'စီမံသူ'
    case 'restricted': return 'ကန့်သတ်ထား'
    case 'banned': return 'ပိတ်ပင်ထား'
    case 'left': return 'ထွက်သွားပြီ'
    default: return m.user.isBot ? 'ဘော့တ်' : 'အဖွဲ့ဝင်'
  }
}

export function AdminSection(props: {
  client: TgClient; peer: Peer; canManage: boolean
  slowmodeSeconds: number | null
  /** Fresh default permissions from the parent's full-chat fetch;
   * undefined until it lands. The dialog-row peer's copy can be stale,
   * and every permission save resends the whole object. */
  freshPermissions?: Banned | null
  setError: (s: string | null) => void; setNotice: (s: string | null) => void
}) {
  const { client, peer } = props
  const [tab, setTab] = useState<MemberTab>('all')
  const [query, setQuery] = useState('')
  const [members, setMembers] = useState<ChatMember[] | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [listTotal, setListTotal] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const fetchedRef = useRef(0)
  const failedAppendRef = useRef(false)
  const failedKeyRef = useRef<string | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  // Which search the rows on screen belong to; load-more/retry-append
  // are only valid while it still matches the current tab/query.
  const loadedKeyRef = useRef<string | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const tabRef = useRef(tab)
  const queryRef = useRef(query)
  const loadBusyRef = useRef(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const [openId, setOpenId] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [slow, setSlow] = useState<number | null>(props.slowmodeSeconds)
  const [slowBusy, setSlowBusy] = useState(false)
  const slowRef = useRef(slow)
  const slowBusyRef = useRef(false)
  const [banned, setBanned] = useState<Banned>(() => bannedFrom(peer))
  const bannedRef = useRef(banned)
  const [permBusy, setPermBusy] = useState<PermKey | null>(null)
  const permBusyRef = useRef(false)
  const permDirtyRef = useRef(false)
  const actBusyRef = useRef(false)
  const seq = useRef(0)

  // Once the admin sets slow mode here, a late parent refetch must not
  // paint the stale value back over it.
  const slowDirtyRef = useRef(false)
  useEffect(() => {
    if (!slowDirtyRef.current) { slowRef.current = props.slowmodeSeconds; setSlow(props.slowmodeSeconds) }
  }, [props.slowmodeSeconds])

  // Adopt the parent's fresh full-fetch permissions until the admin
  // edits one here; after that a late refetch must not paint the old
  // object back (same rule as slow mode above).
  useEffect(() => {
    if (props.freshPermissions === undefined || permDirtyRef.current) return
    const next = props.freshPermissions ?? {}
    bannedRef.current = next
    setBanned(next)
  }, [props.freshPermissions])

  const load = (t: MemberTab, q: string, append = false) => {
    const key = memberListKey(t, q)
    if (append) {
      // Same-tick double tap, or a tap during the search debounce when
      // the rows/offset still belong to the previous tab/query: both
      // fetched the new search from the old offset and merged lists.
      if (loadBusyRef.current) return
      if (!memberAppendAllowed(loadedKeyRef.current, key)) return
    }
    const my = ++seq.current
    loadBusyRef.current = true
    const offset = append ? fetchedRef.current : 0
    if (append) setLoadingMore(true); else setLoading(true)
    client.getChatMembers(peer, { query: q.trim(), limit: MEMBER_PAGE, offset, type: t })
      .then((list) => {
        if (seq.current !== my) return
        setLoadError(false)
        failedKeyRef.current = null; setFailedKey(null)
        fetchedRef.current = offset + list.length
        loadedKeyRef.current = key; setLoadedKey(key)
        setListTotal(list.total ?? null)
        setHasMore(memberHasMore(fetchedRef.current, list.length, list.total ?? null))
        setMembers((prev) => (append && prev ? mergeMemberPage(prev, [...list]) : [...list]))
        if (t === 'all' && !q.trim()) setTotal(list.total ?? list.length)
      })
      .catch(() => {
        if (seq.current !== my) return
        // A failed load is not an empty list: keep what is shown and
        // offer a retry instead of claiming nobody is here.
        failedAppendRef.current = append
        failedKeyRef.current = key; setFailedKey(key)
        setLoadError(true)
        setMembers((prev) => prev ?? [])
      })
      .finally(() => {
        if (seq.current !== my) return
        loadBusyRef.current = false
        setLoading(false); setLoadingMore(false)
      })
  }
  // One load on mount (immediate), debounced after that. This used to be
  // two effects, so every open fetched the first page twice.
  const firstLoadRef = useRef(true)
  useEffect(() => {
    const delay = firstLoadRef.current ? 0 : 350
    firstLoadRef.current = false
    const id = window.setTimeout(() => load(tab, query), delay)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, query])

  const act = async (m: ChatMember, kind: string, fn: () => Promise<unknown>, done: string) => {
    // Synchronous latch across ALL members: state-only busy disabled
    // only this row, so two-finger promote+ban (or acting on a second
    // member while the first ran) fired both writes and the busy
    // marker cleared under the slower one.
    if (actBusyRef.current) return
    actBusyRef.current = true
    setBusyId(m.user.id); setConfirm(null)
    try {
      await fn()
      props.setNotice(done)
      if (mountedRef.current) {
        setOpenId(null)
        // Reload the search now on screen, not the tab/query captured
        // when the action started (that painted the old list under
        // the new tab chip and superseded the pending search).
        load(tabRef.current, queryRef.current)
      }
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      actBusyRef.current = false
      if (mountedRef.current) setBusyId(null)
    }
    void kind
  }

  const promote = (m: ChatMember) => act(m, 'promote', () => client.editAdminRights({
    chatId: peer, userId: m.user,
    rights: {
      changeInfo: true, deleteMessages: true, banUsers: true, inviteUsers: true,
      pinMessages: true, manageCall: true, other: true,
      ...(peer.type === 'chat' && peer.chatType === 'channel'
        ? { postMessages: true, editMessages: true, postStories: true, editStories: true, deleteStories: true }
        : { manageTopics: true }),
    },
  }), `${m.user.displayName} ကို Admin ခန့်ပြီးပြီ။`)

  const demote = (m: ChatMember) => act(m, 'demote', () => client.editAdminRights({
    chatId: peer, userId: m.user,
    rights: {
      changeInfo: false, postMessages: false, editMessages: false, deleteMessages: false,
      banUsers: false, inviteUsers: false, pinMessages: false, addAdmins: false,
      anonymous: false, manageCall: false, other: false, manageTopics: false,
      postStories: false, editStories: false, deleteStories: false,
    },
  }), `${m.user.displayName} ရဲ့ Admin အခွင့်အရေး ဖယ်ပြီးပြီ။`)

  const mute = (m: ChatMember, hours: number | null) => act(m, 'mute', () => client.restrictChatMember({
    chatId: peer, userId: m.user,
    restrictions: {
      sendMessages: true, sendMedia: true, sendStickers: true, sendGifs: true,
      sendPolls: true, embedLinks: true, sendPhotos: true, sendVideos: true,
      sendRoundvideos: true,
    },
    ...(hours ? { until: new Date(Date.now() + hours * 3600_000) } : {}),
  }), `${m.user.displayName} ကို စာပို့ခွင့် ပိတ်ထားပြီ။`)

  const unmute = (m: ChatMember) => act(m, 'unmute', () => client.restrictChatMember({
    chatId: peer, userId: m.user, restrictions: {},
  }), `${m.user.displayName} ကို စာပို့ခွင့် ပြန်ဖွင့်ပေးပြီ။`)

  const setSlowMode = async (sec: number) => {
    // Ref latch: two chips tapped in one tick both sent, and the
    // slower response decided the real value while the UI showed
    // whichever finished last.
    if (sec === slowRef.current || slowBusyRef.current) return
    slowBusyRef.current = true
    setSlowBusy(true)
    try {
      await client.setSlowMode(peer, sec)
      slowDirtyRef.current = true
      slowRef.current = sec
      if (mountedRef.current) setSlow(sec)
      props.setNotice(sec === 0 ? 'Slow mode ပိတ်ပြီးပြီ။' : 'Slow mode သတ်မှတ်ပြီးပြီ။')
    } catch (e) { props.setError(errorToBurmese(e)) } finally {
      slowBusyRef.current = false
      if (mountedRef.current) setSlowBusy(false)
    }
  }

  const changePerm = async (key: PermKey, allowed: boolean) => {
    // Ref latch + ref mirror: state-only busy let a same-tick second
    // toggle build its whole-object save from the same stale snapshot,
    // silently reverting the first toggle server-side.
    if (permBusyRef.current) return
    permBusyRef.current = true
    permDirtyRef.current = true
    const prev = bannedRef.current
    const next: Banned = { ...prev, [key]: !allowed }
    bannedRef.current = next
    setBanned(next)
    setPermBusy(key)
    try {
      const updated = await client.setChatDefaultPermissions(peer, next)
      if (updated.defaultPermissions) {
        const rest = stripBanned(updated.defaultPermissions.raw)
        bannedRef.current = rest
        if (mountedRef.current) setBanned(rest)
      }
      props.setNotice('အဖွဲ့ဝင် အခွင့်အရေး သိမ်းပြီးပြီ။')
    } catch (e) {
      bannedRef.current = prev
      if (mountedRef.current) setBanned(prev)
      props.setError(errorToBurmese(e))
    } finally {
      permBusyRef.current = false
      if (mountedRef.current) setPermBusy(null)
    }
  }

  const isGroup = peer.type === 'chat' && peer.chatType !== 'channel'
  const currentKey = memberListKey(tab, query)
  // Rows on screen belong to an older tab/query (debounce or loading):
  // they stay visible but must not be acted on or appended to.
  const listStale = members !== null && !memberAppendAllowed(loadedKey, currentKey)

  return (
    <>
      {props.canManage && isGroup && (
        <>
          <p className="sheet-section">အဖွဲ့ဝင် အခွင့်အရေးများ</p>
          <p className="sheet-note">
            Admin မဟုတ်တဲ့ အဖွဲ့ဝင်အားလုံးအတွက် ပုံမှန် အခွင့်အရေးတွေ။
            ဖွင့်ထားရင် လုပ်လို့ရတယ်၊ ပိတ်ထားရင် မရဘူး။
          </p>
          {PERMS.map((item) => {
            const mediaKeys: PermKey[] = ['sendPhotos', 'sendVideos', 'sendRoundvideos',
              'sendVoices', 'sendAudios', 'sendDocs', 'sendStickers', 'sendGifs']
            const blockedByParent = (!!item.needs && !!banned[item.needs])
              || (!!banned.sendMedia && mediaKeys.includes(item.key))
            const allowed = !blockedByParent && !banned[item.key]
            const disabled = permBusy !== null || blockedByParent
            return (
              <label key={item.key}
                className={`toggle-row${disabled ? ' toggle-disabled' : ''}`}>
                <span className="toggle-main">
                  <strong>{item.title}</strong>
                  {(blockedByParent || item.desc) && (
                    <span>{blockedByParent
                      ? (banned.sendMessages
                        ? 'စာပို့ခွင့် ပိတ်ထားလို့ ဒါလည်း ပိတ်နေတယ်'
                        : 'Media ပို့ခွင့် ပိတ်ထားလို့ ဒါလည်း ပိတ်နေတယ်')
                      : item.desc}</span>
                  )}
                </span>
                <input type="checkbox" className="toggle-input" disabled={disabled}
                  checked={allowed}
                  onChange={(e) => void changePerm(item.key, e.target.checked)} />
                <span className="toggle-switch" aria-hidden="true" />
              </label>
            )
          })}
          <p className="sheet-section">Slow mode (စာပို့ချိန် ကန့်သတ်ချက်)</p>
          <p className="sheet-note">အဖွဲ့ဝင်တစ်ယောက် စာတစ်စောင်ပို့ပြီးရင် နောက်တစ်စောင် ပို့ဖို့ စောင့်ရမယ့်အချိန်။{slow === null ? ' အခြေအနေ တင်နေတယ်…' : ''}</p>
          <div className="chip-row" role="group" aria-label="Slow mode ရွေးမယ်">
            {SLOW.map(([sec, label]) => (
              <button key={sec} type="button" disabled={slowBusy || slow === null}
                className={slow === sec ? 'active' : ''}
                aria-pressed={slow === sec}
                onClick={() => void setSlowMode(sec)}>{label}</button>
            ))}
          </div>
        </>
      )}

      <p className="sheet-section">
        အဖွဲ့ဝင်များ{total !== null ? ` · ${total.toLocaleString()} ယောက်` : ''}
      </p>
      <div className="search-chips" role="tablist" aria-label="အဖွဲ့ဝင် အမျိုးအစား">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t}
            className={`search-chip small${tab === t ? ' active' : ''}`}
            onClick={() => { tabRef.current = t; setTab(t); setOpenId(null); setConfirm(null) }}>{label}</button>
        ))}
      </div>
      <input className="sheet-input" value={query}
        placeholder="အဖွဲ့ဝင် နာမည် / @username ရှာမယ်" aria-label="အဖွဲ့ဝင် ရှာမယ်"
        autoCapitalize="none" autoCorrect="off"
        onChange={(e) => {
          queryRef.current = e.target.value
          setQuery(e.target.value)
          // An open action panel from the previous search stayed armed
          // under the new query (tab switches already cleared it).
          setOpenId(null); setConfirm(null)
        }} />
      <div className="sheet-list member-sheet-list">
        {loading && members === null && <p className="list-status">ဖွင့်နေတယ်…</p>}
        {(loading || listStale) && members !== null && members.length > 0 && (
          <p className="list-status" role="status">ရှာနေတယ်…</p>
        )}
        {loadError && !loading && failedKey === currentKey && (
          <p className="list-status" role="alert">အဖွဲ့ဝင်စာရင်း တင်လို့ မရဘူး။{' '}
            <button type="button" className="inline-btn"
              onClick={() => load(tab, query,
                memberRetryAppend(failedAppendRef.current, failedKeyRef.current, currentKey))}>ပြန်စမ်းမယ်</button></p>
        )}
        {members !== null && members.length === 0 && !loading && !listStale && !(loadError && failedKey === currentKey) && (
          <p className="list-status">
            {tab === 'banned' ? 'ပိတ်ပင်ထားသူ မရှိဘူး'
              : tab === 'restricted' ? 'ကန့်သတ်ထားသူ မရှိဘူး'
              : tab === 'bots' ? 'Bot မရှိဘူး' : 'အဖွဲ့ဝင် မတွေ့ဘူး'}
          </p>
        )}
        {members?.map((m) => {
          const u = m.user
          const open = openId === u.id
          const manageable = props.canManage && !u.isSelf && m.status !== 'creator'
          const busyThis = busyId === u.id
          // Any in-flight member action (or a stale/loading list)
          // locks every row's actions, not just the busy row's.
          const busy = busyId !== null || loading || listStale
          return (
            <div key={u.id} className="admin-member">
              <button type="button" className="dialog-row admin-member-row"
                aria-expanded={manageable ? open : undefined}
                tabIndex={manageable ? undefined : -1}
                onClick={() => { if (manageable) { setOpenId(open ? null : u.id); setConfirm(null) } }}>
                <Avatar client={client} peer={u} size={38} />
                <span className="dialog-main">
                  <span className="dialog-name">{u.displayName}</span>
                  <span className="dialog-preview">
                    {u.username ? `@${u.username}` : ''}
                    {m.joinedDate ? `${u.username ? ' · ' : ''}ဝင်ခဲ့သည့်ရက် ${formatDateLabel(m.joinedDate, new Date(), true)}` : ''}
                  </span>
                </span>
                <span className={`role-badge${m.status === 'creator' || m.status === 'admin' ? ' role-badge-admin' : ''}`}>
                  {roleLabel(m)}
                </span>
              </button>
              {open && manageable && (
                <div className="admin-actions">
                  {confirm === `kick-${u.id}` || confirm === `ban-${u.id}` ? (
                    <>
                      <p className="sheet-note">
                        {confirm.startsWith('ban')
                          ? `${u.displayName} ကို ပိတ်ပင်လိုက်ရင် ပြန်ဝင်လို့ မရတော့ဘူး။ သေချာလား။`
                          : `${u.displayName} ကို ထုတ်လိုက်မလား။ နောက်မှ ပြန်ဝင်နိုင်တယ်။`}
                      </p>
                      <div className="chip-row">
                        <button type="button" disabled={busy}
                          onClick={() => void (confirm.startsWith('ban')
                            ? act(m, 'ban', () => client.banChatMember({ chatId: peer, participantId: u }),
                              `${u.displayName} ကို ပိတ်ပင်ပြီးပြီ။`)
                            : act(m, 'kick', () => client.kickChatMember({ chatId: peer, userId: u }),
                              `${u.displayName} ကို ထုတ်ပြီးပြီ။`))}>
                          {busyThis ? 'လုပ်နေတယ်…' : 'သေချာတယ်'}
                        </button>
                        <button type="button" disabled={busy} onClick={() => setConfirm(null)}>မလုပ်တော့ဘူး</button>
                      </div>
                    </>
                  ) : (
                    <div className="chip-row">
                      {m.status === 'admin'
                        ? <button type="button" disabled={busy} onClick={() => void demote(m)}>Admin ဖယ်မယ်</button>
                        : m.status !== 'banned' && (
                          <button type="button" disabled={busy} onClick={() => void promote(m)}>Admin ခန့်မယ်</button>
                        )}
                      {isGroup && m.status !== 'banned' && m.status !== 'admin' && (
                        m.status === 'restricted'
                          ? <button type="button" disabled={busy} onClick={() => void unmute(m)}>စာပို့ခွင့် ပြန်ဖွင့်မယ်</button>
                          : <>
                              <button type="button" disabled={busy} onClick={() => void mute(m, 1)}>၁ နာရီ ပိတ်မယ်</button>
                              <button type="button" disabled={busy} onClick={() => void mute(m, 24)}>၁ ရက် ပိတ်မယ်</button>
                              <button type="button" disabled={busy} onClick={() => void mute(m, null)}>အမြဲ ပိတ်မယ်</button>
                            </>
                      )}
                      {m.status === 'banned' || m.status === 'restricted'
                        ? <button type="button" disabled={busy}
                            onClick={() => void act(m, 'unban',
                              () => client.unbanChatMember({ chatId: peer, participantId: u }),
                              `${u.displayName} ရဲ့ ပိတ်ပင်မှု ဖယ်ပြီးပြီ။`)}>ပိတ်ပင်မှု ဖယ်မယ်</button>
                        : <>
                            <button type="button" disabled={busy} onClick={() => setConfirm(`kick-${u.id}`)}>ထုတ်မယ်</button>
                            <button type="button" className="danger-text" disabled={busy}
                              onClick={() => setConfirm(`ban-${u.id}`)}>ပိတ်ပင်မယ်</button>
                          </>}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {hasMore && !listStale && (
        <button type="button" className="btn-secondary" disabled={loadingMore || loading}
          onClick={() => load(tab, query, true)}>
          {loadingMore ? 'တင်နေတယ်…' : 'နောက်ထပ် အဖွဲ့ဝင်တွေ ပြမယ်'}</button>
      )}
      {!hasMore && (members?.length ?? 0) >= MEMBER_MAX
        && listTotal !== null && listTotal > MEMBER_MAX && (
        <p className="sheet-note">အဖွဲ့ဝင် {MEMBER_MAX} ယောက်အထိပဲ ပြလို့ရတယ်။ ကျန်တဲ့သူကို နာမည်နဲ့ ရှာပြီး ကြည့်ပါ။</p>
      )}
      {props.canManage && (
        <p className="sheet-note">အဖွဲ့ဝင်တစ်ယောက်ကို နှိပ်ရင် Admin ခန့်/ဖယ်၊ စာပို့ခွင့် ပိတ်၊ ထုတ်/ပိတ်ပင် လုပ်နိုင်တယ်။</p>
      )}
    </>
  )
}
