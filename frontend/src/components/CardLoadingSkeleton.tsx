export type CardSkeletonVariant = 'metric' | 'chart' | 'list' | 'detail'

interface PondRippleIndicatorProps {
  label?: string
  compact?: boolean
}

export function PondRippleIndicator({
  label = 'Menyiapkan data...',
  compact = false,
}: PondRippleIndicatorProps) {
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full bg-[#E6F4FB] px-2.5 py-0.5 text-[#0A6EBD] ${
        compact ? 'text-[10px]' : 'text-[11px]'
      } font-bold`}
    >
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="pond-ripple-dot" />
        <span className="pond-ripple-dot pond-ripple-dot-2" />
        <span className="pond-ripple-dot pond-ripple-dot-3" />
      </span>
      <span>{label}</span>
    </div>
  )
}

interface CardLoadingSkeletonProps {
  variant?: CardSkeletonVariant
  label?: string
  rows?: number
  className?: string
  wrapped?: boolean
}

export function CardLoadingSkeleton({
  variant = 'list',
  label = 'Menyiapkan data...',
  rows = 3,
  className = '',
  wrapped = true,
}: CardLoadingSkeletonProps) {
  const outerClass = wrapped ? `pond-card p-3 lg:p-4 ${className}` : className

  if (variant === 'metric') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="card-skeleton-metric"
        className={outerClass}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="pond-shimmer h-3 w-20 rounded-full" />
          <span className="inline-flex items-center gap-1" aria-hidden="true">
            <span className="pond-ripple-dot" />
            <span className="pond-ripple-dot pond-ripple-dot-2" />
            <span className="pond-ripple-dot pond-ripple-dot-3" />
          </span>
        </div>
        <div className="pond-shimmer mt-2.5 h-6 w-32 rounded-[8px]" />
        <div className="pond-shimmer mt-2 h-2.5 w-24 rounded-full opacity-80" />
        <span className="sr-only">{label}</span>
      </div>
    )
  }

  if (variant === 'chart') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="card-skeleton-chart"
        className={outerClass}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <div className="pond-shimmer h-4 w-44 rounded-[8px]" />
            <div className="pond-shimmer h-2.5 w-56 rounded-full" />
          </div>
          <PondRippleIndicator label={label} compact />
        </div>
        <div className="mt-3 grid h-[136px] grid-cols-7 items-end gap-2 rounded-[12px] border border-[var(--border-soft)] bg-[#EFF8FD] p-3">
          {[55, 80, 42, 92, 68, 76, 60].map((hPct, idx) => (
            <div key={idx} className="flex h-full items-end gap-1">
              <div
                style={{ height: `${hPct}%` }}
                className="pond-shimmer flex-1 rounded-t-[6px]"
              />
              <div
                style={{ height: `${Math.max(25, hPct - 24)}%` }}
                className="pond-shimmer flex-1 rounded-t-[6px] opacity-80"
              />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (variant === 'detail') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="card-skeleton-detail"
        className={outerClass}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
          <div className="flex flex-col gap-1.5">
            <div className="pond-shimmer h-4 w-40 rounded-[8px]" />
            <div className="pond-shimmer h-2.5 w-52 rounded-full" />
          </div>
          <PondRippleIndicator label={label} />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {Array.from({ length: Math.max(2, rows) }).map((_, idx) => (
            <div key={idx} className="flex flex-col gap-1.5">
              <div className="pond-shimmer h-3 w-24 rounded-full" />
              <div className="pond-shimmer h-[40px] w-full rounded-[12px]" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  // variant === 'list'
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="card-skeleton-list"
      className={outerClass}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="pond-shimmer h-3.5 w-36 rounded-full" />
        <PondRippleIndicator label={label} compact />
      </div>
      <div className="flex flex-col gap-2">
        {Array.from({ length: Math.max(2, rows) }).map((_, idx) => (
          <div
            key={idx}
            className="flex min-h-[46px] items-center justify-between gap-3 rounded-[12px] border border-[var(--border-soft)] bg-[#EFF8FD]/60 px-3 py-2"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="pond-shimmer h-3.5 w-3/5 rounded-[6px]" />
              <div className="pond-shimmer h-2.5 w-2/5 rounded-full" />
            </div>
            <div className="pond-shimmer h-6 w-20 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}
