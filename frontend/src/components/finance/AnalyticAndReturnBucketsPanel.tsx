import { Link } from 'react-router-dom'
import type {
  AnalyticsItemsBucketDto,
  AnalyticsReturnBucketSummaryDto,
  AnalyticsTransactionFilter,
  ReturnItemsBucketDto,
} from '../../services/financeService'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'

interface AnalyticAndReturnBucketsPanelProps {
  transactionFilter: AnalyticsTransactionFilter
  onChangeTransactionFilter: (next: AnalyticsTransactionFilter) => void
  summary: AnalyticsReturnBucketSummaryDto
  analyticBucket: AnalyticsItemsBucketDto
  returnBucket: ReturnItemsBucketDto
  canViewCost: boolean
}

const FILTER_OPTIONS: ReadonlyArray<{
  key: AnalyticsTransactionFilter
  label: string
}> = [
  { key: 'all', label: 'Semua (Pisah Wadah)' },
  { key: 'non_return', label: 'Penjualan Biasa (Bukan Retur)' },
  { key: 'return', label: 'Barang Retur' },
]

export function AnalyticAndReturnBucketsPanel({
  transactionFilter,
  onChangeTransactionFilter,
  summary,
  analyticBucket,
  returnBucket,
  canViewCost,
}: AnalyticAndReturnBucketsPanelProps) {
  const showAnalytic = transactionFilter === 'all' || transactionFilter === 'non_return'
  const showReturn = transactionFilter === 'all' || transactionFilter === 'return'

  return (
    <section
      data-testid="analytics-return-buckets-panel"
      className="pond-card anim-panel-enter flex flex-col gap-3 border border-[#D6EBF7] bg-white p-3 lg:p-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="pond-h2 text-[#063A5E]">
            Wadah Terpisah: Barang Analisa vs Barang Retur
          </h2>
          <p className="pond-meta mt-0.5 text-[#5B7A8C]">
            Data penjualan biasa dipisahkan otomatis dari barang retur agar analisa belanja &amp;
            rencana stok siap dipakai ke Dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter Retur">
          {FILTER_OPTIONS.map((opt) => {
            const active = transactionFilter === opt.key
            return (
              <button
                key={opt.key}
                type="button"
                data-testid={`bucket-filter-${opt.key}`}
                onClick={() => onChangeTransactionFilter(opt.key)}
                className={`min-h-[44px] rounded-[12px] border px-3 text-[11.5px] font-extrabold transition ${
                  active
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Ringkasan Angka Pemisah */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-[14px] border border-[#D6EBF7] bg-[#E6F4FB] px-3 py-2.5">
          <p className="text-[11px] font-bold text-[#0A6EBD]">Penjualan Biasa (Bukan Retur)</p>
          <p className="mt-0.5 text-[16px] font-extrabold text-[#063A5E]">
            {formatRupiah(summary.analytic_revenue_total)}
          </p>
          <p className="text-[11px] text-[#5B7A8C]">
            {summary.non_return_transactions_count} transaksi &bull; {summary.analytic_items_count}{' '}
            jenis barang
          </p>
        </div>

        <div className="rounded-[14px] border border-[#F59E0B]/35 bg-[#FEF3C7]/45 px-3 py-2.5">
          <p className="text-[11px] font-bold text-[#B45309]">Barang Retur</p>
          <p className="mt-0.5 text-[16px] font-extrabold text-[#92400E]">
            {formatRupiah(summary.return_amount_total)}
          </p>
          <p className="text-[11px] text-[#92400E]/80">
            {summary.return_transactions_count} nota retur &bull; {summary.return_items_count} jenis
            barang
          </p>
        </div>

        <div className="rounded-[14px] border border-[#2EC5E6]/50 bg-[#EFF8FD] px-3 py-2.5">
          <p className="text-[11px] font-bold text-[#063A5E]">Selisih Bersih Setelah Retur</p>
          <p className="mt-0.5 text-[16px] font-extrabold text-[#0A6EBD]">
            {formatRupiah(summary.net_after_return_total)}
          </p>
          <p className="text-[11px] text-[#5B7A8C]">
            Dihitung langsung (*real-time*) tanpa campur retur
          </p>
        </div>
      </div>

      {/* Dua Wadah Terpisah */}
      <div
        className={`grid grid-cols-1 gap-3 ${
          showAnalytic && showReturn ? 'lg:grid-cols-2' : ''
        }`}
      >
        {showAnalytic && (
          <div
            data-testid="bucket-container-analytic"
            className="flex flex-col gap-2.5 rounded-[16px] border border-[#D6EBF7] bg-[#EFF8FD]/65 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="inline-block rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  Bukan Retur
                </span>
                <h3 className="mt-1 text-[14px] font-extrabold text-[#063A5E]">
                  {analyticBucket.bucket_label}
                </h3>
              </div>
              <div className="text-right">
                <p className="text-[13px] font-extrabold text-[#0A6EBD]">
                  {analyticBucket.total_qty} unit
                </p>
                <p className="text-[11px] text-[#5B7A8C]">
                  {analyticBucket.unique_customers_count} pembeli aktif
                </p>
              </div>
            </div>

            {analyticBucket.items.length === 0 ? (
              <p className="rounded-[12px] bg-white px-3 py-3 text-center text-[12px] text-[#5B7A8C]">
                Belum ada barang terjual biasa pada periode ini.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#D6EBF7] rounded-[12px] border border-[#D6EBF7] bg-white px-2.5">
                {analyticBucket.items.slice(0, 8).map((item) => (
                  <div
                    key={`analytic-bkt-${item.item_key}`}
                    className="flex items-center justify-between gap-2 py-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-extrabold text-[#063A5E]">{item.item_name}</p>
                      <p className="text-[11px] text-[#5B7A8C]">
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
                ))}
              </div>
            )}

            {analyticBucket.customers.length > 0 && (
              <div className="rounded-[12px] border border-[#D6EBF7] bg-white p-2.5">
                <p className="mb-1.5 text-[11px] font-extrabold text-[#063A5E]">
                  Pembeli Teratas (Penjualan Biasa) — Siap Dipilih di POS &amp; Pemasukan
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analyticBucket.customers.slice(0, 5).map((cust, idx) =>
                    cust.customer_public_id ? (
                      <Link
                        key={`ab-cust-${cust.customer_public_id}-${idx}`}
                        to={`/app/customers/${cust.customer_public_id}`}
                        className="inline-flex min-h-[34px] items-center rounded-full border border-[#D6EBF7] bg-[#E6F4FB] px-2.5 text-[11px] font-bold text-[#063A5E] hover:border-[#0A6EBD]"
                      >
                        {cust.customer_name} ({cust.orders_count}x)
                      </Link>
                    ) : (
                      <span
                        key={`ab-cust-guest-${idx}`}
                        className="inline-flex min-h-[34px] items-center rounded-full border border-[#D6EBF7] bg-[#EFF8FD] px-2.5 text-[11px] font-bold text-[#5B7A8C]"
                      >
                        {cust.customer_name} ({cust.orders_count}x)
                      </span>
                    ),
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {showReturn && (
          <div
            data-testid="bucket-container-return"
            className="flex flex-col gap-2.5 rounded-[16px] border border-[#F59E0B]/40 bg-[#FEF3C7]/35 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="inline-block rounded-full bg-[#B45309] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  Retur
                </span>
                <h3 className="mt-1 text-[14px] font-extrabold text-[#063A5E]">
                  {returnBucket.bucket_label}
                </h3>
              </div>
              <div className="text-right">
                <p className="text-[13px] font-extrabold text-[#B45309]">
                  {returnBucket.total_qty} unit diretur
                </p>
                <p className="text-[11px] text-[#92400E]/80">
                  {returnBucket.unique_customers_count} pembeli retur
                </p>
              </div>
            </div>

            {returnBucket.items.length === 0 ? (
              <p className="rounded-[12px] bg-white px-3 py-3 text-center text-[12px] font-semibold text-[#0A6EBD]">
                Tidak ada barang retur pada periode ini.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#F59E0B]/20 rounded-[12px] border border-[#F59E0B]/30 bg-white px-2.5">
                {returnBucket.items.slice(0, 8).map((rit) => (
                  <div
                    key={`return-bkt-${rit.item_key}`}
                    className="flex items-start justify-between gap-2 py-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-extrabold text-[#063A5E]">{rit.item_name}</p>
                      <p className="text-[11px] text-[#B45309]">
                        Nilai Retur {formatRupiah(rit.return_amount)} &bull; {rit.return_orders_count}{' '}
                        nota
                        {rit.last_return_date ? ` • ${formatTanggalId(rit.last_return_date)}` : ''}
                      </p>
                      {rit.return_reasons.length > 0 && (
                        <p className="mt-0.5 text-[10.5px] text-[#5B7A8C]">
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

            {returnBucket.customers.length > 0 && (
              <div className="rounded-[12px] border border-[#F59E0B]/30 bg-white p-2.5">
                <p className="mb-1.5 text-[11px] font-extrabold text-[#92400E]">
                  Pembeli dengan Catatan Retur
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {returnBucket.customers.slice(0, 5).map((rc, idx) => (
                    <span
                      key={`rb-cust-${rc.customer_public_id || idx}`}
                      className="inline-flex min-h-[34px] items-center rounded-full border border-[#F59E0B]/35 bg-[#FEF3C7]/60 px-2.5 text-[11px] font-bold text-[#92400E]"
                    >
                      {rc.customer_name} ({rc.return_items_qty} unit &bull;{' '}
                      {formatRupiah(rc.total_return_amount)})
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
