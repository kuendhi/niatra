import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  downloadReportCsv,
  exportFinancialReportPdf,
  getBalanceSheet,
  getDatePresetRange,
  type BalanceSheetDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'

export function BalanceSheetPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')

  const [asOfDate, setAsOfDate] = useState(() => getDatePresetRange('today').endDate)
  const [data, setData] = useState<BalanceSheetDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getBalanceSheet({ as_of_date: asOfDate })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Neraca SAK.')
    } finally {
      setLoading(false)
    }
  }, [asOfDate, canView])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  async function handleExport() {
    setExporting(true)
    try {
      await downloadReportCsv('balance_sheet', { as_of_date: asOfDate })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh CSV.')
    } finally {
      setExporting(false)
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('balance_sheet', { as_of_date: asOfDate })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Neraca SAK PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Neraca Keuangan PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Neraca A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <AppShell title="Neraca SAK" subtitle="Aset, Kewajiban & Ekuitas">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Neraca Keuangan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Neraca Keuangan (Balance Sheet)"
            subtitle={`Acuan: ${data?.sak_standard || 'SAK EMKM / SAK Entitas Privat'} · Posisi Aset, Kewajiban & Ekuitas (Harta = Utang + Modal).`}
            dateMode="as_of"
            asOfDate={asOfDate}
            onAsOfDateChange={(val) => setAsOfDate(val)}
            onExportCsv={() => void handleExport()}
            exportingCsv={exporting}
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
            primaryAction={
              data && (
                <span
                  className={`pond-chip px-3 py-1.5 text-[11.5px] font-extrabold ${
                    data.is_balanced
                      ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                      : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                  }`}
                >
                  {data.is_balanced ? 'Neraca Seimbang' : 'Perlu Cek'}
                </span>
              )
            }
          />

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan Aset..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan Kewajiban..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan Ekuitas..." />
            </div>
          ) : (
            <>
              {/* Kartu Ringkasan Atas selaras dengan urutan rincian bawah */}
              <div className="anim-stagger-group grid grid-cols-1 gap-[6px] sm:grid-cols-3 lg:gap-4">
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Aset</p>
                  <p className="mt-0.5 text-[16px] font-extrabold text-[var(--blue-pond)] lg:text-[21px]">
                    {formatRupiah(data.total_assets)}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Kewajiban</p>
                  <p className="mt-0.5 text-[16px] font-extrabold text-[var(--blue-navy-text)] lg:text-[21px]">
                    {formatRupiah(data.total_liabilities)}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Ekuitas + Laba</p>
                  <p className="mt-0.5 text-[16px] font-extrabold text-[var(--blue-deep)] lg:text-[21px]">
                    {formatRupiah(data.total_equity)}
                  </p>
                </div>
              </div>

              <div className="anim-stagger-group grid grid-cols-1 gap-[6px] lg:grid-cols-3 lg:gap-4">
              {/* Aset */}
              <section className="pond-card anim-stagger-item flex flex-col justify-between p-2.5 lg:p-4">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">Aset (Harta)</h2>
                  <div className="mt-2 divide-y divide-[var(--border-soft)]">
                    {data.assets.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">
                            <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                            {line.account_name}
                          </p>
                          {line.items_summary && (
                            <p className="truncate text-[10.5px] font-semibold text-[#0A6EBD]">
                              Item: {line.items_summary}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-bold">{formatRupiah(line.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex justify-between rounded-[10px] bg-[var(--aqua-soft)] px-2.5 py-2 text-[13px] font-extrabold text-[var(--blue-deep)]">
                  <span>Total Aset</span>
                  <span>{formatRupiah(data.total_assets)}</span>
                </div>
              </section>

              {/* Kewajiban */}
              <section className="pond-card anim-stagger-item flex flex-col justify-between p-2.5 lg:p-4">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">Kewajiban (Utang &amp; Titipan)</h2>
                  <div className="mt-2 divide-y divide-[var(--border-soft)]">
                    {data.liabilities.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12px]">
                        <span className="min-w-0 truncate">
                          <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                          {line.account_name}
                        </span>
                        <span className="shrink-0 font-bold">{formatRupiah(line.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex justify-between rounded-[10px] bg-[var(--blue-water-bg-2)] px-2.5 py-2 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                  <span>Total Kewajiban</span>
                  <span>{formatRupiah(data.total_liabilities)}</span>
                </div>
              </section>

              {/* Ekuitas */}
              <section className="pond-card anim-stagger-item flex flex-col justify-between p-2.5 lg:p-4">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">Ekuitas (Modal &amp; Laba)</h2>
                  <div className="mt-2 divide-y divide-[var(--border-soft)]">
                    {data.equities.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12px]">
                        <span className="min-w-0 truncate">
                          <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                          {line.account_name}
                        </span>
                        <span className="shrink-0 font-bold">{formatRupiah(line.amount)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between gap-2 py-1.5 text-[12px]">
                      <span className="min-w-0 truncate font-semibold text-[var(--blue-pond)]">
                        Laba / Rugi Tahun Berjalan
                      </span>
                      <span className="shrink-0 font-bold text-[var(--blue-pond)]">
                        {formatRupiah(data.current_earnings)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-col gap-1">
                  <div className="flex justify-between rounded-[10px] bg-[var(--blue-water-bg-2)] px-2.5 py-1.5 text-[12.5px] font-extrabold">
                    <span>Total Ekuitas</span>
                    <span>{formatRupiah(data.total_equity)}</span>
                  </div>
                  <div className="flex justify-between rounded-[10px] bg-[var(--aqua-soft)] px-2.5 py-2 text-[13px] font-extrabold text-[var(--blue-deep)]">
                    <span>Kewajiban + Ekuitas</span>
                    <span>{formatRupiah(data.total_liabilities_and_equity)}</span>
                  </div>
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
