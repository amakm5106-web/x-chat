/* Floating "go to latest" button shown while the user is scrolled up in
   a chat. The badge counts incoming messages that arrived below the
   fold; tapping smooth-scrolls back to the bottom. */
export function ScrollDownButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className="scroll-down-btn"
      aria-label={count > 0 ? `မက်ဆေ့ချ်အသစ် ${count} စောင် — အောက်ဆုံးသို့ သွားမယ်` : 'အောက်ဆုံးသို့ သွားမယ်'}
      onClick={onClick}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4v13" />
        <path d="m6 12 6 6 6-6" />
      </svg>
      {count > 0 && <span className="scroll-down-badge">{count > 99 ? '99+' : count}</span>}
    </button>
  )
}
