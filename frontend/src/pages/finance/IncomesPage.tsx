import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { BottomSheetModal } from '../../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { RupiahInput } from '../../components/RupiahInput'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  INCOME_CATEGORY_OPTIONS,
  deleteIncome,
  downloadReportCsv,
  exportFinancialReportPdf,
  getDatePresetRange,
  getFinanceCategories,
  getIncomes,
  updateIncome,
  type CashPaymentMethod,
  type OperationalIncomeDto,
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
  const [actionNotice, setActionNotice] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)
  const [expandedIncomeId, setExpandedIncomeId] = useState<string | null>(null)

  const [editingIncome, setEditingIncome] = useState<OperationalIncomeDto | null>(null)
  const [editCategory, setEditCategory] = useState('4103')
  const [editTitle, setEditTitle] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editPayer, setEditPayer] = useState('')
  const [editMethod, setEditMethod] = useState<CashPaymentMethod>('cash')
  const [editNotes, setEditNotes] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const [deletingIncome, setDeletingIncome] = useState<OperationalIncomeDto | null>(null)
  const [confirmDeleting, setConfirmDeleting] = useState(false)

  function openEditModal(inc: OperationalIncomeDto) {
    setErrorMsg('')
    setActionNotice('')
    setEditingIncome(inc)
    setEditCategory(inc.category_account_code || '4103')
    setEditTitle(inc.title || '')
    setEditAmount(String(inc.amount || '').replace(/\.00$/, ''))
    setEditDate(String(inc.income_date || '').slice(0, 10))
    setEditPayer(inc.payer_name || '')
    setEditMethod((inc.payment_method || 'cash') as CashPaymentMethod)
    setEditNotes(inc.notes || '')
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editingIncome || savingEdit) return
    const cleanTitle = editTitle.trim()
    const amtNum = Number(editAmount || 0)
    if (cleanTitle.length < 2) {
      setErrorMsg('Keterangan pemasukan minimal 2 huruf.')
      return
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setErrorMsg('Nominal pemasukan harus lebih dari Rp 0.')
      return
    }
    setSavingEdit(true)
    setErrorMsg('')
    try {
      await updateIncome(editingIncome.public_id, {
        income_date: editDate || undefined,
        category_account_code: editCategory,
        title: cleanTitle,
        payer_name: editPayer.trim() || null,
        amount: amtNum.toFixed(2),
        payment_method: editMethod,
        notes: editNotes.trim() || null,
      })
      setEditingIncome(null)
      setExpandedIncomeId(null)
      setActionNotice('Catatan pemasukan berhasil diubah dan pembukuan sudah disesuaikan.')
      showNiatraToast('Catatan pemasukan berhasil diubah.', 'info')
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah catatan pemasukan.')
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deletingIncome || confirmDeleting) return
    setConfirmDeleting(true)
    setErrorMsg('')
    try {
      const res = await deleteIncome(deletingIncome.public_id)
      setDeletingIncome(null)
      setExpandedIncomeId(null)
      setActionNotice(res.message || 'Catatan pemasukan berhasil dihapus.')
      showNiatraToast('Catatan pemasukan dihapus.', 'info')
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus catatan pemasukan.')
    } finally {
      setConfirmDeleting(false)
    }
  }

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

          {actionNotice && (
            <div
              role="status"
              data-testid="income-action-notice"
              className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#D9F0FB] px-3 py-2 text-[12.5px] font-semibold text-[#063A5E]"
            >
              {actionNotice}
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
                const isExpanded = expandedIncomeId === inc.public_id
                return (
                  <article
                    key={inc.public_id}
                    data-testid={`income-row-${inc.public_id}`}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex flex-col gap-2 p-[8px] lg:p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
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
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <p className="text-[14px] font-extrabold text-[var(--blue-pond)]">
                          +{formatRupiah(inc.amount)}
                        </p>
                        <AttachmentThumbnail
                          url={inc.attachment_url}
                          label={`Bukti ${inc.title}`}
                          onOpen={(url, title) => setPreviewImg({ url, title })}
                        />
                        {canCreate && (
                          <button
                            type="button"
                            data-testid={`income-toggle-actions-${inc.public_id}`}
                            onClick={() =>
                              setExpandedIncomeId((prev) =>
                                prev === inc.public_id ? null : inc.public_id,
                              )
                            }
                            className="inline-flex min-h-[36px] items-center rounded-[10px] border border-[#D6EBF7] bg-[#EFF8FD] px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                          >
                            {isExpanded ? 'Tutup' : 'Ubah / Hapus'}
                          </button>
                        )}
                      </div>
                    </div>

                    {canCreate && isExpanded && (
                      <div className="anim-panel-enter grid grid-cols-2 gap-2 border-t border-[#EAF4FA] pt-2">
                        <button
                          type="button"
                          data-testid={`income-edit-btn-${inc.public_id}`}
                          onClick={() => openEditModal(inc)}
                          className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                        >
                          Ubah Catatan
                        </button>
                        <button
                          type="button"
                          data-testid={`income-delete-btn-${inc.public_id}`}
                          onClick={() => {
                            setErrorMsg('')
                            setDeletingIncome(inc)
                          }}
                          className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 text-[12.5px] font-extrabold text-[#DC2626] hover:bg-[#FECACA]"
                        >
                          Hapus Catatan
                        </button>
                      </div>
                    )}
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

      <BottomSheetModal
        open={editingIncome !== null}
        title="Ubah Catatan Pemasukan"
        onClose={() => {
          if (!savingEdit) setEditingIncome(null)
        }}
      >
        {editingIncome && (
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                Jenis Pemasukan
              </label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                className="pond-input min-h-[44px] w-full px-3"
              >
                {filters.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                Keterangan Singkat
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={150}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                  Nominal (Rp)
                </label>
                <RupiahInput
                  value={editAmount}
                  onChange={setEditAmount}
                  inputClassName="pond-input min-h-[44px] w-full px-3 font-bold"
                  placeholder="100000"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                  Tanggal
                </label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                  Nama Sumber / Pembayar
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={editPayer}
                  onChange={(e) => setEditPayer(e.target.value)}
                  placeholder="Mis. Walk-in Customer / Pak Budi"
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                  Masuk Ke
                </label>
                <select
                  value={editMethod}
                  onChange={(e) => setEditMethod(e.target.value as CashPaymentMethod)}
                  className="pond-input min-h-[44px] w-full px-3"
                >
                  <option value="cash">Tunai / Kas</option>
                  <option value="transfer">Transfer Bank</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                Catatan Tambahan (Opsional)
              </label>
              <input
                type="text"
                maxLength={500}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="submit"
                disabled={savingEdit}
                data-testid="income-save-edit-btn"
                className="pond-btn-primary min-h-[48px] px-3 text-[13.5px] font-extrabold disabled:opacity-55"
              >
                {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingIncome(null)}
                className="min-h-[48px] rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 text-[13.5px] font-extrabold text-[#063A5E]"
              >
                Batal
              </button>
            </div>
          </form>
        )}
      </BottomSheetModal>

      <BottomSheetModal
        open={deletingIncome !== null}
        title="Hapus Catatan Pemasukan?"
        onClose={() => {
          if (!confirmDeleting) setDeletingIncome(null)
        }}
      >
        {deletingIncome && (
          <div className="space-y-3">
            <p className="text-[13.5px] leading-relaxed text-[#0B2A3F]">
              Yakin mau hapus catatan <strong>&ldquo;{deletingIncome.title}&rdquo;</strong> senilai{' '}
              <strong className="text-[#0A6EBD]">{formatRupiah(deletingIncome.amount)}</strong>? Data pembukuan juga akan disesuaikan otomatis.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={confirmDeleting}
                data-testid="income-confirm-delete-btn"
                onClick={() => void handleConfirmDelete()}
                className="min-h-[48px] rounded-[12px] bg-[#DC2626] px-3 text-[13.5px] font-extrabold text-white hover:bg-[#B91C1C] disabled:opacity-55"
              >
                {confirmDeleting ? 'Menghapus...' : 'Ya, Hapus Catatan'}
              </button>
              <button
                type="button"
                disabled={confirmDeleting}
                onClick={() => setDeletingIncome(null)}
                className="min-h-[48px] rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 text-[13.5px] font-extrabold text-[#063A5E]"
              >
                Batal
              </button>
            </div>
          </div>
        )}
      </BottomSheetModal>
    </AppShell>
  )
}
