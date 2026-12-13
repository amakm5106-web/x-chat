import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { TgClient, User } from './telegram'
import { Avatar } from './avatar'
import { useBackLayer } from './backnav'
import { deletedFlagKey, shouldAutoAuth, isPhotoUrlExpired, preloadWindow, nextShowableIndex, nearestRegion, coarseCoords, nearestRegionDistanceKm, validatePhotoFile, photoRetryUrl, distanceLabel, type PhotoState } from './phoosarcore'
import './phoosar.css'

/* ဖူးစာ tab — PhooSar API client.
   Request economy (free-tier): one bootstrap on open, swipes batched
   (every 10 / on leave), long-poll queue+chat, no interval polling. */

/* Primary: Vercel gateway (reachable in Myanmar without VPN).
   Fallback: the Cloudflare Worker directly, used only when the
   gateway request fails at network level (or a GET gets a gateway
   502/503/504) — never on a real API error response. */
/* Same-origin first: /phoosar-api/* is rewritten by Vercel to the API
   gateway, so frontend+backend share one domain (no Cloudflare DNS
   problem in Myanmar, no CORS). Fallback: gateway absolute URL (for
   non-Vercel copies of the app). workers.dev is never contacted. */
const API = '/phoosar-api'
const API_FALLBACK = 'https://phoosar-api-mm.vercel.app'
const API_WORKER = 'https://phoosar-api.primren685.workers.dev'
const REGIONS = ['ရန်ကုန်', 'မန္တလေး', 'နေပြည်တော်', 'စစ်ကိုင်း', 'မကွေး', 'ပဲခူး', 'ဧရာဝတီ',
  'တနင်္သာရီ', 'ကချင်', 'ကယား', 'ကရင်', 'ချင်း', 'မွန်', 'ရခိုင်', 'ရှမ်း']
const AGE_RANGES = ['19 - 22 နှစ်', '23 - 26 နှစ်', '27 - 30 နှစ်', '31 နှစ်အထက်']

export interface PhooCard {
  id: number; nickname: string; firstName: string; ageRange: string
  region: string; bio: string; photoUrl: string | null; hasPhoto?: boolean; vip?: boolean; distanceKm?: number | null
}
interface Partner extends PhooCard { username: string; tgLink: string }
interface Match { id: string; matchedAt: number; partner: Partner }
interface MeProfile extends PhooCard {
  username: string; gender: string | null; ageRank: number
  locationAddress: string; ageVerified: boolean; profileComplete: boolean; deleted?: boolean
  hasUploadedPhoto?: boolean; hasLocation?: boolean
}
interface QueueState { status: 'idle' | 'waiting' | 'matched'; unread?: number }
interface AnonMsg { id: string; mine: boolean; text: string; createdAt: number }
type Segment = 'discover' | 'likes' | 'matches' | 'anon' | 'profile'

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/* Signed photoUrls must load through the gateway too (workers.dev
   needs a VPN in Myanmar); the gateway already rewrites them, this
   also covers fallback responses. Signature covers id+exp, not host. */
function gatewayUrls(value: unknown): unknown {
  if (typeof value === 'string') {
    if (value.startsWith(API_WORKER)) return API + value.slice(API_WORKER.length)
    if (value.startsWith(API_FALLBACK)) return API + value.slice(API_FALLBACK.length)
    return value
  }
  if (Array.isArray(value)) return value.map(gatewayUrls)
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value as Record<string, unknown>)) {
      (value as Record<string, unknown>)[k] = gatewayUrls((value as Record<string, unknown>)[k])
    }
  }
  return value
}

async function api<T>(token: string | null, path: string, init?: RequestInit): Promise<T> {
  const requestInit: RequestInit = {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  }
  const method = (init?.method ?? 'GET').toUpperCase()
  /* A hung fetch blocked auth forever (deadline only checked between
     polls). Long-polls declare wait=N; allow that plus slack. */
  const waitSec = Number(/[?&]wait=(\d+)/.exec(path)?.[1] ?? 0)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), (waitSec + 20) * 1000)
  requestInit.signal = ctrl.signal
  let res: Response
  let usedFallback = false
  try {
    res = await fetch(API + path, requestInit)
    /* Gateway down but answering 502/503/504: idempotent reads retry
       on the Worker; writes do not (the write may have landed). */
    if ((method === 'GET' || method === 'HEAD') && [502, 503, 504].includes(res.status)) {
      usedFallback = true
      res = await fetch(API_FALLBACK + path, requestInit)
    }
  } catch {
    /* Writes must not retry on the fallback: the first attempt may
       have landed (duplicate chat message / double swipe). */
    if (method !== 'GET' && method !== 'HEAD') {
      clearTimeout(timer)
      throw new ApiError(0, 'အင်တာနက် ချိတ်ဆက်မှု မရပါ၊ ပြန်စမ်းကြည့်ပါ')
    }
    try {
      usedFallback = true
      res = await fetch(API_FALLBACK + path, requestInit)
    } catch {
      clearTimeout(timer)
      throw new ApiError(0, 'အင်တာနက် ချိတ်ဆက်မှု မရပါ၊ ပြန်စမ်းကြည့်ပါ')
    }
  }
  clearTimeout(timer)
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) {
    throw new ApiError(res.status,
      typeof data.message === 'string' ? data.message : 'တစ်ခုခု မှားသွားပါတယ်၊ ပြန်စမ်းကြည့်ပါ')
  }
  /* Fallback answers keep Worker photoUrls: the gateway just failed,
     so pointing photos at it would break them for VPN users too. */
  return (usedFallback ? data : gatewayUrls(data)) as T
}

/* ---------- pure helpers (logic-tested) ---------- */
export function swipeBatchReady(pending: number, leaving: boolean): boolean {
  return pending > 0 && (pending >= 10 || leaving)
}
export function cardName(c: PhooCard): string {
  return c.nickname || c.firstName || 'အမည် မသိ'
}
export function dragAction(dx: number): 'like' | 'skip' | null {
  if (dx > 90) return 'like'
  if (dx < -90) return 'skip'
  return null
}
/* Seamless auth errors: bot blocked is the one case the user must fix. */
export function authErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? '')
  if (/USER_IS_BLOCKED|blocked/i.test(msg)) {
    return '@Xpatanarbot ကို block ထားလို့ အတည်ပြုလို့ မရပါ။ Bot ကို unblock လုပ်ပြီး ပြန်စမ်းကြည့်ပါ'
  }
  if (e instanceof ApiError) return e.message
  return 'အတည်ပြုလို့ မရပါ၊ ပြန်စမ်းကြည့်ပါ'
}

/* ---------- thin line icons ---------- */
const ip = {
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconHeart = ({ filled }: { filled?: boolean }) => (
  <svg {...ip} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20.5S3.5 15.4 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 5.8-8.5 10.9-8.5 10.9Z" />
  </svg>
)
const IconX = () => <svg {...ip}><path d="M6 6l12 12M18 6 6 18" /></svg>
const IconDots = () => (
  <svg {...ip}><circle cx="12" cy="5" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="19" r="1" fill="currentColor" /></svg>
)
const IconPerson = () => (
  <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
    <circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
  </svg>
)
const IconSearch = () => <svg {...ip}><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.6-4.6" /></svg>
const IconMatch = () => (
  <svg {...ip}><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" /><path d="M16 5.6a3.2 3.2 0 0 1 0 5.8M17.8 14.3a5.5 5.5 0 0 1 2.7 5.2" /></svg>
)
const IconAnon = () => (
  <svg {...ip}><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" /><path d="m9.5 9.5 5 5M14.5 9.5l-5 5" /></svg>
)
const IconUser = () => (
  <svg {...ip}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></svg>
)
const IconTrash = () => (
  <svg {...ip}><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5" /></svg>
)
const IconCamera = () => (
  <svg {...ip}><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2L9 4.5h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5v-9Z" /><circle cx="12" cy="13" r="3.6" /></svg>
)
const IconPin = () => (
  <svg {...ip}><path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11Z" /><circle cx="12" cy="10" r="2.8" /></svg>
)
const IconSend = () => (
  <svg {...ip}><path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8 21 3Z" /></svg>
)

function CardPhoto({ card, className }: { card: PhooCard; className: string }) {
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [loaded, setLoaded] = useState(false)
  /* Same component is reused when the photo changes (own profile after
     upload/delete, refreshed signed URL): a failed/loaded state from
     the OLD url must not stick to the new one. */
  const [seenUrl, setSeenUrl] = useState(card.photoUrl)
  if (seenUrl !== card.photoUrl) {
    setSeenUrl(card.photoUrl); setFailed(false); setRetry(0); setLoaded(false)
  }
  if (!card.photoUrl || failed) {
    const initial = [...cardName(card).trim()][0] || ''
    return (
      <div className={`${className} phoo-photo-empty`} aria-hidden="true">
        {initial ? <span className="phoo-photo-initial">{initial}</span> : <IconPerson />}
      </div>
    )
  }
  return <img className={`${className} phoo-photo-img${loaded ? ' loaded' : ''}`}
    src={photoRetryUrl(card.photoUrl, retry)} alt="" draggable={false}
    onLoad={() => setLoaded(true)}
    onError={() => { if (retry < 1) setRetry(1); else setFailed(true) }} />
}

function EmptyState(props: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="phoo-empty">
      <div className="phoo-empty-icon">{props.icon}</div>
      <strong>{props.title}</strong>
      <p>{props.text}</p>
      {props.action}
    </div>
  )
}
function SkeletonRows() {
  return (
    <div className="phoo-list" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="phoo-skel-row">
          <span className="phoo-skel phoo-skel-photo" />
          <span className="phoo-skel-lines"><span className="phoo-skel" /><span className="phoo-skel short" /></span>
        </div>
      ))}
    </div>
  )
}

