import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AnalyticAndReturnBucketsPanel } from '../../components/finance/AnalyticAndReturnBucketsPanel'
import {
  AllItemsSummaryChartCard,
  HorizontalBarChartCard,
} from '../../components/finance/AnalyticsChartCard'
import {
  exportFinancialReportPdf,
  getFinanceAnalyticsReport,
  type AnalyticsTransactionFilter,
  type FinanceAnalyticsReportDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { showNiatraToast, type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'

export function AnalyticsReportPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canViewFinance = canAccess('finance_sak', 'view')

  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [daysFilter, setDaysFilter] = useState('all')
  const [transactionFilter, setTransactionFilter] = useState<AnalyticsTransactionFilter>('all')
  const [report, setReport] = useState<FinanceAnalyticsReportDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadAnalytics = useCallback(async () => {
    if (!canViewFinance) {
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getFinanceAnalyticsReport({
        page,
        page_size: 20,
        q: appliedSearch || undefined,
        days: daysFilter,
        transaction_filter: transactionFilter,
      })
      setReport(res)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat Laporan Analitik Item & Pelanggan.',
      )
    } finally {
      setLoading(false)
    }
  }, [appliedSearch, canViewFinance, daysFilter, page, transactionFilter])

  useEffect(() => {
    void loadAnalytics()
  }, [loadAnalytics])

  useEffect(() => {
    if (!canViewFinance) return
    const handleReload = () => void loadAnalytics()
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) handleReload()
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) handleReload()
    }
    window.addEventListener('online', handleReload)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    return () => {
      window.removeEventListener('online', handleReload)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [canViewFinance, loadAnalytics])

  function handleSearchSubmit() {
    setPage(1)
    setAppliedSearch(searchInput.trim())
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('analytics_report', {
        days: daysFilter,
        q: appliedSearch || undefined,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Analitik & Grafik PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Analitik & Grafik PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Analitik A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <AppShell title="Analitik Item & Pelanggan" subtitle="Terlaris, Laba, Loyal & Risiko Keuangan">
      {!canViewFinance ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Laporan Analitik Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & Analitik Usaha."
        />
      ) : (
        <div className="flex flex-col gap-[10px] lg:gap-4">
          {/* Header & Filter */}
          <section className="pond-card anim-panel-enter flex flex-col gap-2.5 bg-[#E6F4FB] p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="pond-h1 text-[#063A5E]">Laporan Analitik Item &amp; Pelanggan</h1>
                <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                  Item terlaris, paling menguntungkan, semua item (20/halaman), pelanggan loyal &amp;
                  pelanggan bermasalah keuangan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="analytics-export-pdf-btn"
                  disabled={exportingPdf || loading}
                  onClick={() => void handleExportPdf()}
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center gap-1.5 px-3.5 text-[12.5px] font-extrabold disabled:opacity-60"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 9V4h10v5M7 14h10v6H7v-6Z"
                    />
                  </svg>
                  <span>{exportingPdf ? 'Menyiapkan PDF A4...' : 'Cetak PDF (A4)'}</span>
                </button>
                <Link
                  to="/app/finance"
                  className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12px]"
                >
                  &larr; Pusat Keuangan
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:max-w-[320px]">
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearchSubmit()
                  }}
                  placeholder="Cari nama item / pelanggan..."
                  data-testid="analytics-search-input"
                  className="pond-input w-full"
                />
                <button
                  type="button"
                  onClick={handleSearchSubmit}
                  className="pond-btn-primary min-h-[40px] shrink-0 px-3 text-[12px] font-bold"
                >
                  Cari
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'all', label: 'Semua' },
                  { key: '30', label: '30 Hari' },
                  { key: '90', label: '90 Hari' },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setPage(1)
                      setDaysFilter(opt.key)
                    }}
                    className={`min-h-[36px] rounded-full px-3 text-[11.5px] font-extrabold transition ${
                      daysFilter === opt.key
                        ? 'bg-[#0A6EBD] text-white'
                        : 'border border-[var(--border)] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {(!isOnline || report?.is_cached_offline || pendingCount > 0 || syncing) && (
            <div
              data-testid="analytics-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Memperbarui analitik item & pelanggan...'
                    : !isOnline || report?.is_cached_offline
                      ? 'Mode Offline — menampilkan analitik tersimpan terakhir di HP'
                      : `${pendingCount} transaksi lokal menunggu sinkronisasi otomatis`}
                </p>
                {report?.cached_at && (
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Data lokal terakhir: {new Date(report.cached_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          {loading || !report ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-[10px] lg:grid-cols-2 lg:gap-4">
                <CardLoadingSkeleton variant="chart" label="Menyiapkan grafik item terlaris..." />
                <CardLoadingSkeleton variant="chart" label="Menyiapkan grafik item paling untung..." />
              </div>
              <div className="grid grid-cols-1 gap-[10px] lg:grid-cols-2 lg:gap-4">
                <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan peringkat pelanggan..." />
                <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan daftar semua item..." />
              </div>
            </div>
          ) : (
            <>
              {report.bucket_summary &&
                report.analytic_items_bucket &&
                report.return_items_bucket && (
                  <AnalyticAndReturnBucketsPanel
                    transactionFilter={transactionFilter}
                    onChangeTransactionFilter={(nextFilter) => {
                      setPage(1)
                      setTransactionFilter(nextFilter)
                    }}
                    summary={report.bucket_summary}
                    analyticBucket={report.analytic_items_bucket}
                    returnBucket={report.return_items_bucket}
                    canViewCost={report.can_view_cost}
                  />
                )}

              {/* Bagian 1 & 2: Item Terlaris & Item Paling Menguntungkan */}
              <div className="anim-stagger-group grid grid-cols-1 gap-[10px] lg:grid-cols-2 lg:gap-4">
                <section
                  data-testid="analytics-top-selling-section"
                  className="pond-card anim-stagger-item flex flex-col gap-2.5 p-3 lg:p-4"
                >
                  <HorizontalBarChartCard
                    title="1. Grafik Item Terlaris"
                    subtitle="Berdasarkan total unit/ekor terjual"
                    points={report.chart_series.top_selling}
                    valueKind="qty"
                    tone="pond"
                    testId="chart-top-selling"
                  />

                  <div className="flex flex-col divide-y divide-[var(--border-soft)]">
                    {report.top_selling_items.length === 0 ? (
                      <p className="py-3 text-center text-[12px] text-[#5B7A8C]">
                        Belum ada item terjual pada periode ini.
                      </p>
                    ) : (
                      report.top_selling_items.map((item, idx) => (
                        <div
                          key={item.item_key}
                          className="flex items-center justify-between gap-2 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-extrabold text-[#063A5E]">
                              #{idx + 1} {item.item_name}
                            </p>
                            <p className="text-[11px] text-[#5B7A8C]">
                              {item.source_type === 'catalog' ? 'Katalog' : 'Langsung POS'} &bull;{' '}
                              Omzet {formatRupiah(item.total_revenue)}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#E6F4FB] px-2.5 py-0.5 font-extrabold text-[#0A6EBD]">
                            {item.total_qty} terjual
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section
                  data-testid="analytics-most-profitable-section"
                  className="pond-card anim-stagger-item flex flex-col gap-2.5 p-3 lg:p-4"
                >
                  <HorizontalBarChartCard
                    title={
                      report.can_view_cost
                        ? '2. Grafik Item Paling Menguntungkan'
                        : '2. Grafik Omzet Item Tertinggi'
                    }
                    subtitle={
                      report.can_view_cost
                        ? 'Laba bersih (omzet dikurangi HPP tercatat)'
                        : 'Diurutkan dari omzet tertinggi (HPP disembunyikan)'
                    }
                    points={report.chart_series.most_profitable}
                    valueKind="currency"
                    tone="deep"
                    testId="chart-most-profitable"
                  />

                  <div className="flex flex-col divide-y divide-[var(--border-soft)]">
                    {report.most_profitable_items.length === 0 ? (
                      <p className="py-3 text-center text-[12px] text-[#5B7A8C]">
                        Belum ada data penjualan item pada periode ini.
                      </p>
                    ) : (
                      report.most_profitable_items.map((item, idx) => (
                        <div
                          key={item.item_key}
                          className="flex items-center justify-between gap-2 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-extrabold text-[#063A5E]">
                              #{idx + 1} {item.item_name}
                            </p>
                            <p className="text-[11px] text-[#5B7A8C]">
                              Terjual {item.total_qty} &bull; Omzet{' '}
                              {formatRupiah(item.total_revenue)}
                              {report.can_view_cost && item.cost_unavailable && ' • Fallback Omzet (Tanpa HPP)'}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-extrabold text-[#063A5E]">
                              {report.can_view_cost && item.total_profit !== null && item.total_profit !== undefined
                                ? formatRupiah(item.total_profit)
                                : formatRupiah(item.total_revenue)}
                            </p>
                            {report.can_view_cost &&
                              item.profit_margin_percent !== null &&
                              item.profit_margin_percent !== undefined && (
                                <p className="text-[10.5px] font-bold text-[#0A6EBD]">
                                  Margin {item.profit_margin_percent}%
                                </p>
                              )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>

              {/* Bagian 3: Semua Item dengan Paginasi 20 Item per Halaman */}
              <section
                data-testid="analytics-all-items-section"
                className="pond-card flex flex-col gap-3 p-3 lg:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
                      3. Semua Item Usaha (Maks 20 / Halaman)
                    </h2>
                    <p className="pond-meta text-[#5B7A8C]">
                      Menampilkan halaman {report.all_items_paginated.page} dari{' '}
                      {Math.max(1, report.all_items_paginated.total_pages)} (Total{' '}
                      {report.all_items_paginated.total_items} item).
                    </p>
                  </div>
                </div>

                <AllItemsSummaryChartCard summary={report.chart_series.all_items_summary} />

                {report.all_items_paginated.items.length === 0 ? (
                  <p className="py-4 text-center text-[12.5px] text-[#5B7A8C]">
                    Tidak ada item yang cocok dengan pencarian Anda.
                  </p>
                ) : (
                  <>
                    {/* Tampilan Kartu Rapat HP (< 768px) */}
                    <div className="flex flex-col divide-y divide-[var(--border-soft)] md:hidden">
                      {report.all_items_paginated.items.map((item) => (
                        <div key={item.item_key} className="flex flex-col gap-1 py-2 text-[12px]">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-extrabold text-[#063A5E]">{item.item_name}</span>
                            <span className="shrink-0 rounded-full bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                              {item.source_type === 'catalog' ? 'Katalog' : 'Langsung'}
                            </span>
                          </div>
                          <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[#5B7A8C]">
                            <span>
                              Terjual: <strong className="text-[#0B2A3F]">{item.total_qty}</strong>
                              {item.stock_qty !== null && item.stock_qty !== undefined
                                ? ` • Stok: ${item.stock_qty}`
                                : ''}
                            </span>
                            <span>
                              Omzet: <strong className="text-[#0A6EBD]">{formatRupiah(item.total_revenue)}</strong>
                              {report.can_view_cost && item.total_profit !== null && item.total_profit !== undefined && (
                                <> &bull; Laba: <strong className="text-[#063A5E]">{formatRupiah(item.total_profit)}</strong></>
                              )}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Tampilan Tabel Lega Tablet & PC (>= 768px) */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-left text-[12.5px]">
                        <thead>
                          <tr className="border-b border-[var(--border)] bg-[#EFF8FD] text-[11px] font-extrabold uppercase text-[#063A5E]">
                            <th className="px-3 py-2">Nama Item</th>
                            <th className="px-3 py-2">Sumber / Status</th>
                            <th className="px-3 py-2 text-right">Stok</th>
                            <th className="px-3 py-2 text-right">Terjual</th>
                            <th className="px-3 py-2 text-right">Omzet</th>
                            {report.can_view_cost && <th className="px-3 py-2 text-right">Keuntungan</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-soft)]">
                          {report.all_items_paginated.items.map((item) => (
                            <tr key={item.item_key} className="hover:bg-[#EFF8FD]/60">
                              <td className="px-3 py-2 font-bold text-[#063A5E]">
                                {item.item_name}
                                {item.sku && (
                                  <span className="ml-1.5 text-[10.5px] font-normal text-[#5B7A8C]">
                                    ({item.sku})
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[11.5px] text-[#5B7A8C]">
                                {item.source_type === 'catalog'
                                  ? `Katalog (${item.status_label})`
                                  : 'Penjualan Langsung'}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold">
                                {item.stock_qty !== null && item.stock_qty !== undefined
                                  ? item.stock_qty
                                  : '-'}
                              </td>
                              <td className="px-3 py-2 text-right font-extrabold text-[#0A6EBD]">
                                {item.total_qty}
                              </td>
                              <td className="px-3 py-2 text-right font-bold">
                                {formatRupiah(item.total_revenue)}
                              </td>
                              {report.can_view_cost && (
                                <td className="px-3 py-2 text-right font-extrabold text-[#063A5E]">
                                  {item.total_profit !== null && item.total_profit !== undefined
                                    ? formatRupiah(item.total_profit)
                                    : '-'}
                                  {item.cost_unavailable && (
                                    <span className="block text-[10px] font-normal text-[#B45309]">
                                      Tanpa HPP
                                    </span>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Kontrol Paginasi 20 Item per Halaman */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-2.5">
                      <span className="pond-meta font-semibold text-[#5B7A8C]">
                        Halaman {report.all_items_paginated.page} dari{' '}
                        {Math.max(1, report.all_items_paginated.total_pages)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={page <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          data-testid="analytics-prev-page"
                          className="pond-btn-secondary min-h-[38px] px-3 text-[12px] disabled:opacity-45"
                        >
                          &larr; Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={page >= report.all_items_paginated.total_pages}
                          onClick={() => setPage((p) => p + 1)}
                          data-testid="analytics-next-page"
                          className="pond-btn-primary min-h-[38px] px-3 text-[12px] disabled:opacity-45"
                        >
                          Berikutnya &rarr;
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>

              {/* Bagian 4 & 5: Pelanggan Loyal/Menguntungkan & Pelanggan Bermasalah Keuangan */}
              <div className="grid grid-cols-1 gap-[10px] lg:grid-cols-2 lg:gap-4">
                <section
                  data-testid="analytics-loyal-customers-section"
                  className="pond-card flex flex-col gap-2.5 p-3 lg:p-4"
                >
                  <HorizontalBarChartCard
                    title="4. Grafik Pelanggan Paling Loyal & Menguntungkan"
                    subtitle={
                      report.can_view_cost
                        ? 'Total keuntungan & frekuensi pembelian bersih'
                        : 'Total belanja & jumlah transaksi'
                    }
                    points={report.chart_series.loyal_customers}
                    valueKind="currency"
                    tone="pond"
                    testId="chart-loyal-customers"
                  />

                  <div className="flex flex-col divide-y divide-[var(--border-soft)]">
                    {report.top_loyal_profitable_customers.length === 0 ? (
                      <p className="py-3 text-center text-[12px] text-[#5B7A8C]">
                        Belum ada riwayat transaksi pelanggan pada periode ini.
                      </p>
                    ) : (
                      report.top_loyal_profitable_customers.map((cust, idx) => (
                        <div
                          key={`${cust.customer_name}-${idx}`}
                          className="flex items-center justify-between gap-2 py-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            {cust.customer_public_id ? (
                              <Link
                                to={`/app/customers/${cust.customer_public_id}`}
                                className="truncate font-extrabold text-[#0A6EBD] hover:underline"
                              >
                                #{idx + 1} {cust.customer_name}
                              </Link>
                            ) : (
                              <p className="truncate font-extrabold text-[#063A5E]">
                                #{idx + 1} {cust.customer_name}
                              </p>
                            )}
                            <p className="text-[11px] text-[#5B7A8C]">
                              {cust.orders_count} transaksi &bull; Belanja{' '}
                              {formatRupiah(cust.total_spent)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-extrabold text-[#063A5E]">
                              {report.can_view_cost && cust.total_profit !== null && cust.total_profit !== undefined
                                ? formatRupiah(cust.total_profit)
                                : formatRupiah(cust.total_spent)}
                            </p>
                            <span className="rounded-full bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                              {cust.credit_badge}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section
                  data-testid="analytics-worst-customers-section"
                  className="pond-card flex flex-col gap-2.5 border border-[#DC2626]/25 p-3 lg:p-4"
                >
                  <HorizontalBarChartCard
                    title="5. Grafik Pelanggan Terburuk (Laporan Keuangan)"
                    subtitle="Beban sisa piutang, jatuh tempo & tingkat KOL"
                    points={report.chart_series.worst_customers}
                    valueKind="currency"
                    tone="danger"
                    emptyMessage="Tidak ada pelanggan bermasalah atau menunggak piutang."
                    testId="chart-worst-customers"
                  />

                  <div className="flex flex-col divide-y divide-[var(--border-soft)]">
                    {report.worst_financial_customers.length === 0 ? (
                      <p className="py-3 text-center text-[12px] font-semibold text-[#0A6EBD]">
                        Semua pelanggan bebas tunggakan piutang saat ini.
                      </p>
                    ) : (
                      report.worst_financial_customers.map((cust, idx) => (
                        <div
                          key={`${cust.customer_name}-bad-${idx}`}
                          className="flex flex-col gap-1 py-2 text-[12px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            {cust.customer_public_id ? (
                              <Link
                                to={`/app/customers/${cust.customer_public_id}`}
                                className="truncate font-extrabold text-[#DC2626] hover:underline"
                              >
                                #{idx + 1} {cust.customer_name}
                              </Link>
                            ) : (
                              <p className="truncate font-extrabold text-[#DC2626]">
                                #{idx + 1} {cust.customer_name}
                              </p>
                            )}
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white ${
                                cust.max_overdue_days > 0 ? 'bg-[#DC2626]' : 'bg-[#D97706]'
                              }`}
                            >
                              {cust.credit_badge}
                            </span>
                          </div>
                          <p className="text-[11.5px] font-bold text-[#991B1B]">
                            Sisa Hutang: {formatRupiah(cust.total_debt)}
                            {cust.max_overdue_days > 0 ? ` • Telat ${cust.max_overdue_days} hari` : ''}
                          </p>
                          {cust.reason_summary && (
                            <p className="text-[11px] leading-snug text-[#5B7A8C]">
                              {cust.reason_summary}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
