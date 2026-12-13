import { useRef, useState } from 'react'
import { IconClose } from './ui'
import { contactPhone } from './authcore'
import { pollCorrectAfterDelete, pollHasDuplicateAnswers } from './sheetcore'

/* Attach menu + poll/quiz creator + contact share sheet.
   All UI text Burmese; thin line icons only. */

const ip = {
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const
export const IconImage = () => (<svg {...ip}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-4.5-4.5L6 21" /></svg>)
export const IconPoll = () => (<svg {...ip}><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></svg>)
export const IconLocation = () => (<svg {...ip}><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" /><circle cx="12" cy="10" r="2.6" /></svg>)
export const IconContact = () => (<svg {...ip}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" /></svg>)

export interface PollDraft {
  question: string
  answers: string[]
  quiz: boolean
  correct: number
  solution: string
  multiple: boolean
  anonymous: boolean
  closeMinutes: number // 0 = no auto close
}

export interface ContactDraft { firstName: string; lastName: string; phone: string }

function Toggle({ title, sub, value, onChange }: {
  title: string; sub?: string; value: boolean; onChange: (v: boolean) => void
}) {
  return (
    <label className="toggle-row">
      <span className="toggle-main"><strong>{title}</strong>{sub && <span>{sub}</span>}</span>
      <input type="checkbox" className="toggle-input" checked={value}
        onChange={(e) => onChange(e.target.checked)} aria-label={title} />
      <span className="toggle-switch" />
    </label>
  )
}

export function AttachSheet({ canPoll, onClose, onFile, onPoll, onLocation, onContact }: {
  canPoll: boolean
  onClose: () => void
  onFile: () => void
  onPoll: () => void
  onLocation: (liveMinutes: number) => void
  onContact: () => void
}) {
  const [liveOpen, setLiveOpen] = useState(false)
  /* Location resolves async and the sheet closes by state: a
     same-tick double tap fired two GPS lookups and sent the
     location (or started live sharing) twice. */
  const locatedRef = useRef(false)
  const locate = (liveMinutes: number) => {
    if (locatedRef.current) return
    locatedRef.current = true
    onLocation(liveMinutes)
  }
  /* One action per sheet: the parent closes by state, so a same-tick
     two-finger tap on file+poll (or poll+contact, file+location)
     fired both — file picker over the poll sheet, location sent
     while the contact sheet opened. First tap wins; expanding the
     live-location chips is not an action and stays unlatched. */
  const act = (fn: () => void) => () => {
    if (locatedRef.current) return
    locatedRef.current = true
    fn()
  }
  const item = (icon: React.ReactNode, title: string, sub: string, fn: () => void, disabled = false) => (
    <button type="button" className="attach-item" disabled={disabled} onClick={fn}>
      <span className="attach-icon">{icon}</span>
      <span className="toggle-main"><strong>{title}</strong><span>{sub}</span></span>
    </button>
  )
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="ပူးတွဲပို့မယ်">
        <div className="sheet-head"><strong>ပူးတွဲပို့မယ်</strong>
          <button type="button" className="clear-btn" onClick={onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        {item(<IconImage />, 'ဓာတ်ပုံ / ဖိုင်', 'ပုံ၊ ဗီဒီယို၊ ဖိုင် ရွေးပို့မယ်', act(onFile))}
        {item(<IconPoll />, 'စစ်တမ်း (Poll) / မေးခွန်း (Quiz)',
          canPoll ? 'မဲပေးစစ်တမ်း ဒါမှမဟုတ် အဖြေမှန်ပါတဲ့ မေးခွန်း' : 'Group / Channel မှာပဲ ပို့လို့ရတယ်',
          act(onPoll), !canPoll)}
        {item(<IconLocation />, 'တည်နေရာ', 'လက်ရှိနေရာ ပို့မယ်', () => locate(0))}
        {item(<IconLocation />, 'တိုက်ရိုက်တည်နေရာ (Live)', 'ရွေ့လျားနေတဲ့နေရာကို အချိန်တစ်ခုအထိ မျှဝေမယ်',
          () => setLiveOpen((v) => !v))}
        {liveOpen && (
          <div className="chip-row" role="group" aria-label="Live တည်နေရာ အချိန်">
            {([[15, '၁၅ မိနစ်'], [60, '၁ နာရီ'], [480, '၈ နာရီ']] as const).map(([m, label]) => (
              <button key={m} type="button" onClick={() => locate(m)}>{label}</button>
            ))}
          </div>
        )}
        {item(<IconContact />, 'အဆက်အသွယ် (Contact)', 'နာမည်နဲ့ ဖုန်းနံပါတ် မျှဝေမယ်', act(onContact))}
      </div>
    </div>
  )
}

export function PollCreateSheet({ onClose, onSend }: {
  onClose: () => void
  onSend: (draft: PollDraft) => void
}) {
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<string[]>(['', ''])
  const [quiz, setQuiz] = useState(false)
  const [correct, setCorrect] = useState(0)
  const [solution, setSolution] = useState('')
  const [multiple, setMultiple] = useState(false)
  const [anonymous, setAnonymous] = useState(true)
  const [closeMinutes, setCloseMinutes] = useState(0)
  const sentRef = useRef(false)
  const filled = answers.map((a) => a.trim()).filter(Boolean)
  const duplicate = pollHasDuplicateAnswers(answers)
  const valid = question.trim().length > 0 && filled.length >= 2 && !duplicate
    && (!quiz || (correct >= 0 && (answers[correct]?.trim().length ?? 0) > 0))
  const setAnswer = (i: number, v: string) =>
    setAnswers((prev) => prev.map((a, j) => (j === i ? v : a)))
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="စစ်တမ်း ဖန်တီးမယ်">
        <div className="sheet-head"><strong>{quiz ? 'မေးခွန်း (Quiz)' : 'စစ်တမ်း (Poll)'}</strong>
          <button type="button" className="clear-btn" onClick={onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <div className="segmented" role="group" aria-label="အမျိုးအစား">
          <button type="button" className={!quiz ? 'active' : ''} aria-pressed={!quiz} onClick={() => setQuiz(false)}>စစ်တမ်း</button>
          <button type="button" className={quiz ? 'active' : ''} aria-pressed={quiz} onClick={() => { setQuiz(true); setMultiple(false) }}>မေးခွန်း (Quiz)</button>
        </div>
        <label className="sheet-label">မေးခွန်း
          <input className="sheet-input" value={question} maxLength={255} autoFocus
            onChange={(e) => setQuestion(e.target.value)} placeholder="မေးချင်တာ ရေးပါ" />
        </label>
        <p className="sheet-section">အဖြေ ရွေးချယ်စရာများ{quiz ? ' — အဖြေမှန်ကို အမှတ်ခြစ်ပါ' : ''}</p>
        {answers.map((a, i) => (
          <div key={i} className="poll-answer-row">
            {quiz && (
              <button type="button" className={`poll-correct-btn${correct === i ? ' on' : ''}`}
                aria-label={`အဖြေ ${i + 1} ကို အဖြေမှန်လို့ သတ်မှတ်မယ်`} aria-pressed={correct === i}
                onClick={() => setCorrect(i)}>
                <svg {...ip} width={16} height={16}><path d="m4 12.5 5 5L20 6.5" /></svg>
              </button>
            )}
            <input className="sheet-input" value={a} maxLength={100}
              onChange={(e) => setAnswer(i, e.target.value)}
              placeholder={`အဖြေ ${i + 1}`} aria-label={`အဖြေ ${i + 1}`} />
            {answers.length > 2 && (
              <button type="button" className="clear-btn" aria-label={`အဖြေ ${i + 1} ဖျက်မယ်`}
                onClick={() => {
                  setAnswers((prev) => prev.filter((_, j) => j !== i))
                  setCorrect(pollCorrectAfterDelete(correct, i, answers.length - 1))
                }}><IconClose /></button>
            )}
          </div>
        ))}
        {answers.length < 10 && (
          <button type="button" className="btn-secondary" onClick={() => setAnswers((p) => [...p, ''])}>
            အဖြေ ထပ်ထည့်မယ်
          </button>
        )}
        {quiz && (
          <label className="sheet-label">ရှင်းလင်းချက် (ဖြေပြီးမှ မြင်ရမယ်)
            <input className="sheet-input" value={solution} maxLength={200}
              onChange={(e) => setSolution(e.target.value)} placeholder="ဘာကြောင့် ဒီအဖြေ မှန်တာလဲ" />
          </label>
        )}
        {!quiz && (
          <Toggle title="အဖြေ အများကြီး ရွေးခွင့်" sub="တစ်ယောက်တည်း အဖြေတစ်ခုထက်ပို ရွေးနိုင်တယ်"
            value={multiple} onChange={setMultiple} />
        )}
        <Toggle title="အမည်မဖော်ဘဲ မဲပေးမယ်" sub="ပိတ်ထားရင် ဘယ်သူမဲပေးလဲ မြင်ရမယ်"
          value={anonymous} onChange={setAnonymous} />
        <p className="sheet-section">အလိုအလျောက် ပိတ်မယ့်အချိန်</p>
        <div className="chip-row" role="group" aria-label="အလိုအလျောက် ပိတ်မယ့်အချိန်">
          {([[0, 'မပိတ်ဘူး'], [1, '၁ မိနစ်'], [5, '၅ မိနစ်'], [10, '၁၀ မိနစ်']] as const).map(([m, label]) => (
            <button key={m} type="button" className={closeMinutes === m ? 'active' : ''}
              aria-pressed={closeMinutes === m} onClick={() => setCloseMinutes(m)}>{label}</button>
          ))}
        </div>
        <button type="button" className="btn-primary" disabled={!valid}
          onClick={() => { if (sentRef.current) return; sentRef.current = true; onSend({
            question: question.trim(),
            answers: filled,
            quiz,
            correct: answers.slice(0, correct).filter((a) => a.trim()).length,
            solution: solution.trim(),
            multiple: quiz ? false : multiple,
            anonymous,
            closeMinutes,
          }) }}>
          {quiz ? 'မေးခွန်း ပို့မယ်' : 'စစ်တမ်း ပို့မယ်'}
        </button>
        {!valid && (
          <p className="sheet-note" role="status">
            {duplicate
              ? 'အဖြေ တူနေတယ်။ တစ်ခုချင်းစီ မတူအောင် ရေးပါ။'
              : quiz && correct < 0 && filled.length >= 2
                ? 'အဖြေမှန်ကို အမှတ်ခြစ်ပေးပါ။'
                : 'မေးခွန်းနဲ့ အဖြေ အနည်းဆုံး ၂ ခု ဖြည့်ပါ။'}
          </p>
        )}
      </div>
    </div>
  )
}

export function ContactShareSheet({ onClose, onSend }: {
  onClose: () => void
  onSend: (draft: ContactDraft) => void
}) {
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('+95')
  const sentRef = useRef(false)
  /* Same validation as adding a contact: letters used to pass the
     digit count and the raw text (Myanmar digits included) was sent
     to the server, which only answered a generic error. Send the
     normalised international number. */
  const normalizedPhone = contactPhone(phone)
  const valid = firstName.trim().length > 0 && normalizedPhone !== null
  const submit = () => {
    if (!valid || sentRef.current || !normalizedPhone) return
    sentRef.current = true
    onSend({ firstName: firstName.trim(), lastName: lastName.trim(), phone: normalizedPhone })
  }
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing
      && e.nativeEvent.keyCode !== 229) { e.preventDefault(); submit() }
  }
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="အဆက်အသွယ် မျှဝေမယ်">
        <div className="sheet-head"><strong>အဆက်အသွယ် မျှဝေမယ်</strong>
          <button type="button" className="clear-btn" onClick={onClose} aria-label="ပိတ်မယ်"><IconClose /></button></div>
        <label className="sheet-label">နာမည်
          <input className="sheet-input" value={firstName} autoFocus maxLength={64}
            onChange={(e) => setFirstName(e.target.value)} onKeyDown={onEnter}
            placeholder="နာမည် ရေးပါ" />
        </label>
        <label className="sheet-label">နာမည် အဆက် (မထည့်လည်းရတယ်)
          <input className="sheet-input" value={lastName} maxLength={64}
            onChange={(e) => setLastName(e.target.value)} onKeyDown={onEnter} placeholder="" />
        </label>
        <label className="sheet-label">ဖုန်းနံပါတ်
          <input className="sheet-input" value={phone} inputMode="tel" autoComplete="tel"
            onChange={(e) => setPhone(e.target.value)} onKeyDown={onEnter} placeholder="+95…" />
        </label>
        {phone.trim() !== '+95' && phone.trim() !== '' && !normalizedPhone && (
          <p className="sheet-note" role="status">ဖုန်းနံပါတ် မမှန်ဘူး။ ဥပမာ 09xxxxxxxxx (သို့) +959xxxxxxxxx</p>
        )}
        <button type="button" className="btn-primary" disabled={!valid} onClick={submit}>
          မျှဝေမယ်
        </button>
      </div>
    </div>
  )
}
