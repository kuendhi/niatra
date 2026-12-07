import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../../components/ImagePreviewLightbox'
import { RupiahInput } from '../../components/RupiahInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import {
  confirmTaxPayment,
  downloadReportCsv,
  exportFinancialReportPdf,
  getDatePresetRange,
  getTaxSummary,
  type CashPaymentMethod,
  type TaxRecordDto,
  type TaxSummaryDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { showNiatraToast, type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'
import { formatPaymentMethodLabel } from '../../utils/paymentMethods'

function getLocalTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatShortDate(raw?: string | null): string {
  return formatTanggalId(raw)
}

function paymentMethodLabel(method?: string | null): string {
  if (!method) return '-'
  return formatPaymentMethodLabel(method)
}

export function TaxReportPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('tax_report', 'view')
  const canPayTax = canAccess('tax_report', 'create_edit')
  const canExport = canAccess('finance_sak', 'view')

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [data, setData] = useState<TaxSummaryDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const [payingRecord, setPayingRecord] = useState<TaxRecordDto | null>(null)
  const [paidDate, setPaidDate] = useState(getLocalTodayIso)
  const [paidAmount, setPaidAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [paymentProofUrl, setPaymentProofUrl] = useState<string | null>(null)
  const [proofBusy, setProofBusy] = useState(false)
  const [submittingPay, setSubmittingPay] = useState(false)
  const [payErrorMsg, setPayErrorMsg] = useState('')
  const [paySuccessMsg, setPaySuccessMsg] = useState('')

  const [lightbox, setLightbox] = useState<{ open: boolean; url: string; title: string }>({
    open: false,
    url: '',
    title: '',
  })

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getTaxSummary({ start_date: startDate, end_date: endDate })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Laporan Pajak.')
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

  function openPayPanel(record: TaxRecordDto) {
    setPayingRecord(record)
    setPaidDate(getLocalTodayIso())
    const dueNum = Number(record.tax_due_amount || 0)
    setPaidAmount(dueNum > 0 ? String(Math.round(dueNum)) : '')
    setPaymentMethod('cash')
    setPaymentNotes('')
    setPaymentProofUrl(null)
    setPayErrorMsg('')
    setPaySuccessMsg('')
  }

  function closePayPanel() {
    setPayingRecord(null)
    setPayErrorMsg('')
  }

  async function handleConfirmPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!payingRecord || submittingPay || proofBusy) return

    const amountNum = Number(paidAmount || 0)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setPayErrorMsg('Nominal pembayaran pajak wajib lebih dari Rp 0.')
      return
    }

    setSubmittingPay(true)
    setPayErrorMsg('')
    try {
      const updated = await confirmTaxPayment(
        payingRecord.public_id,
        {
          paid_at: paidDate || getLocalTodayIso(),
          paid_amount: paidAmount,
          payment_method: paymentMethod,
          payment_notes: paymentNotes.trim() || undefined,
          payment_proof_url: paymentProofUrl,
        },
        payingRecord,
      )
      setPayingRecord(null)
      setPaySuccessMsg(
        updated.offline_queued
          ? `Konfirmasi pajak ${updated.tax_type} (${formatRupiah(updated.paid_amount)}) beserta bukti disimpan offline di HP & akan otomatis disinkronkan saat online.`
          : `Pembayaran pajak ${updated.tax_type} (${formatShortDate(updated.period_start)} s/d ${formatShortDate(updated.period_end)}) sebesar ${formatRupiah(updated.paid_amount)} berhasil disimpan & dijurnal.`,
      )
      await loadReport()
    } catch (err) {
      setPayErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan konfirmasi pembayaran pajak.',
      )
    } finally {
      setSubmittingPay(false)
    }
  }

  async function handleExport() {
    setExporting(true)
    try {
      await downloadReportCsv('tax_summary', { start_date: startDate, end_date: endDate })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh Rekap Pajak CSV.')
    } finally {
      setExporting(false)
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('tax_summary', {
        start_date: startDate,
        end_date: endDate,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Laporan Pajak PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Pajak PKP/UMKM PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Pajak A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  const activeRec = data?.active_record ?? null
  const historyList = data?.tax_history ?? []

  return (
    <AppShell title="Laporan Pajak" subtitle="PKP / Non-PKP UMKM">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Laporan Pajak Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Laporan Pajak PKP / UMKM."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Laporan Pajak Usaha"
            subtitle="Titipan Ongkir (Pass-Through) dipisahkan dari omzet kena pajak sesuai aturan PKP/UMKM."
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
            onExportCsv={canExport ? () => void handleExport() : undefined}
            exportingCsv={exporting}
            exportLabel="Unduh Rekap Pajak (CSV)"
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
          />

          {(!isOnline || data?.is_cached_offline || pendingCount > 0 || syncing) && (
            <div
              data-testid="tax-sync-banner"
              className="anim-panel-enter flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Menyinkronkan bukti bayar & ringkasan pajak...'
                    : !isOnline || data?.is_cached_offline
                      ? 'Mode Offline — menampilkan rekap pajak tersimpan di HP (konfirmasi bayar + bukti tetap bisa diantrekan)'
                      : `${pendingCount} antrean offline menunggu sinkronisasi otomatis`}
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
                className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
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

          {paySuccessMsg && (
            <div
              data-testid="tax-pay-success-banner"
              className="rounded-[12px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 py-2.5 text-[12px] font-semibold text-[#063A5E]"
            >
              {paySuccessMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:gap-3">
                <CardLoadingSkeleton variant="metric" label="Omzet Kena Pajak" />
                <CardLoadingSkeleton variant="metric" label="Estimasi Pajak" />
                <CardLoadingSkeleton variant="metric" label="Status Setoran" />
              </div>
              <CardLoadingSkeleton variant="detail" label="Menghitung ringkasan & kewajiban pajak..." />
            </div>
          ) : (
            <>
              {/* Peringatan Jatuh Tempo / Keterlambatan Pajak */}
              {activeRec && !activeRec.is_paid && activeRec.is_overdue && (
                <div
                  data-testid="tax-overdue-banner"
                  className="anim-panel-enter rounded-[12px] border border-[#DC2626]/40 bg-[#FEE2E2] px-3 py-2.5 text-[12px] text-[#991B1B]"
                >
                  <p className="font-extrabold text-[#DC2626]">
                    Pajak Periode Ini Lewat Jatuh Tempo ({activeRec.overdue_days} Hari)
                  </p>
                  <p className="mt-0.5 leading-snug">
                    Batas setor {activeRec.tax_type} jatuh pada{' '}
                    <span className="font-bold">{formatShortDate(activeRec.due_date)}</span>. Segera
                    lakukan pembayaran dan unggah bukti setor/NTPN untuk mencegah denda &amp; bunga
                    keterlambatan.
                  </p>
                </div>
              )}

              {activeRec &&
                !activeRec.is_paid &&
                !activeRec.is_overdue &&
                Number(activeRec.tax_due_amount || 0) > 0 && (
                  <div
                    data-testid="tax-unpaid-reminder-banner"
                    className="rounded-[12px] border border-[#D97706]/40 bg-[#FEF3C7] px-3 py-2.5 text-[12px] text-[#92400E]"
                  >
                    <p className="font-extrabold text-[#B45309]">
                      Kewajiban Pajak Periode Ini Belum Ditandai Dibayar
                    </p>
                    <p className="mt-0.5 leading-snug">
                      Estimasi kewajiban {activeRec.tax_type} sebesar{' '}
                      <span className="font-bold">{formatRupiah(activeRec.tax_due_amount)}</span>{' '}
                      jatuh tempo pada{' '}
                      <span className="font-bold">{formatShortDate(activeRec.due_date)}</span>.
                    </p>
                  </div>
                )}

              {/* Kartu Status Pajak Aktif */}
              <section className="pond-card flex flex-wrap items-center justify-between gap-2 bg-[var(--blue-water-bg-2)] p-3 lg:p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="pond-chip bg-[var(--blue-pond)] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                      {data.is_pkp ? `Mode PKP (PPN ${data.tax_percent}%)` : 'Mode Non-PKP / UMKM'}
                    </span>
                    {data.npwp_number && (
                      <span className="pond-meta font-bold text-[var(--blue-deep)]">
                        NPWP: {data.npwp_number}
                      </span>
                    )}
                  </div>
                  <p className="pond-meta mt-1 text-[var(--text-muted)]">
                    {data.tax_rule_note ||
                      (data.is_pkp
                        ? data.tax_enabled
                          ? `PPN Keluaran ${data.tax_percent}% diterapkan otomatis pada DPP (Penjualan + Packing).`
                          : 'Status PKP aktif, tetapi pungutan PPN kasir sedang dimatikan.'
                        : data.umkm_final_tax_enabled
                          ? `Estimasi PPh Final UMKM dihitung ${data.umkm_final_tax_percent}% dari omzet kena pajak.`
                          : 'Perhitungan PPh Final UMKM belum diaktifkan.')}
                  </p>
                </div>
                <Link
                  to="/app/settings/pos-tax"
                  className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px]"
                >
                  Ubah di Pengaturan
                </Link>
              </section>

              {/* Status Pembayaran & Bukti Bayar Periode Aktif */}
              {activeRec && (
                <section
                  data-testid="tax-active-status-card"
                  className="pond-card flex flex-col gap-2.5 border border-[#2EC5E6]/45 bg-white p-3 lg:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[14px] font-extrabold text-[#063A5E]">
                          Status Pembayaran Pajak Periode Ini ({activeRec.tax_type})
                        </h2>
                        {activeRec.is_paid ? (
                          <span
                            data-testid="tax-paid-badge"
                            className="inline-flex items-center rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[11px] font-extrabold text-white"
                          >
                            {activeRec.offline_queued ? 'Sudah Dibayar (Antrean Offline)' : 'Sudah Dibayar'}
                          </span>
                        ) : activeRec.is_overdue ? (
                          <span className="inline-flex items-center rounded-full bg-[#DC2626] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                            Terlambat ({activeRec.overdue_days} hr)
                          </span>
                        ) : (
                          <span
                            data-testid="tax-unpaid-badge"
                            className="inline-flex items-center rounded-full border border-[#D97706]/50 bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#B45309]"
                          >
                            Belum Dibayar
                          </span>
                        )}
                      </div>
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                        Periode: {formatShortDate(activeRec.period_start)} s/d{' '}
                        {formatShortDate(activeRec.period_end)} &bull; Jatuh Tempo:{' '}
                        <span className="font-bold text-[#063A5E]">
                          {formatShortDate(activeRec.due_date)}
                        </span>
                      </p>
                    </div>

                    {!activeRec.is_paid && canPayTax && (
                      <button
                        type="button"
                        data-testid="tax-mark-paid-btn"
                        onClick={() => openPayPanel(activeRec)}
                        className="pond-btn-primary inline-flex min-h-[40px] items-center px-3.5 text-[12.5px] font-extrabold"
                      >
                        Tandai Sudah Dibayar
                      </button>
                    )}
                  </div>

                  {activeRec.is_paid && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-3 py-2 text-[12px]">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-bold text-[#063A5E]">
                          Dibayar {formatRupiah(activeRec.paid_amount ?? activeRec.tax_due_amount)}{' '}
                          via {paymentMethodLabel(activeRec.payment_method)}
                        </span>
                        <span className="text-[11px] text-[#0B2A3F]/80">
                          Tanggal Bayar: {formatShortDate(activeRec.paid_at)}
                          {activeRec.payment_notes ? ` • Catatan/NTPN: ${activeRec.payment_notes}` : ''}
                        </span>
                      </div>
                      {activeRec.payment_proof_url && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-[#063A5E]">Bukti Bayar:</span>
                          <AttachmentThumbnail
                            url={activeRec.payment_proof_url}
                            label={`Bukti Pajak ${activeRec.period_key}`}
                            onOpen={(url, title) => setLightbox({ open: true, url, title })}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Panel Inline Konfirmasi Pembayaran & Bukti Bayar <= 200 KB */}
              {payingRecord && (
                <section
                  data-testid="tax-payment-form-section"
                  className="pond-card border-2 border-[#0A6EBD] bg-[#E6F4FB]/45 p-3 lg:p-4"
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-[14px] font-extrabold text-[#063A5E]">
                        Konfirmasi Pembayaran Pajak {payingRecord.tax_type}
                      </h3>
                      <p className="pond-meta text-[var(--text-muted)]">
                        Periode {formatShortDate(payingRecord.period_start)} s/d{' '}
                        {formatShortDate(payingRecord.period_end)} &bull; Tercatat di Jurnal Umum
                        SAK otomatis.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closePayPanel}
                      className="pond-btn-secondary min-h-[34px] px-2.5 text-[11.5px]"
                    >
                      Tutup
                    </button>
                  </div>

                  {payErrorMsg && (
                    <div className="mb-2 rounded-[10px] border border-[#DC2626]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
                      {payErrorMsg}
                    </div>
                  )}

                  <form onSubmit={(e) => void handleConfirmPayment(e)} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                        Tanggal Bayar
                      </label>
                      <input
                        type="date"
                        value={paidDate}
                        onChange={(e) => setPaidDate(e.target.value)}
                        required
                        data-testid="tax-paid-date-input"
                        className="pond-input w-full"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                        Nominal Dibayar (Rp)
                      </label>
                      <RupiahInput
                        value={paidAmount}
                        onChange={setPaidAmount}
                        placeholder="Contoh: 50000"
                        testId="tax-paid-amount-input"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                        Metode Pembayaran
                      </label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as CashPaymentMethod)}
                        data-testid="tax-payment-method-select"
                        className="pond-input w-full"
                      >
                        <option value="transfer">Transfer Bank / e-Billing</option>
                        <option value="qris">QRIS</option>
                        <option value="payment_gateway">Payment Gateway</option>
                        <option value="cash">Tunai</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="block text-[11.5px] font-bold text-[#063A5E]">
                        Catatan / Nomor NTPN (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={250}
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value.slice(0, 250))}
                        placeholder="Misal: NTPN / ID Billing / Bank"
                        data-testid="tax-payment-notes-input"
                        className="pond-input w-full"
                      />
                      <VoiceMicButton
                        value={paymentNotes}
                        onChange={(nextVal) => setPaymentNotes(nextVal.slice(0, 250))}
                        label="Dikte Catatan Pajak"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <TransactionImagePicker
                        compact
                        allowOfflineDataUrl
                        attachmentUrl={paymentProofUrl}
                        onChange={setPaymentProofUrl}
                        onProcessingChange={setProofBusy}
                        label="Bukti Pembayaran / Struk e-Billing (Maks 200 KB)"
                        testId="tax-proof-picker"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={submittingPay || proofBusy}
                        data-testid="tax-submit-pay-btn"
                        className="pond-btn-primary min-h-[42px] px-4 text-[13px] font-extrabold disabled:opacity-60"
                      >
                        {submittingPay
                          ? 'Menyimpan...'
                          : proofBusy
                            ? 'Memproses Foto...'
                            : 'Simpan Bukti Pembayaran'}
                      </button>
                      <button
                        type="button"
                        onClick={closePayPanel}
                        className="pond-btn-secondary min-h-[42px] px-3.5 text-[12.5px]"
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {/* Sorotan Pajak Utama */}
              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-4">
                <div className="pond-card p-3 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Total Omzet Kena Pajak (Penjualan, Packing &amp; Non-POS)
                  </p>
                  <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-deep)] lg:text-[24px]">
                    {formatRupiah(data.total_taxable_turnover)}
                  </p>
                </div>

                {data.is_pkp ? (
                  <div className="pond-card bg-[var(--aqua-soft)]/55 p-3 lg:p-4">
                    <p className="pond-meta font-bold text-[var(--blue-deep)]">
                      Total PPN Keluaran ({data.tax_percent}%)
                    </p>
                    <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-pond)] lg:text-[24px]">
                      {formatRupiah(data.total_ppn_keluaran)}
                    </p>
                  </div>
                ) : (
                  <div className="pond-card bg-[var(--aqua-soft)]/55 p-3 lg:p-4">
                    <p className="pond-meta font-bold text-[var(--blue-deep)]">
                      Estimasi PPh Final UMKM ({data.umkm_final_tax_percent}%)
                    </p>
                    <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-pond)] lg:text-[24px]">
                      {formatRupiah(data.estimated_umkm_final_tax)}
                    </p>
                  </div>
                )}
              </div>

              {/* Rincian Angka */}
              <section className="pond-card divide-y divide-[var(--border-soft)] p-2.5 lg:p-4">
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Jumlah Transaksi Penjualan</span>
                  <span className="font-extrabold text-[var(--blue-navy-text)]">
                    {data.total_transactions} Nota
                  </span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Penjualan Kotor Item</span>
                  <span className="font-bold">{formatRupiah(data.total_gross_sales)}</span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Total Diskon</span>
                  <span className="font-bold text-[var(--danger)]">
                    -{formatRupiah(data.total_discount)}
                  </span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Total Biaya Packing</span>
                  <span className="font-bold">{formatRupiah(data.total_packing_fee)}</span>
                </div>
                {Number(data.other_revenue_amount || 0) > 0 && (
                  <div className="flex justify-between py-2 text-[12.5px]">
                    <span className="font-semibold text-[var(--blue-pond)]">
                      Pendapatan Non-POS (Jasa / Komisi / Lainnya)
                    </span>
                    <span className="font-extrabold text-[var(--blue-pond)]">
                      {formatRupiah(data.other_revenue_amount || '0')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-2 text-[13px] font-extrabold text-[var(--blue-deep)]">
                  <span>Dasar Pengenaan Pajak (DPP)</span>
                  <span>{formatRupiah(data.total_taxable_turnover)}</span>
                </div>
                {Number(data.non_taxable_capital_inflow || 0) > 0 && (
                  <div className="flex justify-between py-2 text-[12.5px]">
                    <span className="text-[var(--text-muted)]">
                      Tambahan Modal Pemilik (3101 — Bukan Objek Pajak)
                    </span>
                    <span className="font-bold text-[var(--blue-deep)]">
                      {formatRupiah(data.non_taxable_capital_inflow || '0')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="font-semibold text-[var(--blue-pond)]">
                    Titipan Ongkir (Pass-Through — Tidak Kena Pajak)
                  </span>
                  <span className="font-extrabold text-[var(--blue-deep)]">
                    {formatRupiah(data.total_shipping_passthrough)}
                  </span>
                </div>
              </section>

              {/* Riwayat Kewajiban & Pembayaran Pajak */}
              {historyList.length > 0 && (
                <section
                  data-testid="tax-history-section"
                  className="pond-card flex flex-col gap-2 p-3 lg:p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[14px] font-extrabold text-[#063A5E]">
                      Riwayat Kewajiban &amp; Bukti Bayar Pajak
                    </h2>
                    <span className="pond-meta font-semibold text-[var(--text-muted)]">
                      {historyList.length} Periode
                    </span>
                  </div>

                  <div className="flex flex-col divide-y divide-[var(--border-soft)]">
                    {historyList.map((rec, idx) => (
                      <div
                        key={rec.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex flex-wrap items-center justify-between gap-2 py-2 text-[12px]"
                      >
                        <div className="flex flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-[#063A5E]">
                              {rec.tax_type} &bull; {formatShortDate(rec.period_start)} s/d{' '}
                              {formatShortDate(rec.period_end)}
                            </span>
                            {rec.is_paid ? (
                              <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                Sudah Dibayar
                              </span>
                            ) : rec.is_overdue ? (
                              <span className="rounded-full bg-[#DC2626] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                Terlambat {rec.overdue_days} hr
                              </span>
                            ) : (
                              <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold text-[#B45309]">
                                Belum Dibayar
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Jatuh tempo {formatShortDate(rec.due_date)} &bull; Kewajiban:{' '}
                            <span className="font-bold text-[#0B2A3F]">
                              {formatRupiah(rec.tax_due_amount)}
                            </span>
                            {rec.is_paid && rec.paid_at
                              ? ` • Dibayar ${formatRupiah(rec.paid_amount ?? rec.tax_due_amount)} (${formatShortDate(rec.paid_at)})`
                              : ''}
                          </span>
                          {rec.payment_notes && (
                            <span className="text-[11px] text-[#063A5E]">
                              Catatan/NTPN: {rec.payment_notes}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {rec.payment_proof_url && (
                            <AttachmentThumbnail
                              url={rec.payment_proof_url}
                              label={`Bukti ${rec.tax_type} ${rec.period_key}`}
                              onOpen={(url, title) => setLightbox({ open: true, url, title })}
                            />
                          )}
                          {!rec.is_paid && canPayTax && (
                            <button
                              type="button"
                              onClick={() => openPayPanel(rec)}
                              className="pond-btn-secondary min-h-[34px] px-2.5 text-[11.5px] font-bold text-[#0A6EBD]"
                            >
                              Tandai Dibayar
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Edukasi Kepatuhan & Konsekuensi Keterlambatan Pajak */}
              <section
                data-testid="tax-compliance-education"
                className="grid grid-cols-1 gap-[8px] lg:grid-cols-2 lg:gap-4"
              >
                <div className="pond-card border border-[#D97706]/40 bg-[#FEF3C7]/45 p-3 lg:p-4">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="rounded-full bg-[#D97706] px-2 py-0.5 text-[10px] font-extrabold text-white">
                      PERHATIAN
                    </span>
                    <h3 className="text-[13.5px] font-extrabold text-[#92400E]">
                      Konsekuensi Jika Telat Pembayaran Pajak
                    </h3>
                  </div>
                  <ul className="space-y-1.5 text-[12px] leading-snug text-[#0B2A3F]">
                    <li>
                      <span className="font-bold text-[#B45309]">
                        1. Sanksi Administrasi, Bunga &amp; Denda:
                      </span>{' '}
                      Keterlambatan penyetoran atau pelaporan SPT masa/tahunan dikenakan denda tetap
                      serta sanksi bunga per bulan sesuai aturan perpajakan yang memperbesar beban
                      usaha.
                    </li>
                    <li>
                      <span className="font-bold text-[#B45309]">
                        2. Surat Teguran hingga Penagihan Paksa:
                      </span>{' '}
                      Tunggakan yang dibiarkan berlarut dapat memicu penerbitan STP (Surat Tagihan
                      Pajak), Surat Teguran, hingga penagihan paksa/blokir rekening usaha.
                    </li>
                    <li>
                      <span className="font-bold text-[#B45309]">
                        3. Hambatan Administrasi &amp; Kredibilitas Usaha:
                      </span>{' '}
                      Menghambat pengajuan kredit bank/KUR, lelang resmi, pengurusan Surat
                      Keterangan Fiskal (SKF), maupun layanan administrasi PKP.
                    </li>
                    <li>
                      <span className="font-bold text-[#B45309]">
                        4. Beban Tunggakan Menumpuk:
                      </span>{' '}
                      Kewajiban pajak beberapa bulan yang tertunda akan menumpuk menjadi tagihan
                      besar sekaligus dan mengganggu arus kas farm ikan koi.
                    </li>
                  </ul>
                </div>

                <div className="pond-card border border-[#0A6EBD]/30 bg-[#E6F4FB]/70 p-3 lg:p-4">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                      MANFAAT
                    </span>
                    <h3 className="text-[13.5px] font-extrabold text-[#063A5E]">
                      Kenapa Pajak Harus Tetap Dibayar
                    </h3>
                  </div>
                  <ul className="space-y-1.5 text-[12px] leading-snug text-[#0B2A3F]">
                    <li>
                      <span className="font-bold text-[#0A6EBD]">
                        1. Kepatuhan Hukum &amp; Keberlangsungan Usaha:
                      </span>{' '}
                      Usaha farm/outlet berjalan tenang, legal, dan terlindungi dari risiko denda
                      maupun sengketa pemeriksaan di masa depan.
                    </li>
                    <li>
                      <span className="font-bold text-[#0A6EBD]">
                        2. Mendukung Pembangunan &amp; Infrastruktur Logistik:
                      </span>{' '}
                      Pajak membiayai jalan raya, akses pengiriman ikan antar-kota, jaringan listrik,
                      air, dan fasilitas umum yang menopang bisnis sehari-hari.
                    </li>
                    <li>
                      <span className="font-bold text-[#0A6EBD]">
                        3. Reputasi Usaha &amp; Kemudahan Pendanaan:
                      </span>{' '}
                      Riwayat bayar pajak &amp; arsip bukti NTPN yang rapi di Niatra membangun
                      kepercayaan bank, mitra B2B, dan investor saat usaha naik skala.
                    </li>
                  </ul>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      <ImagePreviewLightbox
        open={lightbox.open}
        imageUrl={lightbox.url}
        title={lightbox.title}
        onClose={() => setLightbox({ open: false, url: '', title: '' })}
      />
    </AppShell>
  )
}
