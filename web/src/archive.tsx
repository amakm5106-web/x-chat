import { useEffect, useRef, useState } from 'react'
import { errorToBurmese, tl, type TgClient } from './telegram'

/* Archive settings — account-wide, stored on the account itself
   (account.getGlobalPrivacySettings / setGlobalPrivacySettings).
   Only the three archive flags are edited here; every other field of
   the settings object is sent back unchanged. */

type ArchiveKey =
  | 'archiveAndMuteNewNoncontactPeers'
  | 'keepArchivedUnmuted'
  | 'keepArchivedFolders'

const ITEMS: { key: ArchiveKey; title: string; desc: string }[] = [
  {
    key: 'archiveAndMuteNewNoncontactPeers',
    title: 'လူသစ်တွေကို အလိုအလျောက် သိမ်းမယ်',
    desc: 'အဆက်အသွယ်ထဲ မရှိတဲ့သူက chat အသစ် စလာရင် သိမ်းထားတဲ့နေရာထဲ အလိုအလျောက် ထည့်ပြီး အသံပိတ်ထားမယ်',
  },
  {
    key: 'keepArchivedUnmuted',
    title: 'သိမ်းထားတဲ့ chat တွေ အဲဒီမှာပဲ ဆက်ထားမယ်',
    desc: 'အသံဖွင့်ထားတဲ့ chat ဖြစ်နေလည်း စာအသစ် လာရင် chat list ထဲ ပြန်မတက်ဘဲ သိမ်းထားတဲ့နေရာမှာပဲ ဆက်နေမယ်',
  },
  {
    key: 'keepArchivedFolders',
    title: 'Folder ထဲက chat တွေ သိမ်းထားရာမှာ ဆက်ထားမယ်',
    desc: 'Folder တစ်ခုခုထဲ pin လုပ်ထားတဲ့ (သို့) အမြဲပါတဲ့ chat တွေ စာအသစ် လာရင်လည်း သိမ်းထားတဲ့နေရာမှာပဲ ဆက်နေမယ်',
  },
]

function archiveError(e: unknown): string {
  const t = e instanceof Error ? e.message : String(e)
  if (t.includes('PREMIUM_ACCOUNT_REQUIRED'))
    return 'ဒီ ဆက်တင်က Premium အကောင့်အတွက်ပဲ ရတယ်။'
  if (t.includes('AUTOARCHIVE_NOT_AVAILABLE'))
    return 'ဒီအကောင့်မှာ အလိုအလျောက် သိမ်းတဲ့ ဆက်တင် မရသေးဘူး။'
  return errorToBurmese(e)
}

export function ArchiveSettingsSection(props: {
  client: TgClient
  setError: (s: string | null) => void
  setNotice: (s: string | null) => void
}) {
  const [settings, setSettings] = useState<tl.RawGlobalPrivacySettings | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyKey, setBusyKey] = useState<ArchiveKey | null>(null)
  const alive = useRef(true)
  /* Synchronous latch + load generation: busyKey state alone let two
     fingers toggle two flags in one tick, both sending the full
     settings object built from the same snapshot — the second write
     silently reverted the first flag on the server. A slow retry
     load could likewise land after a change and paint it back. */
  const busyRef = useRef(false)
  const loadGenRef = useRef(0)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const load = async () => {
    const gen = ++loadGenRef.current
    setLoadFailed(false)
    try {
      const res = await props.client.call({ _: 'account.getGlobalPrivacySettings' })
      if (alive.current && gen === loadGenRef.current) setSettings(res)
    } catch {
      if (alive.current && gen === loadGenRef.current) setLoadFailed(true)
    }
  }
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const change = async (key: ArchiveKey, value: boolean) => {
    if (!settings || busyRef.current) return
    busyRef.current = true
    loadGenRef.current += 1
    const prev = settings
    const next: tl.RawGlobalPrivacySettings = { ...settings, [key]: value }
    setSettings(next)
    setBusyKey(key)
    try {
      const res = await props.client.call({
        _: 'account.setGlobalPrivacySettings',
        settings: next,
      })
      if (alive.current) {
        setSettings(res)
        props.setNotice('သိမ်းထားတဲ့ chat ဆက်တင် သိမ်းပြီးပြီ။')
      }
    } catch (e) {
      if (alive.current) {
        setSettings(prev)
        props.setError(archiveError(e))
      }
    } finally {
      busyRef.current = false
      if (alive.current) setBusyKey(null)
    }
  }

  return (<>
    <p className="sheet-section">သိမ်းထားတဲ့ chat ဆက်တင်</p>
    <p className="sheet-note">
      ဒီဆက်တင်တွေက အကောင့်တစ်ခုလုံးအတွက် ဖြစ်တယ် — တခြား device တွေမှာပါ သက်ရောက်မယ်။
      Chat တစ်ခုကို သိမ်းချင်ရင် chat list မှာ ဘယ်ဘက် ပွတ်ဆွဲပါ (သို့) ဖိထားပြီး "သိမ်းထားမယ်" ရွေးပါ။
      ပြန်ထုတ်ချင်ရင် "သိမ်းထားတဲ့ chat" tab ထဲမှာ အဲဒီလိုပဲ ပြန်လုပ်ပါ။
    </p>
    {loadFailed ? (<>
      <p className="sheet-note">ဆက်တင် တင်လို့ မရဘူး။ လိုင်းကောင်းမကောင်း စစ်ပြီး ထပ်စမ်းပါ။</p>
      <button type="button" className="btn-secondary" onClick={() => void load()}>
        ထပ်စမ်းမယ်
      </button>
    </>) : !settings ? (
      <p className="sheet-note">ဆက်တင် တင်နေတယ်…</p>
    ) : ITEMS.map((item) => {
      const foldersCovered = item.key === 'keepArchivedFolders' && !!settings.keepArchivedUnmuted
      const disabled = busyKey !== null || foldersCovered
      return (
        <label key={item.key} className={`toggle-row${disabled ? ' toggle-disabled' : ''}`}>
          <span className="toggle-main">
            <strong>{item.title}</strong>
            <span>
              {foldersCovered
                ? 'အပေါ်က ဆက်တင် ဖွင့်ထားလို့ ဒီတစ်ခုက အလုပ်မလုပ်ဘူး — အားလုံး သိမ်းထားရာမှာပဲ ဆက်နေမယ်'
                : item.desc}
            </span>
          </span>
          <input type="checkbox" className="toggle-input" disabled={disabled}
            checked={!!settings[item.key]}
            onChange={(e) => void change(item.key, e.target.checked)} />
          <span className="toggle-switch" aria-hidden="true" />
        </label>
      )
    })}
  </>)
}
