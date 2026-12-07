import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  INCOME_CATEGORY_OPTIONS,
  downloadReportCsv,
  exportFinancialReportPdf,
  getDatePresetRange,
  getFinanceCategories,
  getIncomes,
  type OperationalIncomeListResponseDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

interface FilterOption {
  code: string
  shortLabel: string
}

const FALLBACK_FILTERS: FilterOption[] = INCOME_CATEGORY_OPTIONS.map((opt) => ({
  code: opt.code,
  shortLabel: opt.shortLabel,
}))

export function IncomesPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')
  const canCreate = canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [categoryFilter, setCategoryFilter] = useState('')
  const [filters, setFilters] = useState<FilterOption[]>(FALLBACK_FILTERS)
  const [data, setData] = useState<OperationalIncomeListResponseDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  useEffect(() => {
    if (!canView) return
    getFinanceCategories()
      .then((res) => {
        if (res.incomes.length > 0) {
          setFilters(res.incomes.map((c) => ({ code: c.code, shortLabel: c.name })))
        }
      })
      .catch(() => {
        // Fallback ke daftar lokal saat offline
      })
  }, [canView])

  const loadData = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getIncomes({
        start_date: startDate,
        end_date: endDate,
        category_account_code: categoryFilter || undefined,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar pemasukan.')
    } finally {
      setLoading(false)
    }
  }, [canView, categoryFilter, endDate, startDate])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function handleExportCsv() {
    setExporting(true)
    setErrorMsg('')
    try {
      await downloadReportCsv('incomes', {
        start_date: startDate,
        end_date: endDate,
        account_code: categoryFilter || undefined,
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh CSV Pemasukan.')
    } finally {
      setExporting(false)
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('incomes', {
        start_date: startDate,
        end_date: endDate,
        account_code: categoryFilter || undefined,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Laporan Pemasukan PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Pemasukan PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Pemasukan A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <AppShell title="Pemasukan Non-POS" subtitle="Jasa, Komisi & Pemasukan Non-POS">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Pemasukan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Pemasukan Usaha Non-POS"
            subtitle="Mencatat pemasukan manual Non-POS (4103–4109). Pelunasan kuitansi tercatat di menu Tagihan/Arus Kas, sedangkan modal 3101 dicatat ke Ekuitas."
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
            onExportCsv={() => void handleExportCsv()}
            exportingCsv={exporting}
            exportLabel="Unduh CSV"
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
            primaryAction={
              canCreate ? (
                <Link
                  to="/app/finance/incomes/new"
                  className="pond-btn-primary inline-flex min-h-[42px] items-center justify-center px-3.5 text-[12.5px]"
                >
                  + Catat Pemasukan
                </Link>
              ) : undefined
            }
          />

          {flashSuccess && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {flashSuccess}
            </div>
          )}

          {/* Ringkasan Total Pemasukan Periode Ini */}
          <section className="grid grid-cols-2 gap-[6px] lg:gap-4">
            <div className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">
                Total Pemasukan Periode Ini
              </p>
              <p className="mt-0.5 text-[16px] font-extrabold text-[var(--blue-pond)] lg:text-[22px]">
                {loading ? (
                  <span className="pond-shimmer mt-1 inline-block h-5 w-28 rounded-[6px]" aria-label="Menghitung pemasukan..." />
                ) : (
                  formatRupiah(data?.total_amount ?? '0')
                )}
              </p>
            </div>
            <div className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">
                Tambahan Modal (3101)
              </p>
              <p className="mt-0.5 text-[16px] font-extrabold text-[var(--blue-deep)] lg:text-[22px]">
                {loading ? (
                  <span className="pond-shimmer mt-1 inline-block h-5 w-28 rounded-[6px]" aria-label="Menghitung tambahan modal..." />
                ) : (
                  formatRupiah(data?.total_capital_amount ?? '0')
                )}
              </p>
            </div>
          </section>

          {/* Filter Kategori Rapat */}
          <div className="flex gap-[6px] overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('')}
              className={`pond-chip min-h-[34px] shrink-0 border px-3 text-[11px] font-bold ${
                categoryFilter === ''
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                  : 'border-[var(--border)] bg-white text-[var(--blue-deep)]'
              }`}
            >
              Semua
            </button>
            {filters.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setCategoryFilter(opt.code)}
                className={`pond-chip min-h-[34px] shrink-0 border px-3 text-[11px] font-bold ${
                  categoryFilter === opt.code
                    ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                    : 'border-[var(--border)] bg-white text-[var(--blue-deep)]'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan riwayat pemasukan..." />
          ) : data.items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Belum ada pemasukan non-POS tercatat pada rentang tanggal ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              {data.items.map((inc, idx) => {
                const isModal = inc.category_account_code === '3101'
                return (
                  <article
                    key={inc.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex items-start justify-between gap-2 p-[8px] lg:p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                            isModal
                              ? 'bg-[#063A5E] text-white'
                              : 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                          }`}
                        >
                          {isModal
                            ? '3101 Tambahan Modal'
                            : `${inc.category_account_code} ${inc.category_name || inc.category_account_name || ''}`}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[13px] font-bold text-[var(--blue-navy-text)]">
                        {inc.title}
                      </p>
                      {inc.payer_name && (
                        <p className="pond-meta truncate font-semibold text-[var(--blue-deep)]">
                          Sumber: {inc.payer_name}
                        </p>
                      )}
                      {inc.notes && (
                        <p className="pond-meta truncate text-[var(--text-muted)]">{inc.notes}</p>
                      )}
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                        {formatTanggalId(inc.income_date)} · {paymentMethodLabel(inc.payment_method)}
                      </p>
                    </div>
                    <p className="shrink-0 text-[14px] font-extrabold text-[var(--blue-pond)]">
                      +{formatRupiah(inc.amount)}
                    </p>
                    <AttachmentThumbnail
                      url={inc.attachment_url}
                      label={`Bukti ${inc.title}`}
                      onOpen={(url, title) => setPreviewImg({ url, title })}
                    />
                  </article>
                )
              })}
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
