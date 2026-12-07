import { useMemo, useState } from 'react'
import type { DashboardDailySeriesPointDto } from '../../services/dashboardService'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'

interface SevenDayChartProps {
  series: DashboardDailySeriesPointDto[]
}

export function SevenDayCashflowChart({ series }: SevenDayChartProps) {
  const [selectedIndex, setSelectedIndex] = useState<number>(() =>
    series.length > 0 ? series.length - 1 : 0,
  )

  const chartStats = useMemo(() => {
    const parsed = series.map((pt) => ({
      ...pt,
      incNum: Math.max(0, Number(pt.income || 0)),
      expNum: Math.max(0, Number(pt.expense || 0)),
      netNum: Number(pt.net || 0),
    }))
    const maxBar = Math.max(
      1,
      ...parsed.flatMap((p) => [p.incNum, p.expNum]),
    )
    return { parsed, maxBar }
  }, [series])

  const activePoint =
    chartStats.parsed[Math.min(selectedIndex, Math.max(0, chartStats.parsed.length - 1))] ?? null

  const svgWidth = 640
  const svgHeight = 200
  const padLeft = 16
  const padRight = 16
  const padTop = 18
  const padBottom = 34
  const plotW = svgWidth - padLeft - padRight
  const plotH = svgHeight - padTop - padBottom
  const count = Math.max(1, chartStats.parsed.length)
  const groupW = plotW / count
  const barW = Math.min(24, Math.max(12, groupW * 0.28))

  return (
    <div
      data-testid="dashboard-7d-chart"
      className="pond-card anim-panel-enter flex flex-col gap-2.5 p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-extrabold text-[#063A5E] lg:text-[15.5px]">
            Pemasukan vs Pengeluaran (7 Hari Terakhir)
          </h2>
          <p className="pond-meta text-[var(--text-muted)]">
            Ketuk salah satu hari untuk melihat rincian pemasukan, pengeluaran &amp; selisih.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-bold text-[#0B2A3F]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#0A6EBD]" />
            Pemasukan
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B]" />
            Pengeluaran
          </span>
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-[12px] border border-[var(--border-soft)] bg-[#EFF8FD] p-1.5">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-[168px] w-full select-none lg:h-[196px]"
          role="img"
          aria-label="Grafik Pemasukan vs Pengeluaran 7 Hari Terakhir"
        >
          {/* Garis bantu horizontal */}
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio)
            return (
              <line
                key={ratio}
                x1={padLeft}
                x2={svgWidth - padRight}
                y1={y}
                y2={y}
                stroke="#D6EBF7"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            )
          })}

          {/* Garis dasar */}
          <line
            x1={padLeft}
            x2={svgWidth - padRight}
            y1={padTop + plotH}
            y2={padTop + plotH}
            stroke="#063A5E"
            strokeOpacity="0.25"
            strokeWidth="1.2"
          />

          {chartStats.parsed.map((pt, idx) => {
            const centerX = padLeft + groupW * idx + groupW / 2
            const incH = pt.incNum > 0 ? Math.max(4, (pt.incNum / chartStats.maxBar) * plotH) : 2
            const expH = pt.expNum > 0 ? Math.max(4, (pt.expNum / chartStats.maxBar) * plotH) : 2
            const incY = padTop + plotH - incH
            const expY = padTop + plotH - expH
            const isSelected = idx === selectedIndex

            return (
              <g
                key={pt.date}
                onClick={() => setSelectedIndex(idx)}
                className="cursor-pointer"
              >
                {isSelected && (
                  <rect
                    x={padLeft + groupW * idx + 3}
                    y={padTop - 4}
                    width={groupW - 6}
                    height={plotH + 8}
                    rx="8"
                    fill="#D9F0FB"
                    fillOpacity="0.7"
                  />
                )}
                <rect
                  x={centerX - barW - 2}
                  y={incY}
                  width={barW}
                  height={incH}
                  rx="4"
                  fill="#0A6EBD"
                />
                <rect
                  x={centerX + 2}
                  y={expY}
                  width={barW}
                  height={expH}
                  rx="4"
                  fill={pt.expNum > pt.incNum ? '#DC2626' : '#F59E0B'}
                />
                <text
                  x={centerX}
                  y={svgHeight - 10}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight={isSelected ? '800' : '600'}
                  fill={isSelected ? '#063A5E' : '#5B7A8C'}
                >
                  {pt.label}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="grid grid-cols-3 gap-1.5 rounded-[12px] border border-[#2EC5E6]/40 bg-[#E6F4FB] px-2.5 py-2 text-[11.5px]">
          <div>
            <p className="text-[10.5px] font-semibold text-[#5B7A8C]">
              Masuk ({activePoint.date ? formatTanggalId(activePoint.date) : activePoint.label})
            </p>
            <p className="font-extrabold text-[#0A6EBD]">{formatRupiah(activePoint.income)}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Keluar</p>
            <p className="font-extrabold text-[#B45309]">{formatRupiah(activePoint.expense)}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Selisih</p>
            <p
              className={`font-extrabold ${
                activePoint.netNum < 0 ? 'text-[#DC2626]' : 'text-[#063A5E]'
              }`}
            >
              {activePoint.netNum > 0 ? `+${formatRupiah(activePoint.net)}` : formatRupiah(activePoint.net)}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

interface TodayCompositionChartProps {
  salesPaidTotal: string
  salesDebtTotal: string
  transactionsTotal: string
}

export function TodayCashVsReceivableChart({
  salesPaidTotal,
  salesDebtTotal,
  transactionsTotal,
}: TodayCompositionChartProps) {
  const paidNum = Math.max(0, Number(salesPaidTotal || 0))
  const debtNum = Math.max(0, Number(salesDebtTotal || 0))
  const totalNum = paidNum + debtNum

  const paidPct = totalNum > 0 ? Math.round((paidNum / totalNum) * 100) : 0
  const debtPct = totalNum > 0 ? Math.max(0, 100 - paidPct) : 0

  const radius = 38
  const circumference = 2 * Math.PI * radius
  const paidStroke = totalNum > 0 ? (paidNum / totalNum) * circumference : 0
  const debtStroke = totalNum > 0 ? (debtNum / totalNum) * circumference : 0

  return (
    <div
      data-testid="dashboard-cash-debt-chart"
      className="pond-card anim-panel-enter flex flex-col justify-between gap-2.5 p-3 lg:p-4"
    >
      <div>
        <h2 className="text-[14px] font-extrabold text-[#063A5E] lg:text-[15.5px]">
          Cash vs Piutang Hari Ini
        </h2>
        <p className="pond-meta text-[var(--text-muted)]">
          Perbandingan uang langsung masuk dengan tagihan tempo dari penjualan hari ini.
        </p>
      </div>

      <div className="flex items-center gap-3.5">
        <div className="relative h-[96px] w-[96px] shrink-0">
          <svg
            viewBox="0 0 100 100"
            className="h-full w-full -rotate-90"
            role="img"
            aria-label="Komposisi Cash vs Piutang Hari Ini"
          >
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="#D6EBF7"
              strokeWidth="14"
            />
            {totalNum > 0 && (
              <>
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="14"
                  strokeDasharray={`${debtStroke} ${circumference}`}
                  strokeDashoffset={-paidStroke}
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#0A6EBD"
                  strokeWidth="14"
                  strokeDasharray={`${paidStroke} ${circumference}`}
                  strokeDashoffset="0"
                />
              </>
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[15px] font-extrabold leading-none text-[#063A5E]">
              {totalNum > 0 ? `${paidPct}%` : '0%'}
            </span>
            <span className="mt-0.5 text-[9.5px] font-bold text-[#5B7A8C]">Cash</span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2 text-[12px]">
          <div className="rounded-[10px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#063A5E]">Cash / Terbayar ({paidPct}%)</span>
              <span className="font-extrabold text-[#0A6EBD]">
                {formatRupiah(salesPaidTotal)}
              </span>
            </div>
          </div>
          <div className="rounded-[10px] border border-[#F59E0B]/35 bg-[#FEF3C7]/60 px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#92400E]">Piutang Baru ({debtPct}%)</span>
              <span className="font-extrabold text-[#B45309]">
                {formatRupiah(salesDebtTotal)}
              </span>
            </div>
          </div>
          <p className="text-[11px] font-semibold text-[#5B7A8C]">
            Total Penjualan Hari Ini:{' '}
            <span className="font-extrabold text-[#0B2A3F]">{formatRupiah(transactionsTotal)}</span>
          </p>
        </div>
      </div>
    </div>
  )
}
