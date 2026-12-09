import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import type { DashboardOwnerSummaryDto } from '../../services/dashboardService'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'

interface DashboardAnalyticReturnBucketsCardProps {
  summary: DashboardOwnerSummaryDto | null
  loading: boolean
}

export function DashboardAnalyticReturnBucketsCard({
  summary,
  loading,
}: DashboardAnalyticReturnBucketsCardProps) {
  const [analyticOpen, setAnalyticOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)

  if (loading && !summary) {
    return (
      <section className="grid grid-cols-1 gap-[8px] lg:grid-cols-2 lg:gap-4">
        <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan Barang Terjual / Analisa..." />
        <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan Barang Retur..." />
      </section>
    )
  }

  const analyticBucket = summary?.analytic_items_bucket
  const returnBucket = summary?.return_items_bucket
  const bucketSummary = summary?.bucket_summary
  const canViewCost = Boolean(summary?.can_view_cost)

  if (!analyticBucket && !returnBucket) {
    return null
  }

  const analyticItems = analyticBucket?.items ?? []
  const returnItems = returnBucket?.items ?? []
  const returnCustomers = returnBucket?.customers ?? []

  return (
    <section
      data-testid="dashboard-analytic-return-buckets"
      className="grid grid-cols-1 gap-[8px] lg:grid-cols-2 lg:gap-4"
    >
      {/* Wadah 1: Barang Terjual / Analisa (Bukan Retur) */}
      <div
        data-testid="dashboard-bucket-analytic"
        className="pond-card overflow-hidden border border-[#D6EBF7] bg-white"
      >
        <button
          type="button"
          data-testid="dashboard-bucket-analytic-toggle"
          aria-expanded={analyticOpen}
          onClick={() => setAnalyticOpen((prev) => !prev)}
          className="flex min-h-[48px] w-full items-center justify-between gap-2.5 bg-[#E6F4FB]/70 px-3 py-2.5 text-left transition hover:bg-[#D9F0FB]/75 lg:px-4 lg:py-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                Bukan Retur
              </span>
              <h2 className="text-[13.5px] font-extrabold text-[#063A5E] lg:text-[15px]">
                Barang Terjual / Analisa
              </h2>
            </div>
            <p className="mt-0.5 text-[12px] font-bold text-[#0A6EBD]">
              {analyticBucket?.total_qty ?? 0} unit terjual ({analyticBucket?.total_unique_items ?? 0}{' '}
              jenis) &bull; {formatRupiah(bucketSummary?.analytic_revenue_total ?? analyticBucket?.total_amount ?? '0')}
            </p>
          </div>

          <span className="inline-flex min-h-[36px] shrink-0 items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11px] font-extrabold text-[#0A6EBD]">
            {analyticOpen ? 'Tutup' : 'Buka Detail'}
          </span>
        </button>

        {analyticOpen && (
          <div
            data-testid="dashboard-bucket-analytic-body"
            className="flex flex-col gap-2 border-t border-[#EAF4FA] p-3 lg:p-4"
          >
            {analyticItems.length === 0 ? (
              <p className="rounded-[12px] bg-[#EFF8FD] px-3 py-3 text-center text-[12px] text-[#5B7A8C]">
                Belum ada barang terjual biasa yang tercatat.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#EAF4FA]">
                {analyticItems.slice(0, 8).map((item) => (
                  <div
                    key={`dash-ab-${item.item_key}`}
                    className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-extrabold text-[#063A5E]">
                          {item.item_name}
                        </p>
                        <p className="text-[11px] text-[#5B7A8C]">
                          {item.source_type === 'catalog' ? 'Katalog' : 'Langsung POS'} &bull;{' '}
                          Omzet {formatRupiah(item.total_revenue)}
                          {canViewCost && item.total_profit !== null && item.total_profit !== undefined
                            ? ` • Laba ${formatRupiah(item.total_profit)}`
                            : ''}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#E6F4FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0A6EBD]">
                        {item.total_qty} terjual
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <Link
                        to={`/app/pos?item=${encodeURIComponent(item.item_name)}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-[11px] border border-[#0A6EBD] bg-[#EFF8FD] px-2.5 text-[11.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                      >
                        Jual di POS
                      </Link>
                      <Link
                        to={`/app/finance/incomes/new?item=${encodeURIComponent(item.item_name)}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-[11px] border border-[#D6EBF7] bg-white px-2.5 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#EFF8FD]"
                      >
                        Catat Pemasukan
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1">
              <Link
                to="/app/finance/analytics-report"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                Buka Analitik &amp; Pembeli Lengkap &rarr;
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Wadah 2: Barang Retur */}
      <div
        data-testid="dashboard-bucket-return"
        className="pond-card overflow-hidden border border-[#F59E0B]/40 bg-white"
      >
        <button
          type="button"
          data-testid="dashboard-bucket-return-toggle"
          aria-expanded={returnOpen}
          onClick={() => setReturnOpen((prev) => !prev)}
          className="flex min-h-[48px] w-full items-center justify-between gap-2.5 bg-[#FEF3C7]/55 px-3 py-2.5 text-left transition hover:bg-[#FEF3C7]/80 lg:px-4 lg:py-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-[#B45309] px-2 py-0.5 text-[10px] font-extrabold text-white">
                Retur
              </span>
              <h2 className="text-[13.5px] font-extrabold text-[#063A5E] lg:text-[15px]">
                Barang Retur
              </h2>
            </div>
            <p className="mt-0.5 text-[12px] font-bold text-[#92400E]">
              {(returnBucket?.total_qty ?? 0) === 0
                ? 'Belum ada barang retur tercatat'
                : `${returnBucket?.total_qty ?? 0} unit diretur (${returnBucket?.total_unique_items ?? 0} jenis) • ${formatRupiah(bucketSummary?.return_amount_total ?? returnBucket?.total_amount ?? '0')}`}
            </p>
          </div>

          <span className="inline-flex min-h-[36px] shrink-0 items-center rounded-[10px] border border-[#B45309]/30 bg-white px-2.5 text-[11px] font-extrabold text-[#92400E]">
            {returnOpen ? 'Tutup' : 'Buka Detail'}
          </span>
        </button>

        {returnOpen && (
          <div
            data-testid="dashboard-bucket-return-body"
            className="flex flex-col gap-2 border-t border-[#F59E0B]/20 p-3 lg:p-4"
          >
            {returnItems.length === 0 ? (
              <p className="rounded-[12px] bg-[#E6F4FB] px-3 py-3 text-center text-[12px] font-semibold text-[#0A6EBD]">
                Aman! Belum ada barang retur dari pembeli saat ini.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#F59E0B]/20">
                {returnItems.slice(0, 8).map((rit) => (
                  <div
                    key={`dash-rb-${rit.item_key}`}
                    className="flex items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-extrabold text-[#063A5E]">
                        {rit.item_name}
                      </p>
                      <p className="text-[11px] font-semibold text-[#B45309]">
                        Nilai Retur {formatRupiah(rit.return_amount)} &bull; {rit.return_orders_count}{' '}
                        nota
                        {rit.last_return_date ? ` • ${formatTanggalId(rit.last_return_date)}` : ''}
                      </p>
                      {rit.return_reasons.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-[#5B7A8C]">
                          Alasan: {rit.return_reasons.join('; ')}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#B45309]">
                      {rit.return_qty} retur
                    </span>
                  </div>
                ))}
              </div>
            )}

            {returnCustomers.length > 0 && (
              <div className="rounded-[12px] border border-[#F59E0B]/30 bg-[#FEF3C7]/35 p-2.5">
                <p className="mb-1.5 text-[11px] font-extrabold text-[#92400E]">
                  Pembeli dengan Catatan Retur
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {returnCustomers.slice(0, 5).map((rc, idx) => (
                    <span
                      key={`dash-rc-${rc.customer_public_id || idx}`}
                      className="inline-flex min-h-[34px] items-center rounded-full border border-[#F59E0B]/35 bg-white px-2.5 text-[11px] font-bold text-[#92400E]"
                    >
                      {rc.customer_name} ({rc.return_items_qty} unit &bull;{' '}
                      {formatRupiah(rc.total_return_amount)})
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1">
              <Link
                to="/app/finance/analytics-report"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#B45309]/30 bg-[#FEF3C7]/60 px-3 text-[12px] font-extrabold text-[#92400E] hover:bg-[#FEF3C7]"
              >
                Lihat Daftar Retur di Analitik &rarr;
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
