import type {
  AllItemsSummarySeriesDto,
  AnalyticsChartPointDto,
} from '../../services/financeService'
import { formatRupiah } from '../../utils/formatters'

interface HorizontalBarChartCardProps {
  title: string
  subtitle?: string
  points: AnalyticsChartPointDto[]
  valueKind: 'currency' | 'qty'
  tone?: 'pond' | 'deep' | 'danger'
  emptyMessage?: string
  testId?: string
}

export function HorizontalBarChartCard({
  title,
  subtitle,
  points,
  valueKind,
  tone = 'pond',
  emptyMessage = 'Belum ada data analitik untuk periode ini.',
  testId,
}: HorizontalBarChartCardProps) {
  const maxVal = Math.max(1, ...points.map((p) => Math.max(0, Number(p.value || 0))))
  const barColor =
    tone === 'danger' ? '#DC2626' : tone === 'deep' ? '#063A5E' : '#0A6EBD'
  const trackBg = tone === 'danger' ? '#FEE2E2' : '#D9F0FB'

  return (
    <div
      data-testid={testId}
      className="pond-card anim-panel-enter flex flex-col gap-2 border border-[var(--border)] bg-[#EFF8FD] p-2.5 lg:p-3.5"
    >
      <div>
        <h3 className="text-[13px] font-extrabold text-[#063A5E]">{title}</h3>
        {subtitle && <p className="pond-meta text-[#5B7A8C]">{subtitle}</p>}
      </div>

      {points.length === 0 ? (
        <p className="rounded-[10px] bg-white px-3 py-2 text-center text-[11.5px] text-[#5B7A8C]">
          {emptyMessage}
        </p>
      ) : (
        <svg
          viewBox={`0 0 420 ${Math.max(44, points.length * 30 + 6)}`}
          className="w-full select-none"
          role="img"
          aria-label={title}
        >
          {points.map((pt, idx) => {
            const num = Math.max(0, Number(pt.value || 0))
            const barMaxW = 195
            const w = num > 0 ? Math.max(10, Math.round((num / maxVal) * barMaxW)) : 4
            const y = idx * 30 + 6
            const formatted =
              valueKind === 'currency'
                ? formatRupiah(pt.value)
                : `${Math.round(num)} unit`
            return (
              <g key={`${pt.label}-${idx}`}>
                <text
                  x="4"
                  y={y + 15}
                  fontSize="11"
                  fontWeight="700"
                  fill="#0B2A3F"
                >
                  {pt.label}
                </text>
                <rect
                  x="132"
                  y={y + 4}
                  width={barMaxW}
                  height="14"
                  rx="7"
                  fill={trackBg}
                />
                <rect
                  x="132"
                  y={y + 4}
                  width={w}
                  height="14"
                  rx="7"
                  fill={barColor}
                />
                <text
                  x="416"
                  y={y + 15}
                  textAnchor="end"
                  fontSize="10.5"
                  fontWeight="800"
                  fill={tone === 'danger' ? '#B91C1C' : '#063A5E'}
                >
                  {formatted}
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

export function AllItemsSummaryChartCard({
  summary,
}: {
  summary: AllItemsSummarySeriesDto
}) {
  const total = Math.max(0, summary.total_unique_items)
  const catalogPct = total > 0 ? Math.round((summary.catalog_items_count / total) * 100) : 0
  const directPct = total > 0 ? Math.max(0, 100 - catalogPct) : 0
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const catStroke = total > 0 ? (summary.catalog_items_count / total) * circumference : 0
  const dirStroke = total > 0 ? (summary.direct_items_count / total) * circumference : 0

  return (
    <div
      data-testid="analytics-all-items-chart"
      className="pond-card flex flex-wrap items-center justify-between gap-3 border border-[#2EC5E6]/45 bg-[#EFF8FD] p-3"
    >
      <div className="flex items-center gap-3">
        <div className="relative h-[84px] w-[84px] shrink-0">
          <svg
            viewBox="0 0 90 90"
            className="h-full w-full -rotate-90"
            role="img"
            aria-label="Ringkasan Komposisi Semua Item"
          >
            <circle cx="45" cy="45" r={radius} fill="none" stroke="#D6EBF7" strokeWidth="12" />
            {total > 0 && (
              <>
                <circle
                  cx="45"
                  cy="45"
                  r={radius}
                  fill="none"
                  stroke="#2EC5E6"
                  strokeWidth="12"
                  strokeDasharray={`${dirStroke} ${circumference}`}
                  strokeDashoffset={-catStroke}
                />
                <circle
                  cx="45"
                  cy="45"
                  r={radius}
                  fill="none"
                  stroke="#0A6EBD"
                  strokeWidth="12"
                  strokeDasharray={`${catStroke} ${circumference}`}
                  strokeDashoffset="0"
                />
              </>
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[14px] font-extrabold leading-none text-[#063A5E]">{total}</span>
            <span className="text-[9px] font-bold text-[#5B7A8C]">Item</span>
          </div>
        </div>

        <div className="flex flex-col gap-1 text-[11.5px]">
          <p className="font-extrabold text-[#063A5E]">
            Ringkasan Semua Item ({summary.sold_items_count} aktif terjual)
          </p>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1 font-semibold text-[#0B2A3F]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0A6EBD]" />
              Katalog: {summary.catalog_items_count} ({catalogPct}%)
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#0B2A3F]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#2EC5E6]" />
              Langsung POS: {summary.direct_items_count} ({directPct}%)
            </span>
          </div>
        </div>
      </div>

      <div className="flex gap-4 text-[12px]">
        <div>
          <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Total Unit Terjual</p>
          <p className="font-extrabold text-[#063A5E]">{summary.total_qty_sold} Unit</p>
        </div>
        <div>
          <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Total Omzet Item</p>
          <p className="font-extrabold text-[#0A6EBD]">
            {formatRupiah(summary.total_items_revenue)}
          </p>
        </div>
      </div>
    </div>
  )
}
