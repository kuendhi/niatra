import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { SakReconcileAction } from '../../components/finance/SakReconcileAction'
import {
  COA_FILTER_OPTIONS,
  downloadReportCsv,
  exportFinancialReportPdf,
  getDatePresetRange,
  getGeneralLedger,
  type GeneralLedgerDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah, stripItemsSummaryFromDescription } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

export function GeneralLedgerPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [accountCode, setAccountCode] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 25

  const [data, setData] = useState<GeneralLedgerDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getGeneralLedger({
        start_date: startDate,
        end_date: endDate,
        account_code: accountCode || undefined,
        page,
        page_size: pageSize,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Buku Besar.')
    } finally {
      setLoading(false)
    }
  }, [accountCode, canView, endDate, page, startDate])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  async function handleExport() {
    setExporting(true)
    try {
      await downloadReportCsv('general_ledger', {
        start_date: startDate,
        end_date: endDate,
        account_code: accountCode || undefined,
      })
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
      const mode = await exportFinancialReportPdf('general_ledger', {
        start_date: startDate,
        end_date: endDate,
        account_code: accountCode || undefined,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Buku Besar SAK PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Buku Besar Lengkap PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Buku Besar A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1

  return (
    <AppShell title="Buku Besar" subtitle="Jurnal Umum SAK">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Buku Besar Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Buku Besar & Jurnal Umum"
            subtitle="Acuan: SAK EMKM / SAK Entitas Privat · Catatan Debit & Kredit otomatis setiap transaksi."
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
              setPage(1)
            }}
            onExportCsv={() => void handleExport()}
            exportingCsv={exporting}
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
            primaryAction={<SakReconcileAction compact onReconciled={() => void loadReport()} />}
          />

          {/* Filter COA */}
          <div className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:px-4">
            <label htmlFor="coa-filter" className="pond-meta font-bold text-[var(--blue-deep)]">
              Filter Akun COA (Opsional):
            </label>
            <select
              id="coa-filter"
              value={accountCode}
              onChange={(e) => {
                setAccountCode(e.target.value)
                setPage(1)
              }}
              className="pond-input w-full px-2.5 sm:w-auto sm:min-w-[280px]"
            >
              <option value="">Semua Akun SAK</option>
              {COA_FILTER_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.name}
                </option>
              ))}
            </select>
          </div>

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="flex flex-col gap-[6px]">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan Buku Besar SAK..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan mutasi jurnal..." />
            </div>
          ) : data.items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Belum ada jurnal pada rentang tanggal ini.
            </div>
          ) : (
            <div className="flex flex-col gap-[6px] lg:gap-3">
              {data.items.map((entry, idx) => (
                <article
                  key={entry.public_id}
                  style={getStaggerStyle(idx)}
                  className="pond-card anim-stagger-card p-2.5 lg:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-soft)] pb-1.5">
                    <div className="min-w-0">
                      <span className="text-[12.5px] font-extrabold text-[var(--blue-deep)]">
                        {entry.entry_number}
                      </span>{' '}
                      <span className="pond-meta text-[var(--text-muted)]">
                        · {formatTanggalId(entry.entry_date)} · {entry.reference_type}
                      </span>
                      <p className="mt-0.5 text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                        {stripItemsSummaryFromDescription(entry.description, entry.items_summary)}
                      </p>
                      {entry.items_summary && (
                        <p
                          data-testid="gl-item-summary"
                          className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]"
                        >
                          Item: {entry.items_summary}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <AttachmentThumbnail
                        url={entry.attachment_url}
                        label={`Lampiran ${entry.entry_number}`}
                        onOpen={(url, title) => setPreviewImg({ url, title })}
                      />
                      <span className="pond-chip bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--blue-pond)]">
                        Seimbang {formatRupiah(entry.total_debit)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 overflow-x-auto" tabIndex={0} role="region" aria-label={`Baris jurnal ${entry.entry_number}`}>
                    <table className="w-full min-w-[300px] text-[11.5px]">
                      <thead>
                        <tr className="border-b border-[var(--border-soft)] text-[var(--text-muted)]">
                          <th className="py-1 pr-2 text-left font-bold">Akun</th>
                          <th className="px-2 py-1 text-right font-bold">Debit</th>
                          <th className="py-1 pl-2 text-right font-bold">Kredit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-soft)]">
                        {entry.lines.map((line, i) => (
                          <tr key={`${entry.public_id}-${i}`}>
                            <td className="py-1 pr-2">
                              <span className="font-bold text-[var(--blue-deep)]">
                                {line.account_code}
                              </span>{' '}
                              {line.account_name}
                            </td>
                            <td className="px-2 py-1 text-right font-bold whitespace-nowrap text-[var(--blue-navy-text)]">
                              {Number(line.debit) > 0 ? formatRupiah(line.debit) : '—'}
                            </td>
                            <td className="py-1 pl-2 text-right font-bold whitespace-nowrap text-[var(--blue-navy-text)]">
                              {Number(line.credit) > 0 ? formatRupiah(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))}

              {/* Pagination */}
              <div className="flex items-center justify-between rounded-[12px] border border-[var(--border)] bg-white p-2.5">
                <span className="pond-meta font-semibold text-[var(--text-muted)]">
                  Halaman {data.page} dari {totalPages} ({data.total} jurnal)
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="pond-btn-secondary min-h-[34px] px-3 text-[11.5px] disabled:opacity-45"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="pond-btn-secondary min-h-[34px] px-3 text-[11.5px] disabled:opacity-45"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </div>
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
