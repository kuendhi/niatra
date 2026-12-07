import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  exportCashFlowPdf,
  getCashFlow,
  type CashFlowDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { showNiatraToast, type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatRentangTanggalId, formatTanggalId } from '../../utils/dateId'
import { formatRupiah, stripItemsSummaryFromDescription } from '../../utils/formatters'

export function CashFlowPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('finance_sak', 'view')

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [flowType, setFlowType] = useState<'all' | 'in' | 'out'>('all')
  const [accountCode, setAccountCode] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')

  const [data, setData] = useState<CashFlowDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  const isAllTime = !startDate && !endDate

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCashFlow({
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        all_time: isAllTime,
        flow_type: flowType !== 'all' ? flowType : undefined,
        account_code: accountCode || undefined,
        q: appliedSearch || undefined,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Arus Kas.')
    } finally {
      setLoading(false)
    }
  }, [accountCode, appliedSearch, canView, endDate, flowType, isAllTime, startDate])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  useEffect(() => {
    if (!canView) return
    const handleReload = () => void loadReport()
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
  }, [canView, loadReport])

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    setPdfNotice('')
    try {
      const mode = await exportCashFlowPdf({
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        all_time: isAllTime,
        flow_type: flowType !== 'all' ? flowType : undefined,
        account_code: accountCode || undefined,
        q: appliedSearch || undefined,
      })
      const msg =
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Laporan Arus Kas PDF (A4) telah dikirim ke Aplikasi Android untuk dibuka/disimpan.'
          : 'Laporan Arus Kas PDF ukuran A4 berstandar SAK siap dicetak/disimpan.'
      setPdfNotice(msg)
      showNiatraToast(msg, 'info')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Arus Kas A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  const closingNum = Number(data?.closing_balance || 0)
  const closingIsNegative = closingNum < 0
  const activePeriodLabel =
    data?.period_label ||
    (isAllTime ? 'Semua Data (Sepanjang Masa)' : formatRentangTanggalId(startDate, endDate))

  return (
    <AppShell title="Arus Kas" subtitle="Mutasi Kas & Bank">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Laporan Arus Kas Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Laporan Arus Kas (Cash Flow)"
            subtitle="Pantau posisi saldo kas tunai & bank/QRIS berstandar SAK; default semua data sepanjang masa."
            dateMode="range"
            allowAllTime
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
            primaryAction={
              <button
                type="button"
                data-testid="cashflow-export-pdf-btn"
                disabled={exportingPdf || loading}
                onClick={() => void handleExportPdf()}
                className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[13px] font-extrabold disabled:opacity-60"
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
            }
          />

          {/* Filter Tambahan: Jenis Arus, Akun, & Pencarian */}
          <section className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:px-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'Semua Arus' },
                  { key: 'in', label: 'Kas Masuk (+)' },
                  { key: 'out', label: 'Kas Keluar (-)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFlowType(opt.key)}
                  className={`anim-bounce-btn min-h-[38px] rounded-full px-3 text-[11.5px] font-extrabold ${
                    flowType === opt.key
                      ? 'bg-[#063A5E] text-white'
                      : 'border border-[var(--border)] bg-white text-[#0B2A3F] hover:bg-[#E6F4FB]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <select
                aria-label="Filter Akun Kas"
                value={accountCode}
                onChange={(e) => setAccountCode(e.target.value)}
                className="pond-input min-h-[38px] px-2.5 text-[12px] font-bold"
              >
                <option value="">Semua Akun (Kas &amp; Bank)</option>
                <option value="1101">1101 · Kas Tunai</option>
                <option value="1102">1102 · Bank / QRIS / Gateway</option>
              </select>
            </div>

            <div className="flex w-full items-center gap-1.5 sm:w-auto sm:min-w-[260px]">
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setAppliedSearch(searchInput.trim())
                }}
                placeholder="Cari keterangan, item, atau no. jurnal..."
                aria-label="Cari mutasi kas"
                className="pond-input min-h-[40px] flex-1 px-3 text-[12px]"
              />
              <button
                type="button"
                onClick={() => setAppliedSearch(searchInput.trim())}
                className="pond-btn-secondary min-h-[40px] px-3 text-[12px] font-bold"
              >
                Cari
              </button>
            </div>
          </section>

          {pdfNotice && (
            <div className="rounded-[12px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {pdfNotice}
            </div>
          )}

          {(!isOnline || data?.is_cached_offline || pendingCount > 0 || syncing) && (
            <div
              data-testid="cashflow-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Menyinkronkan mutasi kas & jurnal terbaru...'
                    : !isOnline || data?.is_cached_offline
                      ? 'Mode Offline — menampilkan Arus Kas tersimpan di HP'
                      : `${pendingCount} transaksi lokal menunggu sinkronisasi otomatis`}
                </p>
                {data?.cached_at && (
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Data lokal terakhir: {new Date(data.cached_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadReport()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="detail" rows={2} label="Menyiapkan Saldo Akhir Arus Kas..." />
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                <CardLoadingSkeleton variant="metric" label="Saldo Awal" />
                <CardLoadingSkeleton variant="metric" label="Kas Masuk" />
                <CardLoadingSkeleton variant="metric" label="Kas Keluar" />
                <CardLoadingSkeleton variant="metric" label="Arus Bersih" />
              </div>
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan mutasi Arus Kas..." />
            </div>
          ) : (
            <>
              {/* Kartu Hero Saldo Akhir Lebih Mencolok (HP & PC) */}
              <section
                data-testid="cashflow-closing-balance-hero"
                className={`rounded-[18px] border-2 p-4 shadow-[var(--shadow-card)] lg:p-5 ${
                  closingIsNegative
                    ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
                    : 'border-[#2EC5E6] bg-gradient-to-br from-[#063A5E] to-[#0A6EBD] text-white'
                }`}
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${
                          closingIsNegative
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-[#2EC5E6] text-[#063A5E]'
                        }`}
                      >
                        SALDO AKHIR KAS &amp; BANK
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          closingIsNegative
                            ? 'bg-white/80 text-[#991B1B]'
                            : 'bg-white/15 text-[#E6F4FB]'
                        }`}
                      >
                        {activePeriodLabel}
                      </span>
                    </div>
                    <p
                      data-testid="cashflow-closing-balance-value"
                      className="mt-2 text-[28px] font-extrabold leading-none tracking-tight tabular-nums sm:text-[34px]"
                    >
                      {formatRupiah(data.closing_balance)}
                    </p>
                    <p
                      className={`mt-1 text-[12px] font-semibold ${
                        closingIsNegative ? 'text-[#991B1B]' : 'text-[#CBEAFB]'
                      }`}
                    >
                      {closingIsNegative
                        ? 'Perhatian: Saldo kas tercatat minus — cek pengeluaran atau mutasi belum masuk.'
                        : `Posisi kas & bank bersih terverifikasi dari ${data.movements.length} mutasi.`}
                    </p>
                  </div>

                  {/* Ringkasan Singkat Saldo Awal, Masuk, Keluar & Arus Bersih */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:min-w-[440px]">
                    <div
                      className={`rounded-[12px] px-3 py-2 ${
                        closingIsNegative ? 'bg-white/80' : 'bg-white/12'
                      }`}
                    >
                      <p className="text-[10.5px] font-bold opacity-85">Saldo Awal</p>
                      <p className="mt-0.5 text-[13.5px] font-extrabold tabular-nums">
                        {formatRupiah(data.opening_balance)}
                      </p>
                    </div>
                    <div
                      className={`rounded-[12px] px-3 py-2 ${
                        closingIsNegative ? 'bg-white/80' : 'bg-white/12'
                      }`}
                    >
                      <p className="text-[10.5px] font-bold opacity-85">Total Kas Masuk</p>
                      <p
                        className={`mt-0.5 text-[13.5px] font-extrabold tabular-nums ${
                          closingIsNegative ? 'text-[#0A6EBD]' : 'text-[#8EE7FA]'
                        }`}
                      >
                        +{formatRupiah(data.total_cash_in)}
                      </p>
                    </div>
                    <div
                      className={`rounded-[12px] px-3 py-2 ${
                        closingIsNegative ? 'bg-white/80' : 'bg-white/12'
                      }`}
                    >
                      <p className="text-[10.5px] font-bold opacity-85">Total Kas Keluar</p>
                      <p
                        className={`mt-0.5 text-[13.5px] font-extrabold tabular-nums ${
                          closingIsNegative ? 'text-[#DC2626]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        -{formatRupiah(data.total_cash_out)}
                      </p>
                    </div>
                    <div
                      className={`rounded-[12px] px-3 py-2 ${
                        closingIsNegative ? 'bg-white/80' : 'bg-white/12'
                      }`}
                    >
                      <p className="text-[10.5px] font-bold opacity-85">Arus Bersih</p>
                      <p className="mt-0.5 text-[13.5px] font-extrabold tabular-nums">
                        {formatRupiah(data.net_cash_flow)}
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* Ringkasan Kelompok Aktivitas Standar SAK */}
              {data.sak_activities && (
                <section className="pond-card p-2.5 lg:p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                    <h2 className="pond-h2 text-[#063A5E]">Ringkasan Aktivitas (Standar SAK)</h2>
                    <span className="pond-meta font-semibold text-[var(--text-muted)]">
                      Operasi &bull; Investasi &bull; Pendanaan
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-3 lg:gap-3">
                    <div className="rounded-[12px] border border-[var(--border-soft)] bg-[#F5FBFE] p-2.5">
                      <p className="pond-meta font-bold text-[#063A5E]">A. Aktivitas Operasi</p>
                      <p className="mt-0.5 text-[14.5px] font-extrabold text-[#0A6EBD]">
                        {formatRupiah(data.sak_activities.operating_net)}
                      </p>
                      <p className="pond-meta text-[var(--text-muted)]">
                        Masuk {formatRupiah(data.sak_activities.operating_in)} &bull; Keluar{' '}
                        {formatRupiah(data.sak_activities.operating_out)}
                      </p>
                    </div>
                    <div className="rounded-[12px] border border-[var(--border-soft)] bg-[#F5FBFE] p-2.5">
                      <p className="pond-meta font-bold text-[#063A5E]">B. Aktivitas Investasi</p>
                      <p className="mt-0.5 text-[14.5px] font-extrabold text-[#063A5E]">
                        {formatRupiah(data.sak_activities.investing_net)}
                      </p>
                      <p className="pond-meta text-[var(--text-muted)]">
                        Masuk {formatRupiah(data.sak_activities.investing_in)} &bull; Keluar{' '}
                        {formatRupiah(data.sak_activities.investing_out)}
                      </p>
                    </div>
                    <div className="rounded-[12px] border border-[var(--border-soft)] bg-[#F5FBFE] p-2.5">
                      <p className="pond-meta font-bold text-[#063A5E]">C. Aktivitas Pendanaan</p>
                      <p className="mt-0.5 text-[14.5px] font-extrabold text-[#063A5E]">
                        {formatRupiah(data.sak_activities.financing_net)}
                      </p>
                      <p className="pond-meta text-[var(--text-muted)]">
                        Masuk {formatRupiah(data.sak_activities.financing_in)} &bull; Keluar{' '}
                        {formatRupiah(data.sak_activities.financing_out)}
                      </p>
                    </div>
                  </div>
                  {data.reconciliation_note && (
                    <p
                      data-testid="cashflow-reconciliation-note"
                      className="mt-2 rounded-[10px] border border-[var(--border)] bg-[#E6F4FB] px-3 py-2 text-[11.5px] font-medium leading-snug text-[#063A5E]"
                    >
                      {data.reconciliation_note}
                    </p>
                  )}
                </section>
              )}

              {/* Pemisahan 1101 Kas vs 1102 Bank / QRIS */}
              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-4">
                {data.accounts.map((acc) => (
                  <section key={acc.account_code} className="pond-card p-2.5 lg:p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="pond-h2 text-[var(--blue-deep)]">
                        {acc.account_code} · {acc.account_name}
                      </h2>
                      <span className="pond-price">{formatRupiah(acc.closing_balance)}</span>
                    </div>
                    <div className="mt-1.5 flex justify-between text-[11.5px] text-[var(--text-muted)]">
                      <span>Awal: {formatRupiah(acc.opening_balance)}</span>
                      <span className="font-semibold text-[var(--blue-pond)]">
                        +{formatRupiah(acc.cash_in)}
                      </span>
                      <span className="font-semibold text-[var(--danger)]">
                        -{formatRupiah(acc.cash_out)}
                      </span>
                    </div>
                  </section>
                ))}
              </div>

              {/* Daftar Mutasi Kronologis */}
              <section className="pond-card p-2.5 lg:p-4">
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  Mutasi Kronologis ({data.movements.length})
                </h2>
                {data.movements.length === 0 ? (
                  <p className="pond-body py-4 text-center text-[var(--text-muted)]">
                    Belum ada mutasi kas/bank pada rentang tanggal ini.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {data.movements.map((mov, idx) => {
                      const isIn = Number(mov.cash_in) > 0
                      return (
                        <div
                          key={`${mov.entry_number}-${mov.account_code}-${idx}`}
                          className="flex items-start justify-between gap-2 rounded-[10px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] px-2.5 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="pond-chip bg-white px-2 py-0.5 text-[10px] font-bold text-[var(--blue-deep)]">
                                {mov.account_code} {mov.account_name}
                              </span>
                              <span className="pond-meta text-[var(--text-muted)]">
                                {formatTanggalId(mov.entry_date)} · {mov.entry_number}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                              {stripItemsSummaryFromDescription(mov.description, mov.items_summary)}
                            </p>
                            {mov.items_summary && (
                              <p
                                data-testid="cashflow-item-summary"
                                className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]"
                              >
                                Item: {mov.items_summary}
                              </p>
                            )}
                            {mov.memo && (
                              <p className="pond-meta truncate text-[var(--text-muted)]">
                                {mov.memo}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <AttachmentThumbnail
                              url={mov.attachment_url}
                              label={`Lampiran ${mov.entry_number}`}
                              onOpen={(url, title) => setPreviewImg({ url, title })}
                            />
                            <p
                              className={`shrink-0 text-[13.5px] font-extrabold ${
                                isIn ? 'text-[var(--blue-pond)]' : 'text-[var(--danger)]'
                              }`}
                            >
                              {isIn ? `+${formatRupiah(mov.cash_in)}` : `-${formatRupiah(mov.cash_out)}`}
                            </p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      <ImagePreviewLightbox
        open={previewImg !== null}
        imageUrl={previewImg?.url || ''}
        title={previewImg?.title}
        onClose={() => setPreviewImg(null)}
      />
    </AppShell>
  )
}
