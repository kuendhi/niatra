import { useEffect, useMemo, useState } from 'react'
import type {
  PracticalChartPointDto,
  PracticalPeriodType,
} from '../../services/financeService'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'

interface PracticalFinanceChartProps {
  period: PracticalPeriodType
  periodLabel: string
  series: PracticalChartPointDto[]
  canViewCost: boolean
  cashInPeriod: string
  cashOutPeriod: string
}

export function PracticalFinanceChart({
  period,
  periodLabel,
  series,
  canViewCost,
  cashInPeriod,
  cashOutPeriod,
}: PracticalFinanceChartProps) {
  const [selectedIndex, setSelectedIndex] = useState<number>(() =>
    series.length > 0 ? series.length - 1 : 0,
  )

  useEffect(() => {
    setSelectedIndex(series.length > 0 ? series.length - 1 : 0)
  }, [series, period])

  const parsedSeries = useMemo(
    () =>
      series.map((pt) => ({
        ...pt,
        incNum: Math.max(0, Number(pt.income || 0)),
        expNum: Math.max(0, Number(pt.expense || 0)),
        profitNum: pt.profit != null ? Number(pt.profit) : 0,
        lossNum: pt.loss != null ? Number(pt.loss) : 0,
        cashNetNum: Number(pt.cash_net || 0),
      })),
    [series],
  )

  const activePoint =
    parsedSeries[Math.min(selectedIndex, Math.max(0, parsedSeries.length - 1))] ?? null

  // Untuk mode Hari Ini / Rentang 1 Hari (1 titik), tampilkan grafik perbandingan ringkas 4 batang agar jelas secara visual
  if ((period === 'today' || period === 'custom') && parsedSeries.length <= 1) {
    const pt = parsedSeries[0]
    const incVal = pt?.incNum ?? 0
    const expVal = pt?.expNum ?? 0
    const netResult =
      canViewCost && pt
        ? pt.profitNum > 0
          ? pt.profitNum
          : pt.lossNum > 0
            ? -pt.lossNum
            : 0
        : 0
    const cashInVal = Math.max(0, Number(cashInPeriod || 0))
    const cashOutVal = Math.max(0, Number(cashOutPeriod || 0))

    const bars = [
      {
        key: 'income',
        label: 'Pemasukan Usaha',
        value: incVal,
        color: '#0A6EBD',
        track: '#D9F0FB',
        textColor: '#063A5E',
      },
      {
        key: 'expense',
        label: canViewCost ? 'Modal & Biaya Keluar' : 'Biaya Keluar',
        value: expVal,
        color: '#F59E0B',
        track: '#FEF3C7',
        textColor: '#92400E',
      },
      ...(canViewCost
        ? [
            {
              key: 'result',
              label: netResult >= 0 ? 'Untung Bersih' : 'Rugi Bersih',
              value: Math.abs(netResult),
              color: netResult >= 0 ? '#063A5E' : '#DC2626',
              track: netResult >= 0 ? '#D9F0FB' : '#FEE2E2',
              textColor: netResult >= 0 ? '#063A5E' : '#B91C1C',
            },
          ]
        : []),
      {
        key: 'cash_in',
        label: 'Uang Tunai/Bank Masuk',
        value: cashInVal,
        color: '#2EC5E6',
        track: '#E6F4FB',
        textColor: '#063A5E',
      },
      {
        key: 'cash_out',
        label: 'Uang Tunai/Bank Keluar',
        value: cashOutVal,
        color: '#5B7A8C',
        track: '#EAF4FA',
        textColor: '#0B2A3F',
      },
    ]

    const maxBar = Math.max(1, ...bars.map((b) => b.value))

    return (
      <section
        data-testid="practical-finance-chart"
        aria-label="Grafik Ringkasan Keuangan Hari Ini"
        className="pond-card anim-panel-enter flex flex-col gap-2.5 p-3 lg:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-extrabold text-[#063A5E] lg:text-[16px]">
              Grafik Perbandingan {periodLabel}
            </h2>
            <p className="pond-meta text-[var(--text-muted)]">
              Perbandingan cepat pemasukan, modal/biaya keluar, untung/rugi, dan arus kas masuk-keluar.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-[14px] border border-[var(--border-soft)] bg-[#EFF8FD] p-2.5 lg:p-3">
          {bars.map((bar) => {
            const pct = Math.max(bar.value > 0 ? 6 : 2, Math.round((bar.value / maxBar) * 100))
            return (
              <div key={bar.key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-[12px] lg:text-[13px]">
                  <span className="font-bold text-[#0B2A3F]">{bar.label}</span>
                  <span className="font-extrabold" style={{ color: bar.textColor }}>
                    {formatRupiah(bar.value)}
                  </span>
                </div>
                <div
                  className="h-3.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: bar.track }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: bar.color }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  // Mode Bulan Ini: Grafik Batang Harian Interaktif
  const maxDailyBar = Math.max(
    1,
    ...parsedSeries.flatMap((p) => [p.incNum, p.expNum]),
  )
  const svgWidth = 640
  const svgHeight = 204
  const padLeft = 14
  const padRight = 14
  const padTop = 18
  const padBottom = 34
  const plotW = svgWidth - padLeft - padRight
  const plotH = svgHeight - padTop - padBottom
  const count = Math.max(1, parsedSeries.length)
  const groupW = plotW / count
  const barW = Math.min(20, Math.max(4, groupW * 0.34))
  const labelStride = count <= 10 ? 1 : count <= 18 ? 2 : count <= 25 ? 3 : 4

  return (
    <section
      data-testid="practical-finance-chart"
      aria-label="Grafik Pemasukan dan Pengeluaran Bulanan"
      className="pond-card anim-panel-enter flex flex-col gap-2.5 p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-extrabold text-[#063A5E] lg:text-[16px]">
            Grafik Harian {periodLabel}
          </h2>
          <p className="pond-meta text-[var(--text-muted)]">
            Ketuk batang tanggal pada grafik untuk memeriksa angka hari tersebut.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-[#0B2A3F]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#0A6EBD]" />
            Pemasukan
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B]" />
            {canViewCost ? 'Modal + Biaya' : 'Biaya Keluar'}
          </span>
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-[12px] border border-[var(--border-soft)] bg-[#EFF8FD] p-1.5">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-[176px] w-full select-none lg:h-[208px]"
          role="img"
          aria-label={`Grafik Perbandingan ${periodLabel}`}
        >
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

          <line
            x1={padLeft}
            x2={svgWidth - padRight}
            y1={padTop + plotH}
            y2={padTop + plotH}
            stroke="#063A5E"
            strokeOpacity="0.25"
            strokeWidth="1.2"
          />

          {parsedSeries.map((pt, idx) => {
            const centerX = padLeft + groupW * idx + groupW / 2
            const incH = pt.incNum > 0 ? Math.max(4, (pt.incNum / maxDailyBar) * plotH) : 2
            const expH = pt.expNum > 0 ? Math.max(4, (pt.expNum / maxDailyBar) * plotH) : 2
            const incY = padTop + plotH - incH
            const expY = padTop + plotH - expH
            const isSelected = idx === selectedIndex
            const showTick =
              idx === 0 || idx === parsedSeries.length - 1 || idx % labelStride === 0 || isSelected

            return (
              <g
                key={pt.date}
                onClick={() => setSelectedIndex(idx)}
                className="cursor-pointer"
              >
                {isSelected && (
                  <rect
                    x={padLeft + groupW * idx + 1}
                    y={padTop - 4}
                    width={Math.max(4, groupW - 2)}
                    height={plotH + 8}
                    rx="6"
                    fill="#D9F0FB"
                    fillOpacity="0.85"
                  />
                )}
                <rect
                  x={centerX - barW - 1}
                  y={incY}
                  width={barW}
                  height={incH}
                  rx="3"
                  fill="#0A6EBD"
                />
                <rect
                  x={centerX + 1}
                  y={expY}
                  width={barW}
                  height={expH}
                  rx="3"
                  fill="#F59E0B"
                />
                {showTick && (
                  <text
                    x={centerX}
                    y={svgHeight - 10}
                    textAnchor="middle"
                    fontSize={count > 20 ? '9' : '10.5'}
                    fontWeight={isSelected ? '800' : '600'}
                    fill={isSelected ? '#0A6EBD' : '#5B7A8C'}
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="grid grid-cols-2 gap-1.5 rounded-[12px] border border-[#D6EBF7] bg-white p-2.5 sm:grid-cols-4">
          <div>
            <p className="text-[10.5px] font-bold text-[#5B7A8C]">Tanggal Dipilih</p>
            <p className="text-[12.5px] font-extrabold text-[#063A5E]">
              {formatTanggalId(activePoint.date)}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold text-[#5B7A8C]">Pemasukan</p>
            <p className="text-[12.5px] font-extrabold text-[#0A6EBD]">
              {formatRupiah(activePoint.income)}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold text-[#5B7A8C]">
              {canViewCost ? 'Modal + Biaya' : 'Biaya Keluar'}
            </p>
            <p className="text-[12.5px] font-extrabold text-[#92400E]">
              {formatRupiah(activePoint.expense)}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold text-[#5B7A8C]">
              {canViewCost
                ? activePoint.lossNum > 0
                  ? 'Rugi Hari Itu'
                  : 'Untung Hari Itu'
                : 'Arus Kas Bersih'}
            </p>
            <p
              className={`text-[12.5px] font-extrabold ${
                canViewCost
                  ? activePoint.lossNum > 0
                    ? 'text-[#DC2626]'
                    : 'text-[#063A5E]'
                  : activePoint.cashNetNum < 0
                    ? 'text-[#DC2626]'
                    : 'text-[#063A5E]'
              }`}
            >
              {canViewCost
                ? activePoint.lossNum > 0
                  ? formatRupiah(activePoint.lossNum)
                  : formatRupiah(activePoint.profitNum)
                : formatRupiah(activePoint.cashNetNum)}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
