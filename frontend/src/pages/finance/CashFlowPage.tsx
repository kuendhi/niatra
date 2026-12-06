import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  getCashFlow,
  getDatePresetRange,
  type CashFlowDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'

export function CashFlowPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('finance_sak', 'view')

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [data, setData] = useState<CashFlowDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCashFlow({ start_date: startDate, end_date: endDate })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Arus Kas.')
    } finally {
      setLoading(false)
    }
  }, [canView, endDate, startDate])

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
            subtitle="Mutasi masuk & keluar pada Kas Tunai (1101) serta Bank / QRIS (1102)."
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
          />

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
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5 lg:gap-3">
                <CardLoadingSkeleton variant="metric" label="Kas Awal" />
                <CardLoadingSkeleton variant="metric" label="Kas Masuk" />
                <CardLoadingSkeleton variant="metric" label="Kas Keluar" />
                <CardLoadingSkeleton variant="metric" label="Arus Bersih" />
                <CardLoadingSkeleton variant="metric" label="Kas Akhir" className="col-span-2 lg:col-span-1" />
              </div>
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan mutasi Arus Kas..." />
            </div>
          ) : (
            <>
              {/* 4 Kartu Ringkasan + Saldo Akhir */}
              <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-5 lg:gap-3">
                <div className="pond-card p-2.5 lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Saldo Awal</p>
                  <p className="pond-price mt-0.5">{formatRupiah(data.opening_balance)}</p>
                </div>
                <div className="pond-card p-2.5 lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Kas Masuk</p>
                  <p className="mt-0.5 text-[13px] font-extrabold text-[var(--blue-pond)] lg:text-[15px]">
                    +{formatRupiah(data.total_cash_in)}
                  </p>
                </div>
                <div className="pond-card p-2.5 lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Kas Keluar</p>
                  <p className="mt-0.5 text-[13px] font-extrabold text-[var(--danger)] lg:text-[15px]">
                    -{formatRupiah(data.total_cash_out)}
                  </p>
                </div>
                <div className="pond-card p-2.5 lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Arus Kas Bersih</p>
                  <p className="pond-price mt-0.5">{formatRupiah(data.net_cash_flow)}</p>
                </div>
                <div className="pond-card col-span-2 bg-[var(--aqua-soft)]/55 p-2.5 lg:col-span-1 lg:p-3.5">
                  <p className="pond-meta font-bold text-[var(--blue-deep)]">Saldo Akhir</p>
                  <p className="mt-0.5 text-[15px] font-extrabold text-[var(--blue-deep)] lg:text-[16px]">
                    {formatRupiah(data.closing_balance)}
                  </p>
                </div>
              </div>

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
                                {mov.entry_date} · {mov.entry_number}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                              {mov.description}
                            </p>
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
