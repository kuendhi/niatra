interface CircularRedMicButtonProps {
  onClick: () => void
  testId: string
  ariaLabel: string
  title: string
  disabled?: boolean
}

export function CircularRedMicButton({
  onClick,
  testId,
  ariaLabel,
  title,
  disabled = false,
}: CircularRedMicButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onClick()
      }}
      data-testid={testId}
      aria-label={ariaLabel}
      title={title}
      className={
        disabled
          ? 'group relative flex h-[54px] w-[54px] shrink-0 cursor-not-allowed flex-col items-center justify-center rounded-full border-2 border-[#CBD5E1] bg-gradient-to-b from-[#CBD5E1] via-[#94A3B8] to-[#64748B] text-[#F8FAFC] opacity-90 shadow-[0_3px_8px_rgba(15,23,42,0.12)] ring-4 ring-[#F1F5F9]'
          : 'anim-bounce-btn group relative flex h-[54px] w-[54px] shrink-0 flex-col items-center justify-center rounded-full border-2 border-[#FCA5A5]/80 bg-gradient-to-b from-[#EF4444] via-[#DC2626] to-[#991B1B] text-white shadow-[0_6px_14px_rgba(220,38,38,0.34),inset_0_2px_3px_rgba(255,255,255,0.45),inset_0_-2px_4px_rgba(127,29,29,0.45)] ring-4 ring-[#FEE2E2]/80 transition-transform active:scale-95 hover:brightness-105'
      }
    >
      {!disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-1 h-2 rounded-full bg-gradient-to-b from-white/50 to-transparent"
        />
      )}
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="relative h-5 w-5 drop-shadow-sm"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
      <span className="relative mt-0.5 text-[9.5px] font-black leading-none tracking-[0.06em] drop-shadow-sm">
        MIC
      </span>
    </button>
  )
}
