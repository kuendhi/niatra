import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AiRecapItemDto } from '../services/aiRecapService'
import { useAuth } from '../stores/authStore'
import { buildAiRecapA4PdfBlob } from '../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../utils/androidBridge'
import { buildQrSvgModel } from '../utils/barcodeQrSvg'
import { formatTanggalId, formatTanggalJamId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import {
  getBrandInitials,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
} from '../utils/media'
import { A4FormalSignatureBlock } from './A4FormalSignatureBlock'

interface AiRecapA4PrintProps {
  open: boolean
  recap: AiRecapItemDto | null
  onClose: () => void
}

function formatDateLongId(raw?: string | null): string {
  return formatTanggalId(raw)
}

function formatDateTimeId(raw?: string | null): string {
  return formatTanggalJamId(raw)
}

export function AiRecapA4Print({ open, recap, onClose }: AiRecapA4PrintProps) {
  const { user } = useAuth()
  const [savingPdf, setSavingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setPdfNotice('')
    setLogoBroken(false)
  }, [open, recap?.public_id, recap?.vendor_info?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    if (!open || !recap) return undefined
    document.body.classList.add('niatra-ai-recap-a4-active')
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.classList.remove('niatra-ai-recap-a4-active')
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, recap, onClose])

  const qrModel = useMemo(() => {
    if (!recap) return null
    return buildQrSvgModel(`AI-RECAP:${recap.public_id}`)
  }, [recap])

  if (!open || !recap || typeof document === 'undefined') return null

  const vendorName =
    recap.vendor_info?.name || user?.tenant?.name || 'Niatra Farm / Outlet'
  const vendorAddress =
    recap.vendor_info?.address ||
    'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorCity = recap.vendor_info?.city || ''
  const vendorPhone =
    recap.vendor_info?.phone_wa || user?.phone || '-'
  const vendorEmail = recap.vendor_info?.email || user?.email || ''
  const logoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: recap.vendor_info?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })

  const isSpending = recap.recap_type === 'spending_expansion'
  const docTitle = isSpending
    ? 'LAPORAN ANALISA BELANJA AMAN & EKSPANSI BISNIS (AI)'
    : 'LAPORAN REKAPITULASI KEGIATAN HARIAN (AI)'
  const spending = recap.spending_meta ?? null

  return createPortal(
    <div
      id="niatra-ai-recap-a4-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Cetak A4 ${docTitle}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 14mm;
          }
          body.niatra-ai-recap-a4-active > *:not(#niatra-ai-recap-a4-portal) {
            display: none !important;
          }
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-portal {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
            visibility: visible !important;
          }
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-toolbar {
            display: none !important;
          }
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-scrollwrap {
            padding: 0 !important;
            overflow: visible !important;
            display: block !important;
            visibility: visible !important;
          }
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-sheet,
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-sheet * {
            visibility: visible !important;
          }
          body.niatra-ai-recap-a4-active #niatra-ai-recap-a4-sheet {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Toolbar Aksi Pratinjau Cetak */}
      <div
        id="niatra-ai-recap-a4-toolbar"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white shadow-md sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Pratinjau Cetak Resmi Kertas A4 &bull; Ber-Kop {vendorName}
          </p>
          <p className="truncate text-[11px] text-[#BEE6FA]">
            {docTitle} &bull; Urutan ke-{recap.run_sequence} ({recap.recap_date})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingPdf}
            data-testid="ai-recap-a4-print-trigger"
            onClick={async () => {
              if (!recap || savingPdf) return
              setSavingPdf(true)
              setPdfNotice('Menyiapkan file PDF rekap AI A4...')
              try {
                const blob = await buildAiRecapA4PdfBlob(
                  recap,
                  vendorName,
                  user?.branch_logo_url || user?.tenant?.logo_url,
                  resolveEffectiveSigner({
                    docSigner: recap.signer_info,
                    user,
                    fallbackName: vendorName,
                  }),
                )
                const safeDate = (recap.recap_date || 'rekap').replace(/[^a-zA-Z0-9_-]+/g, '_')
                const res = await savePdfDocumentWithFeedback(
                  blob,
                  `Rekap_AI_${safeDate}_${recap.run_sequence}_A4.pdf`,
                )
                setPdfNotice(res.message)
              } catch (err) {
                setPdfNotice(
                  err instanceof Error ? err.message : 'Gagal menyimpan file PDF A4.',
                )
              } finally {
                setSavingPdf(false)
              }
            }}
            className="min-h-[44px] rounded-[10px] bg-white px-4 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-60"
          >
            {savingPdf ? 'Menyimpan PDF...' : 'Simpan PDF (A4)'}
          </button>
          {!isRunningInsideNiatraApp() && (
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] rounded-[10px] border border-white/35 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25"
            >
              Cetak Kertas A4
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-[10px] border border-white/35 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25"
          >
            Tutup
          </button>
        </div>
      </div>

      {pdfNotice && (
        <div
          role="status"
          onClick={(e) => e.stopPropagation()}
          className="border-b border-[#2EC5E6]/40 bg-[#EFF8FD] px-4 py-2 text-center text-[12px] font-bold text-[#063A5E]"
        >
          {pdfNotice}
        </div>
      )}

      {/* Lembar Kertas A4 */}
      <div
        id="niatra-ai-recap-a4-scrollwrap"
        className="flex-1 overflow-y-auto px-2 py-4 sm:px-6 sm:py-6"
        onClick={onClose}
      >
        <article
          id="niatra-ai-recap-a4-sheet"
          data-testid="ai-recap-a4-sheet"
          onClick={(e) => e.stopPropagation()}
          className="mx-auto w-full max-w-[210mm] rounded-[12px] border border-[#D6EBF7] bg-white p-5 text-[#0B2A3F] shadow-xl sm:p-9"
        >
          {/* KOP SURAT RESMI VENDOR / OUTLET */}
          <header
            data-testid="ai-recap-a4-letterhead"
            className="flex items-start justify-between gap-4 border-b-[3px] border-[#063A5E] pb-3.5"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              {logoSrc && !logoBroken ? (
                <img
                  src={logoSrc}
                  alt={vendorName}
                  onError={() => setLogoBroken(true)}
                  className="h-[58px] w-[58px] shrink-0 rounded-[10px] border border-[#D6EBF7] bg-white p-1 object-contain"
                />
              ) : (
                <div className="flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-[10px] bg-[#063A5E] text-[20px] font-extrabold text-white">
                  {getBrandInitials(vendorName)}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-[18px] font-extrabold uppercase tracking-wide text-[#063A5E] sm:text-[20px]">
                  {vendorName}
                </h1>
                <p className="mt-0.5 text-[11.5px] leading-snug text-[#0B2A3F]">
                  {vendorAddress}
                  {vendorCity ? `, ${vendorCity}` : ''}
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#5B7A8C]">
                  Kontak / WA: {vendorPhone}
                  {vendorEmail ? ` • Email: ${vendorEmail}` : ''}
                </p>
              </div>
            </div>

            {qrModel && (
              <div className="flex shrink-0 flex-col items-center">
                <svg
                  viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                  className="h-[54px] w-[54px] border border-[#D6EBF7] bg-white p-0.5"
                  aria-label="QR Verifikasi Dokumen"
                >
                  <rect x="0" y="0" width={qrModel.size} height={qrModel.size} fill="#ffffff" />
                  <path d={qrModel.pathData} fill="#063A5E" />
                </svg>
                <span className="mt-0.5 text-[8.5px] font-bold text-[#5B7A8C]">
                  ID: {recap.public_id.slice(0, 8).toUpperCase()}
                </span>
              </div>
            )}
          </header>

          {/* Identitas Dokumen Analisa */}
          <section className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#D6EBF7] bg-[#EFF8FD] px-3.5 py-2.5">
            <div>
              <span className="inline-block rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                {docTitle}
              </span>
              <p className="mt-1 text-[12px] font-bold text-[#063A5E]">
                Tanggal Periode Analisa: {formatDateLongId(recap.recap_date)} &bull; Generate ke-
                {recap.run_sequence}
              </p>
            </div>
            <div className="text-right text-[11px] text-[#5B7A8C]">
              <p>Provider: {(recap.provider_used || 'AI').toUpperCase()}</p>
              <p>Waktu Buat: {formatDateTimeId(recap.created_at)}</p>
            </div>
          </section>

          {recap.summary_text && (
            <section className="mt-3 rounded-[8px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 py-2.5">
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                Ringkasan Eksekutif
              </p>
              <p className="mt-0.5 text-[12.5px] font-bold leading-relaxed text-[#063A5E]">
                {recap.summary_text}
              </p>
            </section>
          )}

          {/* Ringkasan Snapshot Angka Acuan DB */}
          <section className="mt-3.5">
            <h2 className="mb-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
              Fakta Snapshot Keuangan Acuan
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-[8px] border border-[#D6EBF7] px-2.5 py-2">
                <p className="text-[10px] font-semibold text-[#5B7A8C]">Transaksi Hari Ini</p>
                <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                  {String(recap.snapshot_json.transaksi_hari_ini ?? 0)} Nota (
                  {formatRupiah(String(recap.snapshot_json.total_transaksi_hari_ini || '0'))})
                </p>
              </div>
              <div className="rounded-[8px] border border-[#D6EBF7] px-2.5 py-2">
                <p className="text-[10px] font-semibold text-[#5B7A8C]">Pemasukan Cash Hari Ini</p>
                <p className="text-[12.5px] font-extrabold text-[#0A6EBD]">
                  {formatRupiah(String(recap.snapshot_json.pemasukan_cash_hari_ini || '0'))}
                </p>
              </div>
              <div className="rounded-[8px] border border-[#D6EBF7] px-2.5 py-2">
                <p className="text-[10px] font-semibold text-[#5B7A8C]">Piutang Aktif</p>
                <p className="text-[12.5px] font-extrabold text-[#B45309]">
                  {formatRupiah(String(recap.snapshot_json.piutang_aktif_total || '0'))}
                </p>
              </div>
              <div className="rounded-[8px] border border-[#D6EBF7] px-2.5 py-2">
                <p className="text-[10px] font-semibold text-[#5B7A8C]">Tanggungan / Bulan</p>
                <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                  {formatRupiah(String(recap.snapshot_json.tanggungan_bulanan_tetap || '0'))}
                </p>
              </div>
            </div>
          </section>

          {/* Detail Khusus Analisa Belanja Aman & Ekspansi */}
          {spending && (
            <section className="mt-4 rounded-[10px] border-2 border-[#0A6EBD] bg-[#EFF8FD] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6EBF7] pb-2">
                <div>
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                    Rekomendasi Belanja Maksimal Dana Aman
                  </p>
                  <p className="text-[20px] font-extrabold text-[#063A5E]">
                    {formatRupiah(spending.max_safe_spend_amount)}
                  </p>
                </div>
                <span className="rounded-full bg-[#063A5E] px-3 py-1 text-[11px] font-extrabold text-white">
                  {spending.stance_label}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-[12px]">
                <div>
                  <p className="font-extrabold text-[#063A5E]">Dasar Hitungan &amp; Alasan:</p>
                  <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                    {spending.max_safe_spend_reason}
                  </p>
                </div>
                <div>
                  <p className="font-extrabold text-[#063A5E]">Sikap Keputusan Belanja:</p>
                  <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                    {spending.spend_decision_stance}
                  </p>
                </div>
                <div>
                  <p className="font-extrabold text-[#0A6EBD]">Strategi Belanja Aman (Jaga Portofolio):</p>
                  <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                    {spending.safe_shopping_strategy}
                  </p>
                </div>
                <div>
                  <p className="font-extrabold text-[#063A5E]">Analisa Peluang Ekspansi Bisnis:</p>
                  <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                    {spending.expansion_analysis}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* 4 Bagian Insight Terstruktur */}
          <section className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-[12px]">
            <div className="rounded-[8px] border border-[#D6EBF7] p-3">
              <p className="text-[11px] font-extrabold uppercase text-[#0A6EBD]">
                1. Penjualan &amp; Transaksi
              </p>
              <p className="mt-1 leading-relaxed text-[#0B2A3F]">
                {recap.insights_json.sales_insight}
              </p>
            </div>
            <div className="rounded-[8px] border border-[#D6EBF7] p-3">
              <p className="text-[11px] font-extrabold uppercase text-[#0A6EBD]">
                2. Pemasukan, Kas &amp; Pengeluaran
              </p>
              <p className="mt-1 leading-relaxed text-[#0B2A3F]">
                {recap.insights_json.cashflow_insight}
              </p>
            </div>
            <div className="rounded-[8px] border border-[#F59E0B]/40 bg-[#FEF3C7]/30 p-3">
              <p className="text-[11px] font-extrabold uppercase text-[#B45309]">
                3. Piutang &amp; Jatuh Tempo
              </p>
              <p className="mt-1 leading-relaxed text-[#0B2A3F]">
                {recap.insights_json.receivables_insight}
              </p>
            </div>
            <div className="rounded-[8px] border border-[#063A5E]/30 bg-[#E6F4FB]/55 p-3">
              <p className="text-[11px] font-extrabold uppercase text-[#063A5E]">
                4. Saran Praktis untuk Petani / Owner
              </p>
              <p className="mt-1 leading-relaxed text-[#063A5E]">
                {recap.insights_json.farmer_advice}
              </p>
            </div>
          </section>

          {/* Footer Tanda Tangan / Pengesahan */}
          <footer className="mt-7 flex flex-wrap items-end justify-between gap-6 border-t border-[#D6EBF7] pt-4 text-[11.5px] text-[#0B2A3F] break-inside-avoid">
            <div className="max-w-[360px]">
              <p className="font-semibold text-[#5B7A8C]">Catatan Dokumen:</p>
              <p className="mt-1 text-[10.5px] text-[#5B7A8C]">
                Disusun dari data pembukuan faktual {vendorName} pada Niatra ERP. Seluruh nominal dihitung dengan presisi akuntansi.
              </p>
            </div>
            <A4FormalSignatureBlock
              className="!mt-0"
              signer={resolveEffectiveSigner({
                docSigner: recap.signer_info,
                user,
                fallbackName: vendorName,
              })}
              docMeta={{
                docType: 'ai_recap',
                docNumber: `AI-${recap.public_id.slice(0, 8).toUpperCase()}`,
                docPublicId: recap.public_id,
                docDate: recap.recap_date,
              }}
              city={vendorCity}
              dateLabel={formatDateLongId(recap.recap_date)}
              vendorName={vendorName}
            />
          </footer>
        </article>
      </div>
    </div>,
    document.body,
  )
}
