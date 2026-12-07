import { useEffect, type ReactNode } from 'react'

interface BottomSheetModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

export function BottomSheetModal({ open, title, onClose, children }: BottomSheetModalProps) {
  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#063A5E]/45 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="anim-panel-enter flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[16px] bg-[var(--white)] shadow-[var(--shadow-card-hover)] md:max-w-xl md:rounded-[20px]"
      >
        <div className="flex flex-col border-b border-[var(--border)] px-2.5 pt-2 pb-2 md:px-6 md:pt-4 md:pb-3">
          <div
            aria-hidden="true"
            className="mx-auto mb-1.5 h-1 w-9 rounded-full bg-[var(--border)] md:hidden"
          />
          <div className="flex items-center justify-between gap-2">
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[11px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)] lg:text-[13px]"
            >
              Tutup
            </button>
          </div>
        </div>
        <div className="overflow-y-auto overscroll-contain px-2.5 pt-2.5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] md:px-6 md:py-5">{children}</div>
      </div>
    </div>
  )
}