export function PhoosarTab(props: {
  client: TgClient
  me: User
  onBadge: (n: number) => void
  onOpenUsername: (username: string) => void
  onOpenPeerId: (id: number) => void
}) {
  const tokenKey = `xchat-phoosar-token-${props.me.id}`
  const deletedKey = deletedFlagKey(props.me.id)
  const [deletedFlag, setDeletedFlag] = useState<boolean>(() => {
    try { return localStorage.getItem(deletedKey) === '1' } catch { return false }
  })
  const [token, setToken] = useState<string | null>(() => {
    try { return localStorage.getItem(tokenKey) } catch { return null }
  })
  const [phase, setPhase] = useState<'loading' | 'intro' | 'confirming' | 'welcome' | 'main' | 'error' | 'deleted'>(
    deletedFlag ? 'deleted' : token ? 'loading' : 'confirming')
  const [authStep, setAuthStep] = useState('')
  const [error, setError] = useState('')
  const [segment, setSegment] = useState<Segment>('discover')
  const [profile, setProfile] = useState<MeProfile | null>(null)
  const [cards, setCards] = useState<PhooCard[]>([])
  const [cardIdx, setCardIdx] = useState(0)
  const [likesCount, setLikesCount] = useState(0)
  const [likes, setLikes] = useState<PhooCard[] | null>(null)
  const [matches, setMatches] = useState<Match[]>([])
  const [queue, setQueue] = useState<QueueState>({ status: 'idle' })
  const [matchModal, setMatchModal] = useState<Partner | null>(null)
  const [showProfileForm, setShowProfileForm] = useState(false)
  const [notice, setNotice] = useState('')
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [menuCard, setMenuCard] = useState<PhooCard | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  /* Profile form has a save/photo/location in flight: deleting then
     could resurrect the profile (in-flight PUT) or lose the upload. */
  const [formBusy, setFormBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [bioExpanded, setBioExpanded] = useState(false)
  const rejoining = useRef(false)
  const pendingSwipes = useRef<{ targetId: number; action: 'like' | 'skip' }[]>([])
  const flushing = useRef(false)
  const refillDone = useRef(false)
  const alive = useRef(true)
  const authPromise = useRef<Promise<string | null> | null>(null)
  const dragStart = useRef<{ x: number; y: number } | null>(null)
  const photoStates = useRef(new Map<number, PhotoState>())
  const [, setPhotoTick] = useState(0)
  const photoRefreshDone = useRef(false)

  const showNotice = (t: string) => {
    setNotice(t)
    window.setTimeout(() => { if (alive.current) setNotice('') }, 3600)
  }

  const flushSwipes = useCallback(async (leaving = false) => {
    if (!token || flushing.current) return
    if (!swipeBatchReady(pendingSwipes.current.length, leaving)) return
    const batch = pendingSwipes.current.splice(0, 50)
    flushing.current = true
    try {
      const r = await api<{ results: { targetId: number; matched: boolean; match?: { partner: Partner }; error?: string }[] }>(
        token, '/swipes/batch', { method: 'POST', body: JSON.stringify({ swipes: batch }) })
      const hit = r.results.find((x) => x.matched && x.match)
      if (hit?.match && alive.current) {
        setMatchModal(hit.match.partner)
        setMatches((m) => [{ id: `m_${hit.targetId}`, matchedAt: Date.now() / 1000, partner: hit.match!.partner },
          ...m.filter((x) => x.partner.id !== hit.targetId)])
      }
      const limited = r.results.find((x) => x.error === 'like_limit' || x.error === 'swipe_limit')
      if (limited && alive.current) showNotice('ဒီနေ့ Like အကန့်အသတ် ပြည့်သွားပြီ၊ မနက်ဖြန် ပြန်ကြိုးစားပါ')
    } catch (e) {
      pendingSwipes.current.unshift(...batch)
      if (alive.current && e instanceof ApiError && e.status === 429) showNotice(e.message)
    } finally {
      flushing.current = false
    }
  }, [token])

  const bootstrap = useCallback(async (tok: string, freshAuth = false) => {
    const r = await api<{
      me: MeProfile; discover: PhooCard[]; likesIncomingCount: number
      matches: Match[]; queue: QueueState
    }>(tok, '/bootstrap')
    if (!alive.current) return
    if (r.me.deleted && !rejoining.current) {
      /* Deleted (here or another device): stay deleted, never auto re-enter. */
      try {
        localStorage.setItem(deletedKey, '1')
        localStorage.removeItem(tokenKey)
      } catch { /* ignore */ }
      setDeletedFlag(true); setToken(null); setProfile(null)
      setCards([]); setMatches([]); setLikes(null); setLikesCount(0); props.onBadge(0)
      setQueue({ status: 'idle' }); setPhase('deleted')
      return
    }
    setProfile(r.me)
    photoStates.current.clear(); photoRefreshDone.current = false
    setCards(r.discover); setCardIdx(0); refillDone.current = false
    setLikesCount(r.likesIncomingCount); props.onBadge(r.likesIncomingCount)
    setMatches(r.matches); setQueue(r.queue)
    setShowProfileForm(!r.me.profileComplete)
    if (!r.me.profileComplete) setSegment('profile')
    void freshAuth
    setPhase('main')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deletedKey, tokenKey])

  /* ----- AUTO auth (user direction 2026-12-12 22:42): tab opens ->
     X Chat itself sends "/start auth_<code>" to @Xpatanarbot via MTProto,
     long-polls, token, bootstrap. No button, no t.me link, no opening
     Telegram. The bot confirms the sender identity to the API, so a
     client-claimed id alone is never trusted. Bot chat archived after. */
  const autoAuth = useCallback((opts?: { silent?: boolean; skipBootstrap?: boolean }): Promise<string | null> => {
    if (authPromise.current) return authPromise.current
    const run = (async (): Promise<string | null> => {
      setError('')
      if (!opts?.silent) { setPhase('confirming'); setAuthStep('ဝင်နေတယ်…') }
      try {
        const r = await api<{ code: string }>(null, '/auth/code/start', { method: 'POST', body: '{}' })
        const bot = await props.client.getPeer('Xpatanarbot')
        await props.client.sendText(bot, `/start auth_${r.code}`)
        const deadline = Date.now() + 20 * 1000
        while (Date.now() < deadline && alive.current) {
          const p = await api<{ status: string; token?: string }>(
            null, `/auth/code/poll?code=${encodeURIComponent(r.code)}&wait=5`)
          if (p.status === 'ok' && p.token) {
            try { localStorage.setItem(tokenKey, p.token) } catch { /* ignore */ }
            setToken(p.token)
            if (!opts?.silent) setAuthStep('Profile ဖွင့်နေတယ်…')
            props.client.archiveChats(bot).catch(() => { /* ignore */ })
            if (!opts?.skipBootstrap) await bootstrap(p.token)
            return p.token
          }
          if (p.status === 'expired') break
        }
        if (alive.current && !opts?.silent) {
          setError('အတည်ပြုချိန် ကုန်သွားပြီ၊ ပြန်စမ်းကြည့်ပါ')
          setPhase('intro')
        }
        return null
      } catch (e) {
        if (!alive.current) return null
        if (!opts?.silent) {
          setError(authErrorText(e))
          setPhase('intro')
        }
        return null
      } finally {
        authPromise.current = null
      }
    })()
    authPromise.current = run
    return run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap, tokenKey])

  useEffect(() => {
    alive.current = true
    if (deletedFlag) {
      /* Stay on deleted screen; no auto /start, no bootstrap. */
      if (token) {
        try { localStorage.removeItem(tokenKey) } catch { /* ignore */ }
        setToken(null)
      }
      setPhase('deleted')
    } else if (token) {
      bootstrap(token).catch((e) => {
        if (!alive.current) return
        if (e instanceof ApiError && e.status === 401) {
          /* Expired token: auto re-auth, same as first open. */
          try { localStorage.removeItem(tokenKey) } catch { /* ignore */ }
          setToken(null)
          void autoAuth()
        } else {
          setError(e instanceof Error ? e.message : 'ဖွင့်လို့ မရပါ')
          setPhase('error')
        }
      })
    } else if (shouldAutoAuth(token, deletedFlag)) {
      void autoAuth()
    }
    const onVis = () => { if (document.hidden) void flushSwipes(true) }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', onVis)
      void flushSwipes(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ----- discover ----- */
  const current = cards[cardIdx]
  const currentPhotoState = current ? photoStates.current.get(current.id) : undefined

  /* Photo-ready gate (user 2026-12-13): preload next 5 card photos;
     a card is shown only when its photo actually loaded — absent/failed
     photos auto-skip WITHOUT recording a swipe, never a placeholder. */
  useEffect(() => {
    if (phase !== 'main' || segment !== 'discover') return
    const showable = nextShowableIndex(cards, cardIdx, photoStates.current)
    if (showable !== cardIdx) { setCardIdx(showable); setBioExpanded(false); return }
    const cur = cards[cardIdx]
    if (cur && isPhotoUrlExpired(cur.photoUrl, Date.now() / 1000) && token && !photoRefreshDone.current) {
      /* Signed URLs expired while tab sat open: one bootstrap refresh. */
      photoRefreshDone.current = true
      bootstrap(token).catch(() => { photoRefreshDone.current = false })
      return
    }
    for (const card of preloadWindow(cards, cardIdx, photoStates.current, 5)) {
      if (!card.photoUrl || isPhotoUrlExpired(card.photoUrl, Date.now() / 1000)) {
        photoStates.current.set(card.id, 'failed')
        setPhotoTick((n) => n + 1)
        continue
      }
      photoStates.current.set(card.id, 'loading')
      const img = new Image()
      img.onload = () => {
        photoStates.current.set(card.id, 'ready')
        if (alive.current) setPhotoTick((n) => n + 1)
      }
      img.onerror = () => {
        photoStates.current.set(card.id, 'failed')
        if (alive.current) setPhotoTick((n) => n + 1)
      }
      img.src = card.photoUrl
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, cardIdx, phase, segment, token, currentPhotoState])
  /* Deck exhausted by swipes OR photo auto-skips: refill from API
     (server recycles oldest skips) instead of dead-ending empty.
     Auto-skip alone never triggered refill before — that drained the
     deck to "ပြစရာ ကုန်သွားပြီ" with thousands of profiles left. */
  const exhaustRefillDone = useRef(false)
  useEffect(() => {
    if (phase !== 'main' || segment !== 'discover' || !token) return
    if (cardIdx < cards.length || exhaustRefillDone.current) return
    exhaustRefillDone.current = true
    void flushSwipes(true)
    api<{ cards: PhooCard[] }>(token, '/discover?limit=50')
      .then((r) => {
        if (!alive.current) return
        const seen = new Set(cards.map((c) => c.id))
        const freshCards = r.cards.filter((c) => !seen.has(c.id))
        if (freshCards.length) {
          setCards((prev) => [...prev, ...freshCards])
          exhaustRefillDone.current = false
        } else if (r.cards.length) {
          /* Only recycled cards we already photo-failed: show them with
             placeholder rather than empty (relaxed photo gate). */
          for (const c of r.cards) photoStates.current.delete(c.id)
          setCards(r.cards); setCardIdx(0); setPhotoTick((n) => n + 1)
        }
      })
      .catch(() => { exhaustRefillDone.current = false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardIdx, cards, phase, segment, token])

  const swipeCurrent = (action: 'like' | 'skip') => {
    if (!current || photoStates.current.get(current.id) !== 'ready') return
    pendingSwipes.current.push({ targetId: current.id, action })
    setDrag(null); setBioExpanded(false)
    const next = cardIdx + 1
    setCardIdx(next)
    void flushSwipes(false)
    if (token && !refillDone.current && cards.length - next < 10) {
      refillDone.current = true
      api<{ cards: PhooCard[] }>(token, '/discover?limit=50')
        .then((r) => {
          if (!alive.current) return
          setCards((prev) => {
            const seen = new Set(prev.map((c) => c.id))
            return [...prev, ...r.cards.filter((c) => !seen.has(c.id))]
          })
          refillDone.current = false
        })
        .catch(() => { refillDone.current = false })
    }
  }

  const blockOrReport = async (card: PhooCard, kind: 'block' | 'report') => {
    setMenuCard(null)
    if (!token) return
    try {
      await api(token, kind === 'block' ? '/block' : '/report', {
        method: 'POST',
        body: JSON.stringify(kind === 'block' ? { targetId: card.id } : { targetId: card.id, reason: '' }),
      })
      setCards((prev) => prev.filter((c) => c.id !== card.id))
      setLikes((prev) => prev?.filter((c) => c.id !== card.id) ?? prev)
      showNotice(kind === 'block' ? 'ပိတ်လိုက်ပါပြီ' : 'တိုင်ကြားမှု ပို့ပြီးပါပြီ')
    } catch (e) {
      showNotice(e instanceof Error ? e.message : 'မအောင်မြင်ပါ')
    }
  }

  const openLikes = async () => {
    setSegment('likes')
    if (!token || likes !== null) return
    try {
      const r = await api<{ count: number; cards: PhooCard[] }>(token, '/likes/incoming')
      if (!alive.current) return
      setLikes(r.cards); setLikesCount(r.count); props.onBadge(r.count)
    } catch (e) {
      showNotice(e instanceof Error ? e.message : 'ဖွင့်လို့ မရပါ')
      setLikes([])
    }
  }

  const likeBack = async (card: PhooCard) => {
    if (!token) return
    setLikes((prev) => prev?.filter((c) => c.id !== card.id) ?? prev)
    setLikesCount((n) => { const v = Math.max(0, n - 1); props.onBadge(v); return v })
    try {
      const r = await api<{ matched: boolean; match?: { partner: Partner } }>(
        token, '/swipe', { method: 'POST', body: JSON.stringify({ targetId: card.id, action: 'like' }) })
      if (r.matched && r.match && alive.current) {
        setMatchModal(r.match.partner)
        setMatches((m) => [{ id: `m_${card.id}`, matchedAt: Date.now() / 1000, partner: r.match!.partner }, ...m])
      }
    } catch (e) {
      showNotice(e instanceof Error ? e.message : 'မအောင်မြင်ပါ')
    }
  }

  const skipLike = (card: PhooCard) => {
    setLikes((prev) => prev?.filter((c) => c.id !== card.id) ?? prev)
    setLikesCount((n) => { const v = Math.max(0, n - 1); props.onBadge(v); return v })
    pendingSwipes.current.push({ targetId: card.id, action: 'skip' })
    void flushSwipes(true)
  }

  const openPartner = (p: Partner) => {
    setMatchModal(null)
    if (p.username) props.onOpenUsername(p.username)
    else props.onOpenPeerId(p.id)
  }

  useBackLayer('phoosar:delete', 65, confirmDelete && !deleting, () => setConfirmDelete(false))
  useBackLayer('phoosar:menu', 65, !!menuCard, () => setMenuCard(null))
  useBackLayer('phoosar:match', 70, !!matchModal, () => setMatchModal(null))

  const deleteProfile = async () => {
    if (!token || deleting) return
    setDeleting(true); setDeleteError('')
    try {
      try {
        await api(token, '/me', { method: 'DELETE' })
      } catch (e) {
        /* Expired token used to dead-end delete (retry hit the same 401
           forever): silently re-auth via auto /start, retry DELETE once. */
        if (!(e instanceof ApiError) || e.status !== 401) throw e
        const fresh = await autoAuth({ silent: true, skipBootstrap: true })
        if (!fresh) throw new Error('အတည်ပြုလို့ မရပါ၊ ပြန်စမ်းကြည့်ပါ')
        await api(fresh, '/me', { method: 'DELETE' })
      }
      rejoining.current = false
      try {
        localStorage.setItem(deletedKey, '1')
        localStorage.removeItem(tokenKey)
      } catch { /* ignore */ }
      setDeletedFlag(true)
      pendingSwipes.current = []
      setToken(null); setProfile(null); setCards([]); setCardIdx(0)
      setLikes(null); setLikesCount(0); props.onBadge(0)
      setMatches([]); setQueue({ status: 'idle' }); setMenuCard(null); setMatchModal(null)
      setConfirmDelete(false); setShowProfileForm(false); setSegment('discover')
      setPhase('deleted')
    } catch (e) {
      /* Error INSIDE the sheet (notice sits under the overlay) + retry. */
      setDeleteError(e instanceof Error ? e.message : 'Profile ဖျက်လို့ မရပါ၊ ပြန်စမ်းကြည့်ပါ')
    } finally { setDeleting(false) }
  }

  /* ----- render ----- */
  return (
    <div className="phoo-page">
      {/* No title header (user 2026-12-13): the segmented bar itself is
          the raised frosted header at the very top, like Settings. */}

      {notice && <div className="phoo-notice" role="status">{notice}</div>}

      {phase === 'loading' && (
        <div className="phoo-loading" aria-label="ဖွင့်နေတယ်">
          <div className="phoo-skel phoo-skel-segments" />
          <div className="phoo-skel phoo-skel-card" />
          <p>ဖွင့်နေတယ်…</p>
        </div>
      )}

      {phase === 'deleted' && (
        <div className="phoo-intro">
          <div className="phoo-intro-icon"><IconTrash /></div>
          <h2>Profile ဖျက်ပြီးပါပြီ</h2>
          <p>ကိုယ့် profile ကို ရှာမယ်ထဲမှာ မပြတော့ဘူး။ နောက်မှ ပြန်သုံးချင်ရင်
            profile အသစ် ပြန်ဖြည့်ပြီး စလို့ရတယ်။</p>
          <button type="button" className="btn-primary phoo-wide-btn" onClick={() => {
            rejoining.current = true
            try { localStorage.removeItem(deletedKey) } catch { /* ignore */ }
            setDeletedFlag(false)
            void autoAuth()
          }}>
            Profile အသစ် ပြန်စမယ်
          </button>
        </div>
      )}

      {phase === 'error' && (
        <div className="phoo-center">
          <p>{error}</p>
          <button type="button" className="btn-primary phoo-wide-btn"
            onClick={() => { setPhase('loading'); if (token) bootstrap(token).catch(() => setPhase('error')) }}>
            ပြန်စမ်းမယ်
          </button>
        </div>
      )}

      {(phase === 'intro' || phase === 'confirming') && (
        <div className="phoo-intro">
          <Avatar client={props.client} peer={props.me} size={88} />
          <h2>{props.me.displayName}</h2>
          {props.me.username && <p className="phoo-intro-username">@{props.me.username}</p>}
          <p>ဒီ profile နဲ့ ဖူးစာ စသုံးမယ်။ Profile တွေ ကြည့်ပြီး Like လုပ်ပါ။
            နှစ်ဖက်လုံး Like ဖြစ်ရင် match ဖြစ်ပြီး Telegram profile လဲပေးမယ်။
            Anonymous chat မှာတော့ ကိုယ့်အချက်အလက် မပေါ်ဘူး။</p>
          {error && <p className="phoo-error">{error}</p>}
          {phase === 'confirming' ? (
            <div className="phoo-center"><div className="phoo-spinner" /><p>{authStep || 'ဝင်နေတယ်…'}</p></div>
          ) : (
            <button type="button" className="btn-primary phoo-wide-btn" onClick={() => void autoAuth()}>
              ပြန်စမ်းမယ်
            </button>
          )}
        </div>
      )}

      {phase === 'welcome' && profile && (
        <div className="phoo-intro">
          <p className="phoo-intro-note">ပြန်လာတာ ကြိုဆိုပါတယ်</p>
          <div className="phoo-welcome-card">
            <CardPhoto card={profile} className="phoo-welcome-photo" />
            <div className="phoo-card-info">
              <div className="phoo-card-name">{cardName(profile)}</div>
              <div className="phoo-card-meta">
                {[profile.ageRange, profile.region].filter(Boolean).join(' · ')}
              </div>
              {profile.bio && <p className="phoo-card-bio">{profile.bio}</p>}
            </div>
          </div>
          <button type="button" className="btn-primary phoo-wide-btn" onClick={() => setPhase('main')}>
            ဆက်သုံးမယ်
          </button>
        </div>
      )}

      {phase === 'main' && profile && (
        <>
          <nav className="phoo-segments" aria-label="ဖူးစာ">
            <span className="phoo-seg-pill" aria-hidden="true"
              style={{ transform: `translateX(${(['discover', 'likes', 'matches', 'anon', 'profile'] as Segment[]).indexOf(segment) * 100}%)` }} />
            {([
              ['discover', 'ရှာမယ်', <IconSearch key="i" />, 0],
              ['likes', 'Like များ', <IconHeart key="i" />, likesCount],
              ['matches', 'Match များ', <IconMatch key="i" />, matches.length],
              ['anon', 'Anonymous', <IconAnon key="i" />, 0],
              ['profile', 'Profile', <IconUser key="i" />, 0],
            ] as [Segment, string, ReactNode, number][]).map(([id, label, icon, badge]) => (
              <button key={id} type="button" aria-pressed={segment === id}
                aria-label={badge ? `${label} ${badge}` : label}
                className={segment === id ? 'active' : ''}
                onClick={() => {
                  if (id === 'likes') void openLikes()
                  else { void flushSwipes(true); setSegment(id) }
                }}>
                <span className="phoo-seg-icon">{icon}
                  {badge > 0 && <span className="phoo-seg-badge">{badge > 99 ? '99+' : badge}</span>}
                </span>
                <span className="phoo-seg-label">{label}</span>
              </button>
            ))}
          </nav>

          {/* Profile page stays mounted (hidden) across segments:
              unsaved edits/age-confirm/coords and in-flight
              save/photo state survive a tab switch. */}
          <div className="phoo-profile-page"
            style={segment === 'profile' ? undefined : { display: 'none' }}>
              <div className="phoo-profile-card">
                <CardPhoto card={profile} className="phoo-profile-photo" />
                <div className="phoo-profile-info">
                  <div className="phoo-card-name">{cardName(profile)}
                    {profile.vip && <span className="phoo-vip">VIP</span>}</div>
                  <div className="phoo-card-meta">
                    {[profile.ageRange, profile.region].filter(Boolean).join(' · ') || 'အချက်အလက် မပြည့်သေးဘူး'}
                  </div>
                  {profile.bio && <p className="phoo-card-bio">{profile.bio}</p>}
                  <span className={`phoo-profile-state${profile.profileComplete ? ' ok' : ''}`}>
                    {profile.profileComplete ? 'ရှာမယ်ထဲမှာ ပြနေတယ်' : 'မပြည့်စုံသေးလို့ မပြသေးဘူး'}
                  </span>
                </div>
              </div>
              {/* key: account/deleted-state change remounts the form, so
                  preview/coords/age-confirm never leak across accounts
                  or from a deleted profile into the rejoin setup. */}
              <ProfileForm key={`${profile.id}-${profile.deleted ? 'deleted' : 'active'}`}
                token={token!} profile={profile}
                fallbackName={profile.deleted ? '' : props.me.displayName}
                onSaved={(p) => { setProfile(p); setShowProfileForm(false); showNotice('Profile သိမ်းပြီးပါပြီ'); if (token) void bootstrap(token) }}
                onPhotoChanged={(p, removed) => {
                  /* Photo only: no bootstrap (it reset discover cards and
                     claimed unsaved form edits were saved). */
                  setProfile(p)
                  showNotice(removed ? 'တင်ထားတဲ့ပုံ ဖျက်ပြီးပါပြီ' : 'ပုံ တင်ပြီးပါပြီ')
                }}
                onBusyChange={setFormBusy}
                onError={showNotice} />
              <div className="phoo-danger-card">
                <button type="button" className="phoo-delete-btn" disabled={formBusy}
                onClick={() => { setDeleteError(''); setConfirmDelete(true) }}>
                  <IconTrash /><span>Profile ဖျက်မယ်</span>
                </button>
              </div>
          </div>
          {segment === 'profile' ? null : segment === 'discover' ? (
            !profile.profileComplete ? (
              <EmptyState icon={<IconUser />} title="Profile အရင် ဖြည့်ပါ"
                text="ရှာဖို့ ကိုယ့် profile ပြည့်စုံအောင် ဖြည့်မှ တခြားသူတွေလည်း ကိုယ့်ကို မြင်ရမယ်"
                action={<button type="button" className="btn-primary phoo-wide-btn"
                  onClick={() => setSegment('profile')}>Profile ဖြည့်မယ်</button>} />
            ) : current && currentPhotoState !== 'ready' ? (
              <div className="phoo-discover" aria-label="ပုံ တင်နေတယ်">
                <div className="phoo-skel phoo-skel-card" />
              </div>
            ) : current ? (
              <div className="phoo-discover">
                <div className="phoo-card"
                  style={drag ? { transform: `translate(${drag.dx}px, ${drag.dy * 0.4}px) rotate(${drag.dx / 18}deg)` } : undefined}
                  onPointerDown={(e) => { dragStart.current = { x: e.clientX, y: e.clientY }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId) }}
                  onPointerMove={(e) => {
                    if (!dragStart.current) return
                    setDrag({ dx: e.clientX - dragStart.current.x, dy: e.clientY - dragStart.current.y })
                  }}
                  onPointerUp={() => {
                    const a = drag ? dragAction(drag.dx) : null
                    dragStart.current = null
                    if (a) swipeCurrent(a); else setDrag(null)
                  }}
                  onPointerCancel={() => { dragStart.current = null; setDrag(null) }}>
                  <CardPhoto card={current} className="phoo-card-photo" />
                  {drag && drag.dx > 30 && <span className="phoo-stamp phoo-stamp-like">LIKE</span>}
                  {drag && drag.dx < -30 && <span className="phoo-stamp phoo-stamp-skip">SKIP</span>}
                  <button type="button" className="phoo-card-menu-btn" aria-label="နောက်ထပ်"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setMenuCard(current)}><IconDots /></button>
                  <div className="phoo-card-info">
                    <div className="phoo-card-name">
                      {cardName(current)}
                      {current.vip && <span className="phoo-vip">VIP</span>}
                    </div>
                    <div className="phoo-card-meta">
                      {[current.ageRange, current.region, distanceLabel(current.distanceKm)].filter(Boolean).join(' · ')}
                    </div>
                    {current.bio && (
                    <>
                      <p className={`phoo-card-bio${bioExpanded ? '' : ' clamped'}`}>{current.bio}</p>
                      {current.bio.length > 180 && (
                        <button type="button" className="phoo-bio-more"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => setBioExpanded((v) => !v)}>
                          {bioExpanded ? 'ချုံ့မယ်' : 'အပြည့်ဖတ်မယ်'}
                        </button>
                      )}
                    </>
                  )}
                  </div>
                </div>
                <div className="phoo-actions">
                  <button type="button" className="phoo-action phoo-action-skip" aria-label="Skip"
                    onClick={() => swipeCurrent('skip')}><IconX /></button>
                  <button type="button" className="phoo-action phoo-action-like" aria-label="Like"
                    onClick={() => swipeCurrent('like')}><IconHeart filled /></button>
                </div>
              </div>
            ) : (
              <EmptyState icon={<IconSearch />} title="ပြစရာ ကုန်သွားပြီ"
                text="အခု profile အသစ် မရှိတော့ဘူး၊ နောက်မှ ပြန်လာကြည့်ပါ"
                action={<button type="button" className="btn-secondary phoo-wide-btn"
                  onClick={() => { void flushSwipes(true); if (token) { setPhase('loading'); bootstrap(token).catch(() => setPhase('main')) } }}>
                  ပြန်ရှာမယ်
                </button>} />
            )
          ) : segment === 'likes' ? (
            <div className="phoo-list">
              {likes === null && <SkeletonRows />}
              {likes !== null && likes.length === 0 && (
                <EmptyState icon={<IconHeart />} title="Like မရှိသေးဘူး"
                  text="ကိုယ့်ကို Like လုပ်ထားသူ ရှိလာရင် ဒီမှာ ပေါ်မယ်"
                  action={<button type="button" className="btn-secondary phoo-wide-btn"
                    onClick={() => setSegment('discover')}>ရှာမယ် သွားမယ်</button>} />
              )}
              {likes?.map((c) => (
                <div key={c.id} className="phoo-row">
                  <CardPhoto card={c} className="phoo-row-photo" />
                  <div className="phoo-row-main">
                    <strong>{cardName(c)}</strong>
                    <span>{[c.ageRange, c.region, distanceLabel(c.distanceKm)].filter(Boolean).join(' · ')}</span>
                    {c.bio && <span className="phoo-row-bio">{c.bio}</span>}
                  </div>
                  <button type="button" className="phoo-mini-btn" aria-label="Skip" onClick={() => skipLike(c)}><IconX /></button>
                  <button type="button" className="phoo-mini-btn phoo-mini-like" aria-label="Like ပြန်လုပ်မယ်"
                    onClick={() => void likeBack(c)}><IconHeart filled /></button>
                </div>
              ))}
            </div>
          ) : segment === 'matches' ? (
            <div className="phoo-list">
              {matches.length === 0 && (
                <EmptyState icon={<IconMatch />} title="Match မရှိသေးဘူး"
                  text="နှစ်ဖက်လုံး Like ဖြစ်ရင် ဒီမှာ ပေါ်ပြီး Telegram မှာ စကားပြောလို့ရမယ်"
                  action={<button type="button" className="btn-secondary phoo-wide-btn"
                    onClick={() => setSegment('discover')}>ရှာမယ် သွားမယ်</button>} />
              )}
              {matches.map((m) => (
                <button key={m.id} type="button" className="phoo-row phoo-row-btn"
                  onClick={() => openPartner(m.partner)}>
                  <CardPhoto card={m.partner} className="phoo-row-photo" />
                  <span className="phoo-row-main">
                    <strong>{cardName(m.partner)}</strong>
                    <span>{m.partner.username ? `@${m.partner.username}` : [m.partner.ageRange, m.partner.region].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="phoo-row-heart"><IconHeart filled /></span>
                </button>
              ))}
            </div>
          ) : (
            <AnonChat token={token!} queue={queue} setQueue={setQueue} onError={showNotice} />
          )}
        </>
      )}

      {confirmDelete && createPortal(
        <div className="phoo-overlay" onClick={() => { if (!deleting) setConfirmDelete(false) }}>
          <div className="phoo-sheet" role="alertdialog" aria-label="Profile ဖျက်မယ်"
            onClick={(e) => e.stopPropagation()}>
            <div className="phoo-sheet-icon"><IconTrash /></div>
            <h2>Profile ဖျက်မှာလား</h2>
            <ul className="phoo-sheet-list">
              <li>ကိုယ့် profile ကို ရှာမယ်ထဲမှာ မပြတော့ဘူး၊ တခြားသူ Like လုပ်လို့ မရတော့ဘူး</li>
              <li>App ထဲက Like များနဲ့ Match များ ပျောက်သွားမယ်</li>
              <li>Anonymous chat ရှိနေရင် ပြီးဆုံးသွားမယ်</li>
              <li>Telegram အကောင့်ကိုတော့ ဘာမှ မထိခိုက်ဘူး</li>
              <li>နောက်မှ ပြန်သုံးချင်ရင် profile အသစ် ပြန်ဖြည့်ပြီး စလို့ရတယ်</li>
            </ul>
            {deleteError && <p className="phoo-error" role="alert">{deleteError}</p>}
            <button type="button" className="phoo-danger-btn" disabled={deleting}
              onClick={() => void deleteProfile()}>
              {deleting ? 'ဖျက်နေတယ်…' : deleteError ? 'ပြန်စမ်းမယ်' : 'ဟုတ်တယ်၊ ဖျက်မယ်'}
            </button>
            <button type="button" className="btn-secondary phoo-wide-btn" disabled={deleting}
              onClick={() => setConfirmDelete(false)}>မဖျက်တော့ဘူး</button>
          </div>
        </div>, document.body)}

      {menuCard && createPortal(
        <div className="phoo-overlay" onClick={() => setMenuCard(null)}>
          <div className="phoo-menu" role="dialog" aria-modal="true" aria-label="ရွေးချယ်စရာ"
            onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => void blockOrReport(menuCard, 'report')}>တိုင်ကြားမယ်</button>
            <button type="button" className="phoo-menu-danger" onClick={() => void blockOrReport(menuCard, 'block')}>ပိတ်မယ်</button>
            <button type="button" onClick={() => setMenuCard(null)}>မလုပ်တော့ဘူး</button>
          </div>
        </div>, document.body)}

      {matchModal && createPortal(
        <div className="phoo-overlay">
          <div className="phoo-match" role="dialog" aria-modal="true" aria-label="Match ဖြစ်ပြီ">
            <div className="phoo-match-icon"><IconHeart filled /></div>
            <h2>Match ဖြစ်ပြီ</h2>
            <CardPhoto card={matchModal} className="phoo-match-photo" />
            <strong>{cardName(matchModal)}</strong>
            {matchModal.username && <span className="phoo-card-meta">@{matchModal.username}</span>}
            <button type="button" className="btn-primary phoo-wide-btn"
              onClick={() => openPartner(matchModal)}>Telegram မှာ စကားပြောမယ်</button>
            <button type="button" className="btn-secondary phoo-wide-btn"
              onClick={() => setMatchModal(null)}>ဆက်ရှာမယ်</button>
          </div>
        </div>, document.body)}
    </div>
  )
}

/* Compress device photo client-side: max 800px, JPEG, target <250KB.
   Decode failures (HEIC on Android Chrome, corrupt file) surface as
   English DOMExceptions — always rethrow Burmese. */
async function compressPhoto(file: File): Promise<{ mime: string; data: string }> {
  let bmp: ImageBitmap
  try {
    /* imageOrientation: honour EXIF rotation, else portrait phone
       photos upload sideways on browsers that default to 'none'. */
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    try { bmp = await createImageBitmap(file) } catch {
      throw new Error('ဒီပုံကို ဖတ်လို့ မရပါ (HEIC ပုံ ဖြစ်နိုင်တယ်)။ JPG/PNG ပုံ ရွေးပါ၊ ဒါမှမဟုတ် screenshot ရိုက်ပြီး တင်ပါ')
    }
  }
  try {
    if (!bmp.width || !bmp.height || bmp.width * bmp.height > 60_000_000) {
      throw new Error('ပုံ အရမ်းကြီးတယ်၊ ပိုသေးတဲ့ပုံ ရွေးပါ')
    }
    let scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height))
    for (let attempt = 0; attempt < 5; attempt++) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bmp.width * scale))
      canvas.height = Math.max(1, Math.round(bmp.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('ပုံ ပြင်လို့ မရပါ၊ ပြန်စမ်းကြည့်ပါ')
      /* JPEG has no alpha: transparent PNGs would go black. */
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.34, 0.82 - attempt * 0.12))
      const data = dataUrl.split(',')[1] ?? ''
      if (!data) throw new Error('ပုံ ပြင်လို့ မရပါ၊ တခြားပုံ ရွေးပါ')
      if (dataUrl.length < 340_000) return { mime: 'image/jpeg', data }
      scale *= 0.75
    }
    throw new Error('ပုံ အရမ်းကြီးတယ်၊ ပိုသေးတဲ့ပုံ ရွေးပါ')
  } finally { bmp.close() }
}

