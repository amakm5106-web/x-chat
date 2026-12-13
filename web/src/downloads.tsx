import { useEffect, useState, useSyncExternalStore } from 'react'
import { formatClock } from './datecore'
import {
  formatBytes, formatElapsed, progressPercent, trimDownloads,
  type DownloadStatus,
} from './downloadcore'

export { formatBytes } from './downloadcore'
export type { DownloadStatus } from './downloadcore'

/* Download manager: a small session-only registry of user-initiated
   file downloads (document saves). Auto-downloaded photos/videos and
   thumbnails are NOT tracked here, so the list stays meaningful.
   Progress + cancel come from the real download parameters
   (progressCallback / abortSignal); nothing is faked. */

export interface DownloadItem {
  id: string
  name: string
  chatName?: string
  size?: number
  downloaded: number
  status: DownloadStatus
  startedAt: number
  finishedAt?: number
}

type Task = (
  signal: AbortSignal,
  onProgress: (downloaded: number, total: number) => void,
) => Promise<void>

const MAX_ITEMS = 50

let items: DownloadItem[] = []
const listeners = new Set<() => void>()
const controllers = new Map<string, AbortController>()
const tasks = new Map<string, Task>()
let seq = 0

function emit(next: DownloadItem[]) {
  const { kept, dropped } = trimDownloads(next, MAX_ITEMS)
  // A dropped finished row must not keep its task closure (peer/client
  // refs) alive for the rest of the session.
  for (const it of dropped) { tasks.delete(it.id); controllers.delete(it.id) }
  items = kept
  for (const fn of listeners) fn()
}
function patch(id: string, p: Partial<DownloadItem>) {
  emit(items.map((it) => (it.id === id ? { ...it, ...p } : it)))
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function snapshot() { return items }

export function useDownloads(): DownloadItem[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
export function activeDownloadCount(list: DownloadItem[]): number {
  return list.filter((it) => it.status === 'downloading').length
}

async function runTask(id: string) {
  const task = tasks.get(id)
  if (!task) return
  const controller = new AbortController()
  controllers.set(id, controller)
  let lastEmit = 0
  const onProgress = (downloaded: number, total: number) => {
    if (!Number.isFinite(downloaded) || downloaded < 0) return
    const now = Date.now()
    const size = Number.isFinite(total) && total > 0 ? total : undefined
    if (now - lastEmit < 150 && !(size && downloaded >= size)) return
    lastEmit = now
    patch(id, { downloaded, ...(size ? { size } : {}) })
  }
  try {
    await task(controller.signal, onProgress)
    if (controller.signal.aborted) {
      patch(id, { status: 'cancelled', finishedAt: Date.now() })
    } else {
      const cur = items.find((it) => it.id === id)
      // Done rows have no retry, so the task closure (peer/client refs)
      // must not be retained for the rest of the session.
      tasks.delete(id)
      patch(id, {
        status: 'done', finishedAt: Date.now(),
        downloaded: cur?.size ?? cur?.downloaded ?? 0,
      })
    }
  } catch {
    if (controller.signal.aborted) {
      patch(id, { status: 'cancelled', finishedAt: Date.now() })
    } else {
      patch(id, { status: 'failed', finishedAt: Date.now() })
    }
  } finally {
    // A retry may already have installed its own controller under this
    // id; deleting unconditionally would make that retry uncancellable.
    if (controllers.get(id) === controller) controllers.delete(id)
  }
}

/** Register + start a user-initiated download. The task should do the
    actual download (honouring signal/onProgress) and the final save. */
export function startTrackedDownload(opts: {
  name: string; chatName?: string; size?: number; task: Task
}): string {
  seq += 1
  const id = `dl-${Date.now()}-${seq}`
  tasks.set(id, opts.task)
  emit([{
    id, name: opts.name, chatName: opts.chatName,
    size: opts.size && opts.size > 0 ? opts.size : undefined,
    downloaded: 0, status: 'downloading', startedAt: Date.now(),
  }, ...items])
  void runTask(id)
  return id
}

export function cancelDownload(id: string) {
  const c = controllers.get(id)
  if (c && !c.signal.aborted) c.abort()
}

export function retryDownload(id: string) {
  const cur = items.find((it) => it.id === id)
  if (!cur || cur.status === 'downloading' || !tasks.has(id)) return
  patch(id, { status: 'downloading', downloaded: 0, startedAt: Date.now(), finishedAt: undefined })
  void runTask(id)
}

/** Drop the whole registry, aborting live downloads. Called on logout /
    account entry: rows carry the previous account's file + chat names,
    and a failed row's retry closure would re-download that account's
    file from inside the next account's session. */
export function clearDownloads() {
  for (const c of controllers.values()) { if (!c.signal.aborted) c.abort() }
  controllers.clear()
  tasks.clear()
  emit([])
}

export function clearFinishedDownloads() {
  const keep = items.filter((it) => it.status === 'downloading')
  for (const it of items) {
    if (it.status !== 'downloading') tasks.delete(it.id)
  }
  emit(keep)
}

function formatTime(ts: number): string {
  try {
    return formatClock(new Date(ts))
  } catch { return '' }
}

/* ---------------- UI (Settings sub-page) ---------------- */

const ip = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
const IconFileDl = () => (
  <svg {...ip}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6" /><path d="M12 11v6" /><path d="m9.5 14.5 2.5 2.5 2.5-2.5" /></svg>
)
const IconCheckDl = () => (<svg {...ip} width={16} height={16}><path d="m4 12.5 5 5L20 6.5" /></svg>)
const IconRetryDl = () => (<svg {...ip} width={16} height={16}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>)

const STATUS_LABEL: Record<DownloadStatus, string> = {
  downloading: 'ဒေါင်းလုဒ် လုပ်နေတယ်',
  done: 'ပြီးပြီ',
  failed: 'မရဘူး',
  cancelled: 'ရပ်လိုက်ပြီ',
}

export function DownloadsSection() {
  const list = useDownloads()
  const [, setTick] = useState(0)
  const active = list.filter((it) => it.status === 'downloading')
  const finished = list.filter((it) => it.status !== 'downloading')

  /* tick once a second while something is downloading (elapsed time) */
  useEffect(() => {
    if (!active.length) return
    const t = window.setInterval(() => setTick((v) => v + 1), 1000)
    return () => window.clearInterval(t)
  }, [active.length])

  const row = (it: DownloadItem) => {
    const pct = progressPercent(it.downloaded, it.size)
    const meta = [
      it.chatName,
      it.status === 'downloading'
        ? `${formatBytes(it.downloaded)}${it.size ? ` / ${formatBytes(it.size)}` : ''}${pct !== null ? ` · ${pct}%` : ''} · ${formatElapsed(Date.now() - it.startedAt)}`
        : `${formatBytes(it.size ?? it.downloaded)} · ${formatTime(it.finishedAt ?? it.startedAt)}`,
    ].filter(Boolean).join(' · ')
    return (
      <div key={it.id} className="dl-row">
        <span className="dl-icon" aria-hidden="true"><IconFileDl /></span>
        <span className="dl-main">
          <span className="dl-name">{it.name}</span>
          <span className="dl-meta">{STATUS_LABEL[it.status]} · {meta}</span>
          {it.status === 'downloading' && (
            <span className="dl-progress" role="progressbar"
              aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}
              aria-label={`${it.name} ဒေါင်းလုဒ်`}>
              <span style={{ width: pct !== null ? `${pct}%` : '35%' }}
                className={pct === null ? 'dl-progress-indeterminate' : undefined} />
            </span>
          )}
        </span>
        {it.status === 'downloading' ? (
          <button type="button" className="dl-action" onClick={() => cancelDownload(it.id)}>
            ရပ်မယ်
          </button>
        ) : it.status === 'done' ? (
          <span className="dl-done" aria-label="ပြီးပြီ"><IconCheckDl /></span>
        ) : (
          <button type="button" className="dl-action" onClick={() => retryDownload(it.id)}>
            <IconRetryDl /> ထပ်စမ်းမယ်
          </button>
        )}
      </div>
    )
  }

  return (<>
    <p className="sheet-section">ဒေါင်းလုဒ်များ</p>
    <p className="sheet-note">
      ကိုယ်တိုင် နှိပ်ပြီး သိမ်းတဲ့ ဖိုင်တွေပဲ ဒီမှာ ပြမယ်။ ဓာတ်ပုံ/ဗီဒီယို အလိုအလျောက် တင်တာတွေ မပါဘူး။
      ဒီစာရင်းက app ဖွင့်ထားချိန်အတွက်ပဲ၊ ပိတ်လိုက်ရင် ပျောက်မယ်။
    </p>
    {list.length === 0 ? (
      <p className="sheet-note dl-empty">
        ဒေါင်းလုဒ် မရှိသေးဘူး။ Chat ထဲက ဖိုင်ကို နှိပ်ပြီး သိမ်းရင် ဒီမှာ ပေါ်လာမယ်။
      </p>
    ) : (<>
      {active.length > 0 && (<>
        <p className="sheet-section">လုပ်နေဆဲ</p>
        {active.map(row)}
      </>)}
      {finished.length > 0 && (<>
        <p className="sheet-section">ပြီးသွားတာ</p>
        {finished.map(row)}
        <button type="button" className="btn-ghost" onClick={clearFinishedDownloads}>
          ပြီးသွားတာတွေ ရှင်းမယ်
        </button>
      </>)}
    </>)}
  </>)
}
