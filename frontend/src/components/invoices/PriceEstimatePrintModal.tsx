import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  buildEstimateThermalReceiptPayload,
  buildEstimateWhatsappUrl,
  type PriceEstimateDto,
} from '../../services/invoiceService'
import { triggerReceiptPrint, type PosBootstrapReceiptSettings } from '../../services/posService'
import { useAuth } from '../../stores/authStore'
import { buildPriceEstimateA4PdfBlob } from '../../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import {
  NIATRA_FALLBACK_LOGO_SRC,
  getBrandInitials,
  preloadImageAsDataUrl,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
} from '../../utils/media'
import { A4FormalSignatureBlock } from '../A4FormalSignatureBlock'
import { terbilangRupiah } from '../../utils/terbilang'

export type EstimatePrintMode = 'a4' | 'thermal'

interface PriceEstimatePrintModalProps {
  open: boolean
  mode: EstimatePrintMode
  estimate: PriceEstimateDto | null
  settings: PosBootstrapReceiptSettings | null
  fallbackFarmName: string
  canConvert?: boolean
  onClose: () => void
  onModeChange?: (mode: EstimatePrintMode) => void
  onConvertToInvoice?: (estimate: PriceEstimateDto) => void
  onThermalNotice?: (msg: string) => void
}

export function PriceEstimatePrintModal({
  open,
  mode,
  estimate,
  settings,
  fallbackFarmName,
  canConvert = false,
  onClose,
  onModeChange,
  onConvertToInvoice,
  onThermalNotice,
}: PriceEstimatePrintModalProps) {
  const { user } = useAuth()
  const [modalNotice, setModalNotice] = useState('')
  const [savingPdf, setSavingPdf] = useState(false)
  const [logoBroken, setLogoBroken] = useState(false)
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null)
  const [qrPngDataUrl, setQrPngDataUrl] = useState<string | null>(null)

  const a4LogoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: settings?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })

  useEffect(() => {
    setModalNotice('')
    setLogoBroken(false)
  }, [open, estimate?.public_id, mode, settings?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    let active = true
    if (!open || !a4LogoSrc) {
      setLogoDataUrl(null)
      return () => {
        active = false
      }
    }
    void preloadImageAsDataUrl(a4LogoSrc).then((dataUrl) => {
      if (active) setLogoDataUrl(dataUrl)
    })
    return () => {
      active = false
    }
  }, [open, a4LogoSrc])

  useEffect(() => {
    let active = true
    const qrText = (estimate?.estimate_no || '').trim()
    if (!open || !qrText) {
      setQrPngDataUrl(null)
      return () => {
        active = false
      }
    }
    void QRCode.toDataURL(qrText, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 150,
      color: { dark: '#0B2A3F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrPngDataUrl(url)
      })
      .catch(() => {
        if (active) setQrPngDataUrl(null)
      })
    return () => {
      active = false
    }
  }, [open, estimate?.estimate_no])

  useEffect(() => {
    if (!open || !estimate) return undefined
    document.body.classList.add('niatra-a4-receipt-active')
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.classList.remove('niatra-a4-receipt-active')
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, estimate, onClose])

  if (!open || !estimate || typeof document === 'undefined') return null

  const vendorName = settings?.farm_name || fallbackFarmName || 'Usaha Niatra'
  const vendorAddress =
    settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = settings?.store_whatsapp || '-'
  const resolvedDisplayLogoSrc = logoDataUrl || a4LogoSrc || NIATRA_FALLBACK_LOGO_SRC
  const logoSrc = settings?.receipt_show_logo === false ? '' : resolvedDisplayLogoSrc
  const recipientName = (estimate.recipient_name || '').trim() || 'Calon Pembeli / Umum'
  const paperWidthMm = settings?.receipt_paper_size === '80mm' ? '80mm' : '58mm'
  const whatsappUrl = buildEstimateWhatsappUrl(
    estimate,
    vendorName,
    settings?.store_whatsapp ?? null,
  )

  function handleThermalPrintClick() {
    if (!estimate) return
    const payload = buildEstimateThermalReceiptPayload(estimate, settings, fallbackFarmName)
    const via = triggerReceiptPrint(payload, (res) => {
      const msg = res.success
        ? `Perkiraan Harga dicetak ke ${res.printerName || 'Printer Thermal'}.`
        : res.message
      setModalNotice(msg)
      onThermalNotice?.(msg)
    })
    if (via === 'android') {
      const sendingMsg = 'Mengirim data Perkiraan Harga ke printer Bluetooth...'
      setModalNotice(sendingMsg)
      onThermalNotice?.(sendingMsg)
    }
  }

  return createPortal(
    <div
      id="niatra-a4-receipt-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Perkiraan Harga ${estimate.estimate_no}`}
      className="fixed inset-0 z-[70] flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: ${mode === 'thermal' ? `${paperWidthMm} auto` : 'A4 portrait'};
            margin: ${mode === 'thermal' ? '3mm' : '12mm'};
          }
          body.niatra-a4-receipt-active > *:not(#niatra-a4-receipt-portal) {
            display: none !important;
          }
          body.niatra-a4-receipt-active #niatra-a4-receipt-portal {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.niatra-a4-receipt-active .no-print {
            display: none !important;
          }
          body.niatra-a4-receipt-active .niatra-invoice-sheet-wrap {
            overflow: visible !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          body.niatra-a4-receipt-active .niatra-invoice-a4-sheet {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            width: ${mode === 'thermal' ? paperWidthMm : '100%'} !important;
            max-width: ${mode === 'thermal' ? paperWidthMm : 'none'} !important;
            margin: 0 !important;
            padding: 0 !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Bar Kontrol Atas */}
      <div
        className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white lg:px-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Perkiraan Harga (Bukan Bukti Bayar) &bull; {estimate.estimate_no}
          </p>
          <p className="truncate text-[11px] text-[#CBEAFB]">
            {recipientName} &bull; {formatRupiah(estimate.total_amount)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onModeChange && (
            <div className="flex rounded-[10px] bg-white/10 p-0.5">
              <button
                type="button"
                onClick={() => onModeChange('a4')}
                className={`anim-bounce-btn min-h-[40px] rounded-[8px] px-3 text-[12px] font-bold ${
                  mode === 'a4' ? 'bg-white text-[#063A5E]' : 'text-white hover:bg-white/10'
                }`}
              >
                Format A4
              </button>
              <button
                type="button"
                onClick={() => onModeChange('thermal')}
                className={`anim-bounce-btn min-h-[40px] rounded-[8px] px-3 text-[12px] font-bold ${
                  mode === 'thermal' ? 'bg-white text-[#063A5E]' : 'text-white hover:bg-white/10'
                }`}
              >
                Thermal {paperWidthMm}
              </button>
            </div>
          )}

          {canConvert && estimate.status !== 'converted' && onConvertToInvoice && (
            <button
              type="button"
              onClick={() => onConvertToInvoice(estimate)}
              data-testid="estimate-modal-convert-btn"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#2EC5E6] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-white"
            >
              Lanjut Jadi Kuitansi &rarr;
            </button>
          )}

          {mode === 'a4' ? (
            <>
              <button
                type="button"
                disabled={savingPdf}
                onClick={async () => {
                  if (!estimate || savingPdf) return
                  setSavingPdf(true)
                  setModalNotice('Menyiapkan file PDF perkiraan harga A4...')
                  try {
                    const blob = await buildPriceEstimateA4PdfBlob(estimate, {
                      settings,
                      fallbackFarmName,
                      logoUrl: resolvedDisplayLogoSrc,
                      signer: resolveEffectiveSigner({
                        docSigner: estimate.signer_info,
                        user,
                        fallbackName: fallbackFarmName,
                      }),
                    })
                    const safeNo = (estimate.estimate_no || 'perkiraan').replace(
                      /[^a-zA-Z0-9_-]+/g,
                      '_',
                    )
                    const res = await savePdfDocumentWithFeedback(
                      blob,
                      `Perkiraan_Harga_${safeNo}_A4.pdf`,
                    )
                    setModalNotice(res.message)
                    onThermalNotice?.(res.message)
                  } catch (err) {
                    setModalNotice(
                      err instanceof Error ? err.message : 'Gagal menyimpan file PDF A4.',
                    )
                  } finally {
                    setSavingPdf(false)
                  }
                }}
                data-testid="estimate-a4-print-btn"
                className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#2EC5E6] hover:text-[#063A5E] disabled:opacity-60"
              >
                {savingPdf ? 'Menyimpan PDF...' : 'Simpan PDF (A4)'}
              </button>
              {!isRunningInsideNiatraApp() && (
                <button
                  type="button"
                  onClick={async () => {
                    if (a4LogoSrc && !logoDataUrl) {
                      const readyUrl = await preloadImageAsDataUrl(a4LogoSrc)
                      if (readyUrl) setLogoDataUrl(readyUrl)
                    }
                    window.print()
                  }}
                  className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/30 bg-white/15 px-3.5 text-[12.5px] font-bold text-white hover:bg-white/25"
                >
                  Cetak Langsung
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={handleThermalPrintClick}
              data-testid="estimate-thermal-print-btn"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#2EC5E6] hover:text-[#063A5E]"
            >
              Cetak Thermal
            </button>
          )}

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="estimate-modal-wa-btn"
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
          >
            Kirim WA
          </a>

          <button
            type="button"
            onClick={onClose}
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/30 bg-white/10 px-4 text-[13px] font-bold text-white hover:bg-white/20"
          >
            Tutup
          </button>
        </div>
      </div>

      {modalNotice && (
        <div
          role="status"
          onClick={(e) => e.stopPropagation()}
          className="no-print border-b border-[#2EC5E6]/40 bg-[#EFF8FD] px-4 py-2 text-center text-[12px] font-bold text-[#063A5E]"
        >
          {modalNotice}
        </div>
      )}

      {/* Konten Dokumen */}
      <div
        className="niatra-invoice-sheet-wrap flex-1 overflow-y-auto px-2 py-4 lg:px-6 lg:py-6"
        onClick={(e) => e.stopPropagation()}
      >
        {mode === 'thermal' ? (
          <article
            className="niatra-invoice-a4-sheet mx-auto rounded-[10px] border border-[#D6EBF7] bg-white p-3.5 font-mono text-[11px] leading-snug text-[#0B2A3F] shadow-xl"
            style={{ maxWidth: settings?.receipt_paper_size === '80mm' ? '340px' : '270px' }}
          >
            <div className="border-b border-dashed border-[#5B7A8C] pb-2 text-center">
              {logoSrc && !logoBroken && (
                <img
                  src={logoSrc}
                  alt={vendorName}
                  onError={() => setLogoBroken(true)}
                  className="mx-auto mb-1.5 h-10 w-10 rounded-[8px] border border-[#D6EBF7] bg-white p-0.5 object-contain"
                />
              )}
              <p className="text-[13px] font-extrabold uppercase">{vendorName}</p>
              {settings?.farm_address && <p className="text-[10px]">{settings.farm_address}</p>}
              {settings?.receipt_show_whatsapp !== false && settings?.store_whatsapp && (
                <p className="text-[10px]">WA: {settings.store_whatsapp}</p>
              )}
              <p className="mt-1 rounded-[4px] border border-[#063A5E] px-1 py-0.5 text-[10px] font-extrabold">
                PERKIRAAN HARGA (BUKAN BUKTI BAYAR)
              </p>
            </div>

            <div className="my-2 space-y-0.5 border-b border-dashed border-[#5B7A8C] pb-2">
              <p>No: {estimate.estimate_no}</p>
              <p>Tgl: {formatTanggalId(estimate.estimate_date)}</p>
              <p>Untuk: {recipientName}</p>
              {estimate.recipient_whatsapp && <p>WA: {estimate.recipient_whatsapp}</p>}
              {estimate.valid_until && <p>Berlaku s/d: {formatTanggalId(estimate.valid_until)}</p>}
            </div>

            <div className="space-y-1.5 border-b border-dashed border-[#5B7A8C] pb-2">
              {estimate.items.map((it) => (
                <div key={it.id}>
                  <p className="font-bold">{it.item_name}</p>
                  {it.item_notes && (
                    <p className="text-[10px] italic text-[#5B7A8C]">Ket: {it.item_notes}</p>
                  )}
                  <div className="flex justify-between tabular-nums">
                    <span>
                      {Number(it.qty)} {it.unit} x {formatRupiah(it.unit_price)}
                    </span>
                    <span className="font-bold">{formatRupiah(it.subtotal)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="my-2 space-y-1 tabular-nums">
              <div className="flex justify-between font-extrabold">
                <span>TOTAL PERKIRAAN</span>
                <span>{formatRupiah(estimate.total_amount)}</span>
              </div>
              <p className="pt-1 text-center text-[10px] font-bold">
                * Hanya penawaran / estimasi harga. Bukan bukti pembayaran sah &amp; belum masuk pembukuan.
              </p>
            </div>

            {estimate.notes && (
              <p className="border-t border-dashed border-[#5B7A8C] pt-1.5 text-[10px]">
                Catatan: {estimate.notes}
              </p>
            )}
          </article>
        ) : (
          <article
            data-testid="estimate-a4-sheet"
            className="niatra-invoice-a4-sheet mx-auto flex w-full max-w-[794px] flex-col gap-5 rounded-[12px] border border-[#0A6EBD]/30 bg-white p-6 text-[#0B2A3F] shadow-xl sm:p-8"
          >
            {/* Header Perkiraan Harga */}
            <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0A6EBD] pb-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                {resolvedDisplayLogoSrc && !logoBroken ? (
                  <img
                    src={resolvedDisplayLogoSrc}
                    alt={vendorName}
                    onError={() => setLogoBroken(true)}
                    className="h-14 w-14 shrink-0 rounded-[8px] border border-[#063A5E]/25 bg-white p-1 object-contain"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[#0A6EBD]/30 bg-[#063A5E] text-[18px] font-extrabold text-white">
                    {getBrandInitials(vendorName)}
                  </div>
                )}
                <div className="min-w-0">
                  <span
                    data-testid="estimate-a4-badge"
                    className="inline-block rounded-[6px] border border-[#2EC5E6] bg-[#E6F4FB] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#063A5E]"
                  >
                    PERKIRAAN HARGA (BUKAN BUKTI BAYAR)
                  </span>
                  <h1 className="mt-1.5 text-[20px] font-extrabold leading-tight text-[#0B2A3F]">
                    {vendorName}
                  </h1>
                  <p className="mt-0.5 text-[12px] leading-snug text-[#486581]">{vendorAddress}</p>
                  <p className="mt-0.5 text-[12px] font-semibold text-[#0A6EBD]">
                    Telp / WA: {vendorPhone}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3 rounded-[10px] border border-[#2EC5E6] bg-[#EFF8FD] p-3 text-right">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#486581]">
                    No. Perkiraan Harga
                  </p>
                  <p
                    data-testid="estimate-a4-no"
                    className="font-mono text-[14px] font-extrabold text-[#063A5E]"
                  >
                    {estimate.estimate_no}
                  </p>
                <p className="mt-0.5 text-[11px] text-[#486581]">
                  Tanggal: {formatTanggalId(estimate.estimate_date)}
                </p>
                {estimate.valid_until && (
                  <p className="mt-0.5 text-[11px] font-bold text-[#0A6EBD]">
                    Berlaku s/d: {formatTanggalId(estimate.valid_until)}
                  </p>
                )}
                </div>
                {qrPngDataUrl && (
                  <div className="flex flex-col items-center rounded-[6px] border border-[#0B2A3F]/20 bg-white p-1">
                    <img
                      src={qrPngDataUrl}
                      alt={`QR Code Perkiraan ${estimate.estimate_no}`}
                      className="h-[64px] w-[64px] object-contain"
                    />
                  </div>
                )}
              </div>
            </header>

            {/* Disclaimer Non-SAK Non-Transaksi */}
            <div className="rounded-[10px] border border-[#2EC5E6] bg-[#EFF8FD] px-4 py-2.5 text-[12px] font-semibold text-[#063A5E]">
              <strong>Perhatian:</strong> Dokumen ini hanya merupakan{' '}
              <strong>Perkiraan Harga / Penawaran Sementara</strong> untuk klien.{' '}
              <strong>BUKAN bukti pembayaran</strong>, belum dicatat sebagai pendapatan/piutang SAK, dan belum memotong stok.
            </div>

            {/* Metadata Penerima */}
            <section className="grid grid-cols-1 gap-3 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 sm:grid-cols-2">
              <div className="space-y-1 text-[12px]">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Ditujukan Kepada
                </p>
                <p className="text-[14.5px] font-extrabold text-[#0B2A3F]">{recipientName}</p>
                <p className="text-[#334E68]">
                  Telp / WA:{' '}
                  <strong className="text-[#0B2A3F]">{estimate.recipient_whatsapp || '-'}</strong>
                </p>
              </div>
              <div className="space-y-1 text-[12px] sm:text-right">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Status Dokumen
                </p>
                <p className="font-bold text-[#0A6EBD]">
                  {estimate.status === 'converted' && estimate.converted_invoice_no
                    ? `Sudah Dilanjutkan ke Kuitansi ${estimate.converted_invoice_no}`
                    : 'Penawaran / Estimasi Harga (Belum Jadi Transaksi)'}
                </p>
              </div>
            </section>

            {/* Tabel Rincian Item */}
            <section className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-y-2 border-[#0A6EBD] bg-[#EFF8FD] text-[11px] font-extrabold uppercase text-[#063A5E]">
                    <th className="w-10 px-2.5 py-2 text-center">No</th>
                    <th className="px-2.5 py-2">Rincian Item / Jasa</th>
                    <th className="w-24 px-2.5 py-2 text-center">Qty</th>
                    <th className="w-32 px-2.5 py-2 text-right">Harga Satuan</th>
                    <th className="w-36 px-2.5 py-2 text-right">Perkiraan Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EDF5]">
                  {estimate.items.map((item, idx) => (
                    <tr key={item.id || idx}>
                      <td className="px-2.5 py-2 text-center font-semibold text-[#486581] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-2.5 py-2 font-bold text-[#0B2A3F]">
                        <span>{item.item_name}</span>
                        {item.item_notes && (
                          <p className="mt-0.5 text-[10.5px] font-normal text-[#5B7A8C]">
                            Ket: {item.item_notes}
                          </p>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-center font-semibold tabular-nums">
                        {Number(item.qty)} {item.unit}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatRupiah(item.unit_price)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-[#0B2A3F] tabular-nums">
                        {formatRupiah(item.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Ringkasan Total & Catatan */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_280px]">
              <div className="flex flex-col justify-between gap-2 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 text-[12px]">
                <div>
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                    Terbilang Perkiraan Harga
                  </p>
                  <p className="mt-1 font-bold italic text-[#0B2A3F]">
                    &ldquo;{terbilangRupiah(estimate.total_amount)}&rdquo;
                  </p>
                </div>
                {estimate.notes && (
                  <div className="border-t border-dashed border-[#BCD8EA] pt-2">
                    <p className="text-[10.5px] font-bold uppercase text-[#486581]">Catatan</p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[11.5px] text-[#0B2A3F]">
                      {estimate.notes}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 rounded-[10px] border border-[#0A6EBD]/30 bg-[#EFF8FD] p-3.5 text-[12px] tabular-nums">
                <div className="flex justify-between border-b-2 border-[#0A6EBD] pb-1.5 text-[14px] font-extrabold text-[#063A5E]">
                  <span>TOTAL PERKIRAAN</span>
                  <span className="font-mono">{formatRupiah(estimate.total_amount)}</span>
                </div>
                <p className="pt-1 text-[11px] font-semibold text-[#355E78]">
                  Harga dapat menyesuaikan kesepakatan akhir sebelum diterbitkan Kuitansi Resmi.
                </p>
              </div>
            </section>

            <A4FormalSignatureBlock
              signer={resolveEffectiveSigner({
                docSigner: estimate.signer_info,
                user,
                fallbackName: vendorName,
              })}
              docMeta={{
                docType: 'price_estimate',
                docNumber: estimate.estimate_no,
                docPublicId: estimate.public_id,
                docDate: estimate.estimate_date,
              }}
              vendorName={vendorName}
            />
          </article>
        )}
      </div>
    </div>,
    document.body,
  )
}