function ProfileForm(props: {
  token: string; profile: MeProfile; fallbackName?: string
  onSaved: (p: MeProfile) => void; onError: (t: string) => void
  onPhotoChanged: (p: MeProfile, removed: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  /* Rejoin after delete: empty setup, no old data — every field, not
     just the nickname (age-confirm/coords must be given afresh). */
  const gone = Boolean(props.profile.deleted)
  const [nickname, setNickname] = useState(gone
    ? '' : props.profile.nickname || props.profile.firstName || props.fallbackName || '')
  const [gender, setGender] = useState(gone ? '' : props.profile.gender || '')
  const [ageRange, setAgeRange] = useState(gone ? '' : props.profile.ageRange || '')
  const [region, setRegion] = useState(gone ? '' : props.profile.region || '')
  const [bio, setBio] = useState(gone ? '' : props.profile.bio || '')
  /* Age-confirm persists server-side (age_verified): an already
     verified profile starts checked; unchecking blocks saving. */
  const [confirmAge, setConfirmAge] = useState(!gone && props.profile.ageVerified)
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [previewFailedFor, setPreviewFailedFor] = useState<string | null>(null)
  const [locBusy, setLocBusy] = useState(false)
  const [locError, setLocError] = useState('')
  const [locNote, setLocNote] = useState(!gone && props.profile.hasLocation
    ? 'Location ထည့်ထားပြီးပြီ (ဒေသနဲ့ အကွာအဝေး ခန့်မှန်းပဲ ပြမယ်)'
    : '')
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null)
  /* Manual region change after location was stored: clear the stored
     coords on save too, else distance still reveals the old spot. */
  const [coordsCleared, setCoordsCleared] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  /* Ref guards: state guards lose to a double-tap before re-render. */
  const photoBusyRef = useRef(false)
  const saveBusyRef = useRef(false)
  const locBusyRef = useRef(false)
  const manualRegionWhileLocating = useRef(false)
  useEffect(() => {
    return () => { props.onBusyChange(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    props.onBusyChange(busy || photoBusy || locBusy)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, photoBusy, locBusy])

  const uploadPhoto = async (file: File | undefined) => {
    if (!file || photoBusyRef.current || saveBusyRef.current) return
    const bad = validatePhotoFile(file)
    if (bad === 'too_large') { props.onError('ပုံ အရမ်းကြီးတယ် (25MB ကျော်)၊ ပိုသေးတဲ့ပုံ ရွေးပါ'); return }
    if (bad) { props.onError('ပုံဖိုင်ပဲ ရွေးပါ (JPG/PNG)'); return }
    photoBusyRef.current = true
    setPhotoBusy(true)
    try {
      const { mime, data } = await compressPhoto(file)
      const r = await api<{ user: MeProfile }>(props.token, '/me/photo', {
        method: 'POST', body: JSON.stringify({ mime, data }),
      })
      setPhotoPreview(`data:${mime};base64,${data}`)
      setPreviewFailedFor(null)
      props.onPhotoChanged(r.user, false)
    } catch (e) {
      props.onError(e instanceof ApiError || (e instanceof Error && /[က-႟]/.test(e.message))
        ? (e as Error).message : 'ပုံ တင်လို့ မရပါ၊ ပြန်စမ်းကြည့်ပါ')
    } finally { photoBusyRef.current = false; setPhotoBusy(false) }
  }

  const removePhoto = async () => {
    if (photoBusyRef.current || saveBusyRef.current) return
    photoBusyRef.current = true
    setPhotoBusy(true)
    try {
      const r = await api<{ user: MeProfile }>(props.token, '/me/photo', { method: 'DELETE' })
      setPhotoPreview(null)
      setPreviewFailedFor(null)
      props.onPhotoChanged(r.user, true)
    } catch (e) {
      props.onError(e instanceof Error ? e.message : 'ပုံ ဖျက်လို့ မရပါ')
    } finally { photoBusyRef.current = false; setPhotoBusy(false) }
  }

  /* Location: ask browser permission first; coarse coords only.
     Errors are shown inline under the button (a toast can be missed
     behind the bottom nav), with the exact reason in Burmese. */
  const useLocation = async () => {
    /* Ref set synchronously: the permissions await below used to leave
       a double-tap window with two getCurrentPosition races. */
    if (locBusyRef.current || saveBusyRef.current) return
    locBusyRef.current = true
    manualRegionWhileLocating.current = false
    setLocBusy(true)
    setLocError('')
    const done = () => { locBusyRef.current = false; setLocBusy(false) }
    if (!window.isSecureContext) {
      done()
      setLocError('Location က လုံခြုံတဲ့ link (https) မှာပဲ သုံးလို့ရတယ်။ ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
      return
    }
    if (!('geolocation' in navigator)) {
      done()
      setLocError('ဒီ browser မှာ Location သုံးလို့ မရပါ။ ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
      return
    }
    try {
      const st = await navigator.permissions?.query({ name: 'geolocation' as PermissionName })
      if (st?.state === 'denied') {
        done()
        setLocError('Location permission ပိတ်ထားတယ်။ Browser ရဲ့ site ဆက်တင် (address bar ဘေးက lock/info icon) မှာ Location ကို Allow လုပ်ပြီး ဒီခလုတ် ပြန်နှိပ်ပါ။ ဒါမှမဟုတ် ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
        return
      }
    } catch { /* permissions API unsupported: fall through to prompt */ }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        done()
        const c = coarseCoords(pos.coords.latitude, pos.coords.longitude)
        if (!c) {
          setLocError('Location ရှာလို့ မရပါ။ ဖုန်း GPS ဖွင့်ထားလား စစ်ပြီး ပြန်စမ်းပါ၊ ဒါမှမဟုတ် ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
          return
        }
        if (manualRegionWhileLocating.current) {
          /* User picked a region by hand while GPS was pending: their
             choice wins, coords are not stored behind their back. */
          setLocNote('ကိုယ်တိုင် ရွေးထားတဲ့ ဒေသကိုပဲ ထားလိုက်တယ်၊ Location ကို မသိမ်းပါ။')
          return
        }
        if (nearestRegionDistanceKm(c.lat, c.lon) > 500) {
          setLocError('မြန်မာ ဒေသတွေနဲ့ အရမ်းဝေးတဲ့ နေရာမို့ ဒေသ အလိုအလျောက် မထည့်ပါ။ ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
          return
        }
        const near = nearestRegion(c.lat, c.lon)
        setCoords(c)
        setCoordsCleared(false)
        setRegion(near)
        setLocNote(`Location ရပြီ — ဒေသ ${near} လို့ ထားလိုက်တယ်။ မှားနေရင် ကိုယ်တိုင် ပြင်ရွေးပါ။ အတိအကျ နေရာကို မပြဘူး၊ ဒေသနဲ့ အကွာအဝေး ခန့်မှန်းပဲ ပြမယ်။ သိမ်းမှ အတည်ဖြစ်မယ်။`)
      },
      (err) => {
        done()
        setLocError(err.code === err.PERMISSION_DENIED
          ? 'Location permission မပေးလိုက်ဘူး။ ပေးချင်ရင် ဒီခလုတ် ပြန်နှိပ်ပြီး Allow ရွေးပါ (popup မပေါ်ရင် browser site ဆက်တင်မှာ Location ဖွင့်ပါ)။ ဒါမှမဟုတ် ဒေသကို ကိုယ်တိုင် ရွေးပါ။'
          : err.code === err.TIMEOUT
            ? 'Location ရှာတာ ကြာသွားတယ်။ ဖုန်း GPS ဖွင့်ထားပြီး ပြန်စမ်းကြည့်ပါ၊ ဒါမှမဟုတ် ဒေသကို ကိုယ်တိုင် ရွေးပါ။'
            : 'Location ရှာလို့ မရပါ။ ဖုန်း GPS ဖွင့်ထားလား စစ်ပြီး ပြန်စမ်းပါ၊ ဒါမှမဟုတ် ဒေသကို ကိုယ်တိုင် ရွေးပါ။')
      },
      /* maximumAge 60s: a 5-minute-old fix can be the previous town. */
      { timeout: 20000, maximumAge: 60000, enableHighAccuracy: false },
    )
  }

  const pickRegion = (next: string) => {
    setRegion(next)
    setLocError('')
    if (locBusyRef.current) manualRegionWhileLocating.current = true
    if (coords || props.profile.hasLocation) {
      /* Manual region ≠ GPS region: drop coords (and clear the stored
         ones on save) so distance can't reveal the GPS spot. */
      setCoords(null)
      setCoordsCleared(true)
      setLocNote('ဒေသကို ကိုယ်တိုင် ရွေးလိုက်လို့ Location အကွာအဝေး မပြတော့ဘူး။ လိုချင်ရင် Location ခလုတ် ပြန်နှိပ်ပါ။')
    }
  }

  const save = async () => {
    if (saveBusyRef.current || photoBusyRef.current) return
    if (!nickname.trim() || !gender || !ageRange || !region || !bio.trim()) {
      props.onError('အချက်အလက် အကုန် ဖြည့်ပါ'); return
    }
    if (!confirmAge) { props.onError('အသက် ၁၈ နှစ် ပြည့်ကြောင်း အတည်ပြုပါ'); return }
    saveBusyRef.current = true
    setBusy(true)
    try {
      const r = await api<{ user?: MeProfile; me?: MeProfile }>(props.token, '/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          nickname: nickname.trim(), gender, ageRange, region, bio: bio.trim(), confirmAge,
          ...(coords
            ? { locationLat: coords.lat, locationLon: coords.lon }
            : coordsCleared ? { locationLat: null, locationLon: null } : {}),
        }),
      })
      const saved = r.user ?? r.me
      const u = saved ?? await (async () => {
        const me = await api<{ user?: MeProfile; me?: MeProfile }>(props.token, '/me')
        return me.user ?? me.me
      })()
      if (u) {
        /* Coords are stored now: a second save must not re-send them,
           and the "save to confirm" note must not linger. */
        setCoords(null)
        setCoordsCleared(false)
        setLocNote(u.hasLocation
          ? 'Location ထည့်ထားပြီးပြီ (ဒေသနဲ့ အကွာအဝေး ခန့်မှန်းပဲ ပြမယ်)' : '')
        props.onSaved(u)
      } else props.onError('သိမ်းပြီးပေမဲ့ ပြန်ဖွင့်လို့ မရပါ')
    } catch (e) {
      props.onError(e instanceof Error ? e.message : 'သိမ်းလို့ မရပါ')
    } finally { saveBusyRef.current = false; setBusy(false) }
  }

  const shownPhotoRaw = photoPreview || props.profile.photoUrl
  /* Expired/broken signed URL: placeholder, not a broken-image icon. */
  const shownPhoto = shownPhotoRaw && shownPhotoRaw !== previewFailedFor ? shownPhotoRaw : null
  return (
    <div className="phoo-form">
      <div className="sheet-label">Profile ပုံ
        <div className="phoo-photo-edit">
          {shownPhoto
            ? <img className="phoo-photo-edit-img" src={shownPhoto} alt=""
                onError={() => setPreviewFailedFor(shownPhoto)} />
            : <span className="phoo-photo-edit-empty"><IconPerson /></span>}
          <div className="phoo-photo-edit-actions">
            <button type="button" className="btn-secondary phoo-photo-btn" disabled={photoBusy || busy}
              onClick={() => fileRef.current?.click()}>
              <IconCamera /><span>{photoBusy ? 'တင်နေတယ်…' : shownPhoto ? 'ပုံ ပြောင်းမယ်' : 'ပုံ တင်မယ်'}</span>
            </button>
            {props.profile.hasUploadedPhoto && (
              <button type="button" className="phoo-photo-remove" disabled={photoBusy || busy}
                onClick={() => void removePhoto()}>တင်ထားတဲ့ပုံ ဖျက်မယ်</button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden
            onChange={(e) => { void uploadPhoto(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        <p className="phoo-form-note">
          {props.profile.hasUploadedPhoto
            ? 'ဒီပုံကို profile card မှာ ပြမယ်။'
            : 'ပုံ မတင်ရင် Telegram profile ပုံကို သုံးမယ်။'}
        </p>
      </div>
      <label className="sheet-label">နာမည်
        <input className="sheet-input" value={nickname} maxLength={64}
          onChange={(e) => setNickname(e.target.value)} placeholder="ပြမယ့်နာမည်" />
      </label>
      <div className="sheet-label">ကျား / မ
        <div className="chip-row">
          <button type="button" className={gender === 'male' ? 'active' : ''} onClick={() => setGender('male')}>ကျား</button>
          <button type="button" className={gender === 'female' ? 'active' : ''} onClick={() => setGender('female')}>မ</button>
        </div>
      </div>
      <div className="sheet-label">အသက်
        <div className="chip-row">
          {AGE_RANGES.map((a) => (
            <button key={a} type="button" className={ageRange === a ? 'active' : ''}
              onClick={() => setAgeRange(a)}>{a}</button>
          ))}
        </div>
      </div>
      <div className="sheet-label">ဒေသ
        <select className="sheet-input" value={region} onChange={(e) => pickRegion(e.target.value)}>
          <option value="">ရွေးပါ</option>
          {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button type="button" className="btn-secondary phoo-loc-btn" disabled={locBusy || busy}
          onClick={useLocation}>
          <IconPin /><span>{locBusy ? 'Location ရှာနေတယ်…' : 'Location နဲ့ ဒေသ အလိုအလျောက် ထည့်မယ်'}</span>
        </button>
        {locNote && <p className="phoo-form-note">{locNote}</p>}
        {locError && <p className="phoo-loc-error" role="alert">{locError}</p>}
      </div>
      <label className="sheet-label">ကိုယ့်အကြောင်း
        <textarea className="sheet-input phoo-bio-input" value={bio} maxLength={500} rows={3}
          onChange={(e) => setBio(e.target.value)} placeholder="ကိုယ့်အကြောင်း တိုတို ရေးပါ" />
      </label>
      <label className={`phoo-check${confirmAge ? ' on' : ''}`}>
        <input type="checkbox" checked={confirmAge} onChange={(e) => setConfirmAge(e.target.checked)} />
        <span>အသက် ၁၈ နှစ် ပြည့်ပြီးပါပြီ</span>
      </label>
      {!confirmAge && <p className="phoo-form-note">သိမ်းဖို့ အသက် ၁၈ နှစ် ပြည့်ကြောင်း အပေါ်မှာ အမှန်ခြစ် အတည်ပြုပါ။</p>}
      <button type="button" className="btn-primary phoo-wide-btn" disabled={busy || photoBusy || !confirmAge}
        onClick={() => void save()}>{busy ? 'သိမ်းနေတယ်…' : 'သိမ်းမယ်'}</button>
    </div>
  )
}

function AnonChat(props: {
  token: string; queue: QueueState
  setQueue: (q: QueueState) => void; onError: (t: string) => void
}) {
  const [messages, setMessages] = useState<AnonMsg[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const cursor = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { queue, setQueue, token } = props

  const join = async () => {
    setBusy(true)
    try {
      const r = await api<QueueState>(token, '/queue/join', { method: 'POST', body: '{}' })
      setQueue(r); setMessages([]); cursor.current = 0
    } catch (e) { props.onError(e instanceof Error ? e.message : 'ဝင်လို့ မရပါ') }
    finally { setBusy(false) }
  }
  const leave = async () => {
    try { await api(token, '/queue/leave', { method: 'POST', body: '{}' }) } catch { /* ignore */ }
    setQueue({ status: 'idle' })
  }
  const end = async () => {
    try { await api(token, '/chat/end', { method: 'POST', body: '{}' }) } catch { /* ignore */ }
    setQueue({ status: 'idle' }); setMessages([]); cursor.current = 0
  }

  /* waiting: long-poll status; matched: long-poll messages. Pause hidden. */
  useEffect(() => {
    if (queue.status === 'idle') return
    let stop = false
    let backoff = 2000
    const loop = async () => {
      while (!stop) {
        if (document.hidden) { await new Promise((r) => setTimeout(r, 3000)); continue }
        try {
          if (queue.status === 'waiting') {
            const r = await api<QueueState>(token, '/queue/status?wait=25')
            if (stop) return
            backoff = 2000
            if (r.status !== 'waiting') { setQueue(r); return }
          } else {
            const r = await api<{ messages: AnonMsg[] }>(
              token, `/chat/messages?after=${cursor.current}&wait=25`)
            if (stop) return
            backoff = 2000
            if (r.messages.length) {
              cursor.current = Math.max(cursor.current, ...r.messages.map((m) => m.createdAt))
              setMessages((prev) => {
                const seen = new Set(prev.map((m) => m.id))
                return [...prev, ...r.messages.filter((m) => !seen.has(m.id))]
              })
            }
          }
        } catch (e) {
          if (stop) return
          if (e instanceof ApiError && e.status === 404) {
            setQueue({ status: 'idle' }); setMessages([]); cursor.current = 0
            props.onError('Anonymous chat ပြီးသွားပြီ')
            return
          }
          await new Promise((r) => setTimeout(r, backoff))
          backoff = Math.min(backoff * 2, 30000)
        }
      }
    }
    void loop()
    return () => { stop = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.status, token])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const send = async () => {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    const temp: AnonMsg = { id: `tmp_${Date.now()}`, mine: true, text, createdAt: Date.now() / 1000 }
    setMessages((m) => [...m, temp])
    try {
      const r = await api<{ message: AnonMsg }>(token, '/chat/messages', {
        method: 'POST', body: JSON.stringify({ text }),
      })
      cursor.current = Math.max(cursor.current, r.message.createdAt)
      setMessages((m) => m.map((x) => (x.id === temp.id ? r.message : x)))
    } catch (e) {
      setMessages((m) => m.filter((x) => x.id !== temp.id))
      setDraft(text)
      props.onError(e instanceof Error ? e.message : 'ပို့လို့ မရပါ')
    }
  }

  if (queue.status === 'idle') {
    return (
      <EmptyState icon={<IconAnon />} title="Anonymous chat"
        text="အမည်မသိ တစ်ယောက်နဲ့ စကားပြောမယ်။ ပုံ၊ နာမည်၊ အသက်၊ မြို့ ဘာမှ မပေါ်ဘူး။"
        action={<button type="button" className="btn-primary phoo-wide-btn" disabled={busy}
          onClick={() => void join()}>စပြောမယ်</button>} />
    )
  }
  if (queue.status === 'waiting') {
    return (
      <div className="phoo-center">
        <div className="phoo-spinner" />
        <p>စကားပြောဖော် ရှာနေတယ်…</p>
        <button type="button" className="btn-secondary phoo-wide-btn" onClick={() => void leave()}>
          မစောင့်တော့ဘူး</button>
      </div>
    )
  }
  return (
    <div className="phoo-anon">
      <div className="phoo-anon-head">
        <span>Anonymous chat</span>
        <button type="button" className="phoo-end-btn" onClick={() => void end()}>ပြီးဆုံးမယ်</button>
      </div>
      <div className="phoo-anon-msgs" ref={scrollRef}>
        {messages.length === 0 && <p className="phoo-anon-hint">ချိတ်မိပြီ၊ စကားစ ပြောလို့ရပြီ</p>}
        {messages.map((m) => (
          <div key={m.id} className={`phoo-bubble ${m.mine ? 'mine' : ''}`}>{m.text}</div>
        ))}
      </div>
      <div className="phoo-anon-composer">
        <input className="sheet-input" value={draft} maxLength={2000}
          placeholder="စာရေးပါ…" enterKeyHint="send"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send() }} />
        <button type="button" className="phoo-send-btn" aria-label="ပို့မယ်"
          disabled={!draft.trim()} onClick={() => void send()}><IconSend /></button>
      </div>
    </div>
  )
}
