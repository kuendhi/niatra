import { type CustomerReceivablesSummary } from '../services/customerService'
import { formatRupiah } from '../utils/formatters'
import { CardLoadingSkeleton } from './CardLoadingSkeleton'

interface ReceivablesSummaryCardsProps {
  summary: CustomerReceivablesSummary | null
  loading?: boolean
}

export function ReceivablesSummaryCards({
  summary,
  loading = false,
}: ReceivablesSummaryCardsProps) {
  if (loading && !summary) {
    return (
      <div className="flex flex-col gap-[8px] lg:gap-3">
        <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-3 lg:gap-3">
          {[1, 2, 3].map((k) => (
            <CardLoadingSkeleton key={k} variant="metric" label="Menghitung piutang..." />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-3">
          <CardLoadingSkeleton variant="chart" label="Menyiapkan komposisi piutang..." />
          <CardLoadingSkeleton variant="chart" label="Menyiapkan status KOL..." />
        </div>
      </div>
    )
  }

  if (!summary) return null

  const paidVal = Math.max(0, Number(summary.paid_total_value || 0))
  const unpaidVal = Math.max(0, Number(summary.unpaid_total_value || 0))
  const overdueVal = Math.max(0, Number(summary.overdue_total_value || 0))

  const kolMap = new Map(summary.kol_breakdown.map((b) => [b.code, b]))
  const activeDebtVal = Math.max(0, Number(kolMap.get('ACTIVE_DEBT')?.total_debt || 0))
  const kol12Val =
    Math.max(0, Number(kolMap.get('OVERDUE_SOFT')?.total_debt || 0)) +
    Math.max(0, Number(kolMap.get('KOL_1')?.total_debt || 0)) +
    Math.max(0, Number(kolMap.get('KOL_2')?.total_debt || 0))
  const kol35Val =
    Math.max(0, Number(kolMap.get('KOL_3')?.total_debt || 0)) +
    Math.max(0, Number(kolMap.get('KOL_4')?.total_debt || 0)) +
    Math.max(0, Number(kolMap.get('KOL_5')?.total_debt || 0))

  const activeDebtCount = kolMap.get('ACTIVE_DEBT')?.customers_count || 0
  const kol12Count =
    (kolMap.get('OVERDUE_SOFT')?.customers_count || 0) +
    (kolMap.get('KOL_1')?.customers_count || 0) +
    (kolMap.get('KOL_2')?.customers_count || 0)
  const kol35Count =
    (kolMap.get('KOL_3')?.customers_count || 0) +
    (kolMap.get('KOL_4')?.customers_count || 0) +
    (kolMap.get('KOL_5')?.customers_count || 0)

  const chartDenominator = Math.max(1, paidVal + activeDebtVal + kol12Val + kol35Val)
  const maxCardVal = Math.max(1, paidVal, unpaidVal, overdueVal)

  const paidPct = Math.round((paidVal / chartDenominator) * 100)
  const activePct = Math.round((activeDebtVal / chartDenominator) * 100)
  const kol12Pct = Math.round((kol12Val / chartDenominator) * 100)
  const kol35Pct = Math.max(0, 100 - paidPct - activePct - kol12Pct)

  const segments = [
    {
      label: 'Lunas',
      value: paidVal,
      countLabel: `${summary.paid_customers_count} Orang`,
      color: '#0A6EBD',
      pct: paidPct,
    },
    {
      label: 'Belum Jatuh Tempo',
      value: activeDebtVal,
      countLabel: `${activeDebtCount} Orang`,
      color: '#2EC5E6',
      pct: activePct,
    },
    {
      label: 'KOL 1–2 / Tempo',
      value: kol12Val,
      countLabel: `${kol12Count} Orang`,
      color: '#D97706',
      pct: kol12Pct,
    },
    {
      label: 'KOL 3–5 (Darurat)',
      value: kol35Val,
      countLabel: `${kol35Count} Orang`,
      color: '#DC2626',
      pct: kol35Pct,
    },
  ]

  // Hitung panjang busur donat SVG (radius 36, keliling ~ 226.19)
  const radius = 36
  const circumference = 2 * Math.PI * radius
  let cumulativeOffset = 0

  return (
    <div className="anim-panel-enter flex flex-col gap-[8px] lg:gap-3" data-testid="receivables-summary-cards">
      {/* 3 Kartu Metrik Utama */}
      <div className="anim-stagger-group grid grid-cols-1 gap-[6px] sm:grid-cols-3 lg:gap-3">
        {/* Sudah Lunas */}
        <div className="pond-card anim-stagger-item flex flex-col justify-between gap-2 border-[#0A6EBD]/25 p-3 lg:p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="pond-meta font-bold uppercase text-[#0A6EBD]">Sudah Lunas</p>
              <p
                data-testid="summary-paid-count"
                className="mt-0.5 text-[16px] font-extrabold text-[#063A5E] lg:text-[20px]"
              >
                {summary.paid_customers_count} Orang
              </p>
            </div>
            <span className="pond-chip bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-extrabold text-[#0A6EBD]">
              Lancar
            </span>
          </div>
          <div>
            <p
              data-testid="summary-paid-value"
              className="text-[14px] font-extrabold text-[#0A6EBD] lg:text-[16px]"
            >
              {formatRupiah(summary.paid_total_value)}
            </p>
            <svg
              aria-hidden="true"
              viewBox="0 0 100 6"
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
              preserveAspectRatio="none"
            >
              <rect x="0" y="0" width="100" height="6" rx="3" fill="#E6F4FB" />
              <rect
                x="0"
                y="0"
                width={paidVal > 0 ? Math.max(8, Math.round((paidVal / maxCardVal) * 100)) : 0}
                height="6"
                rx="3"
                fill="#0A6EBD"
              />
            </svg>
          </div>
        </div>

        {/* Belum Lunas (Sisa Hutang) */}
        <div className="pond-card anim-stagger-item flex flex-col justify-between gap-2 border-[#D97706]/35 p-3 lg:p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="pond-meta font-bold uppercase text-[#B45309]">
                Belum Lunas (Sisa Hutang)
              </p>
              <p
                data-testid="summary-unpaid-count"
                className="mt-0.5 text-[16px] font-extrabold text-[#063A5E] lg:text-[20px]"
              >
                {summary.unpaid_customers_count} Orang
              </p>
            </div>
            <span className="pond-chip bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold text-[#D97706]">
              Piutang
            </span>
          </div>
          <div>
            <p
              data-testid="summary-unpaid-value"
              className="text-[14px] font-extrabold text-[#063A5E] lg:text-[16px]"
            >
              {formatRupiah(summary.unpaid_total_value)}
            </p>
            <svg
              aria-hidden="true"
              viewBox="0 0 100 6"
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
              preserveAspectRatio="none"
            >
              <rect x="0" y="0" width="100" height="6" rx="3" fill="#FEF3C7" />
              <rect
                x="0"
                y="0"
                width={unpaidVal > 0 ? Math.max(8, Math.round((unpaidVal / maxCardVal) * 100)) : 0}
                height="6"
                rx="3"
                fill="#D97706"
              />
            </svg>
          </div>
        </div>

        {/* Lewat Jatuh Tempo */}
        <div className="pond-card anim-stagger-item flex flex-col justify-between gap-2 border-[#DC2626]/40 bg-[#FEE2E2]/25 p-3 lg:p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="pond-meta font-bold uppercase text-[#DC2626]">
                Lewat Jatuh Tempo
              </p>
              <p
                data-testid="summary-overdue-count"
                className="mt-0.5 text-[16px] font-extrabold text-[#DC2626] lg:text-[20px]"
              >
                {summary.overdue_customers_count} Orang
              </p>
            </div>
            <span className="pond-chip bg-[#DC2626] px-2 py-0.5 text-[10px] font-extrabold text-white">
              Menunggak
            </span>
          </div>
          <div>
            <p
              data-testid="summary-overdue-value"
              className="text-[14px] font-extrabold text-[#DC2626] lg:text-[16px]"
            >
              {formatRupiah(summary.overdue_total_value)}
            </p>
            <svg
              aria-hidden="true"
              viewBox="0 0 100 6"
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
              preserveAspectRatio="none"
            >
              <rect x="0" y="0" width="100" height="6" rx="3" fill="#FEE2E2" />
              <rect
                x="0"
                y="0"
                width={
                  overdueVal > 0 ? Math.max(8, Math.round((overdueVal / maxCardVal) * 100)) : 0
                }
                height="6"
                rx="3"
                fill="#DC2626"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* 1 Kartu Grafik Komposisi Piutang & Kolektibilitas KOL 1-5 (Pure SVG Offline) */}
      <section className="pond-card p-3 lg:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="pond-h2 text-[#063A5E]">
              Komposisi Pelunasan &amp; Kolektibilitas (KOL 1–5)
            </h2>
            <p className="pond-meta text-[var(--text-muted)]">
              Perbandingan nilai transaksi Lunas vs Belum Jatuh Tempo, KOL 1–2, &amp; KOL 3–5.
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 items-center gap-3 md:grid-cols-[128px_1fr]">
          {/* Mini Donut Chart SVG Murni */}
          <div className="mx-auto flex items-center justify-center">
            <svg
              aria-label="Grafik donat komposisi pelunasan dan piutang"
              viewBox="0 0 100 100"
              className="h-[112px] w-[112px]"
            >
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="#EAF4FA"
                strokeWidth="14"
              />
              {segments.map((seg) => {
                if (seg.value <= 0) return null
                const fraction = seg.value / chartDenominator
                const dashLen = Math.max(2, fraction * circumference)
                const dashOffset = -cumulativeOffset
                cumulativeOffset += dashLen
                return (
                  <circle
                    key={seg.label}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="14"
                    strokeDasharray={`${dashLen} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 50 50)"
                  />
                )
              })}
              <text
                x="50"
                y="47"
                textAnchor="middle"
                className="fill-[#063A5E] text-[13px] font-extrabold"
              >
                {summary.unpaid_customers_count}
              </text>
              <text
                x="50"
                y="60"
                textAnchor="middle"
                className="fill-[#5B7A8C] text-[7.5px] font-bold"
              >
                Berhutang
              </text>
            </svg>
          </div>

          {/* Batang Horizontal & Rincian per Kategori */}
          <div className="space-y-2">
            <svg
              aria-label="Grafik batang komposisi piutang"
              viewBox="0 0 400 16"
              className="h-4 w-full overflow-hidden rounded-full bg-[#EFF8FD]"
              preserveAspectRatio="none"
            >
              {(() => {
                let cursorX = 0
                return segments.map((seg) => {
                  if (seg.value <= 0) return null
                  const barW = Math.max(4, Math.round((seg.value / chartDenominator) * 400))
                  const x = cursorX
                  cursorX += barW
                  return (
                    <rect
                      key={seg.label}
                      x={x}
                      y={0}
                      width={barW}
                      height={16}
                      fill={seg.color}
                    />
                  )
                })
              })()}
            </svg>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {segments.map((seg) => (
                <div
                  key={seg.label}
                  className="rounded-[10px] border border-[var(--border-soft)] bg-[#F8FCFF] px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate text-[11px] font-bold text-[#0B2A3F]">
                      {seg.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] font-extrabold text-[#063A5E]">
                    {formatRupiah(seg.value)}
                  </p>
                  <p className="text-[10px] font-semibold text-[#5B7A8C]">
                    {seg.countLabel} · {seg.pct}%
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {summary.global_financials && (
        <section
          data-testid="receivables-global-financials-panel"
          className="pond-card border-[#2EC5E6]/55 bg-[#EFF8FD] p-3 lg:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[13.5px] font-extrabold text-[#063A5E] lg:text-[15px]">
                Sinkronisasi Keuangan Global Outlet / Vendor
              </h2>
              <p className="text-[11px] font-medium text-[#5B7A8C]">
                Selaras dengan buku besar SAK, kas/bank, pemasukan &amp; seluruh piutang aktif.
              </p>
            </div>
            <span className="pond-chip bg-[#D9F0FB] px-2.5 py-1 text-[10.5px] font-extrabold text-[#063A5E]">
              {summary.global_financials.scope_label}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-2.5">
            <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-2.5 py-2">
              <p className="text-[10.5px] font-bold text-[#5B7A8C]">Kas &amp; Bank Global (1101+1102)</p>
              <p className="mt-0.5 text-[13.5px] font-extrabold text-[#0A6EBD] lg:text-[15px]">
                {formatRupiah(summary.global_financials.global_sak_cash_bank_balance)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-2.5 py-2">
              <p className="text-[10.5px] font-bold text-[#5B7A8C]">Piutang Usaha SAK (1103)</p>
              <p className="mt-0.5 text-[13.5px] font-extrabold text-[#063A5E] lg:text-[15px]">
                {formatRupiah(summary.global_financials.global_sak_receivables_balance)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-2.5 py-2">
              <p className="text-[10.5px] font-bold text-[#5B7A8C]">Pembayaran Masuk Global</p>
              <p className="mt-0.5 text-[13.5px] font-extrabold text-[#0A6EBD] lg:text-[15px]">
                {formatRupiah(summary.global_financials.global_total_collected)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-2.5 py-2">
              <p className="text-[10.5px] font-bold text-[#5B7A8C]">Total Piutang Aktif Outlet</p>
              <p className="mt-0.5 text-[13.5px] font-extrabold text-[#DC2626] lg:text-[15px]">
                {formatRupiah(summary.global_financials.global_total_receivables)}
              </p>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px] font-bold text-[#063A5E]">
            <span className="pond-chip border border-[#D6EBF7] bg-white px-2.5 py-0.5">
              POS: {formatRupiah(summary.global_financials.pos_unpaid_total)}
            </span>
            <span className="pond-chip border border-[#D6EBF7] bg-white px-2.5 py-0.5">
              Tagihan/Kuitansi: {formatRupiah(summary.global_financials.customer_invoice_unpaid_total)}
            </span>
            <span className="pond-chip border border-[#D6EBF7] bg-white px-2.5 py-0.5">
              Tagihan Rutin: {formatRupiah(summary.global_financials.recurring_unpaid_total)}
            </span>
            {Number(summary.global_financials.walkin_unpaid_total || 0) > 0 && (
              <span className="pond-chip border border-[#D97706]/40 bg-[#FEF3C7] px-2.5 py-0.5 text-[#B45309]">
                Walk-in ({summary.global_financials.walkin_unpaid_count} nota):{' '}
                {formatRupiah(summary.global_financials.walkin_unpaid_total)}
              </span>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
