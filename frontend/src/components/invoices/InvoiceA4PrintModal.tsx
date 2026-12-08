import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  RECURRING_FREQUENCY_LABELS,
  buildInvoicePaymentInfoLines,
  buildInvoiceThermalReceiptPayload,
  buildInvoiceWhatsappUrl,
  formatInvoicePaymentMethodLabel,
  type CustomerInvoiceDto,
  type InvoicePaymentShareInfo,
} from '../../services/invoiceService'
import {
  triggerReceiptPrint,
  type PosBootstrapPaymentAccount,
  type PosBootstrapReceiptSettings,
} from '../../services/posService'
import type { ActivePaymentGatewaySummary, TenantSummary } from '../../types/niatra'
import { useAuth } from '../../stores/authStore'
import { buildCustomerInvoiceA4PdfBlob } from '../../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../../utils/androidBridge'
import { buildQrSvgModel } from '../../utils/barcodeQrSvg'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import {
  NIATRA_FALLBACK_LOGO_SRC,
  getBrandInitials,
  preloadImageAsDataUrl,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
  sanitizeUniversalFooterNote,
} from '../../utils/media'
import { A4FormalSignatureBlock } from '../A4FormalSignatureBlock'
import { terbilangRupiah } from '../../utils/terbilang'

export type InvoicePrintMode = 'a4' | 'thermal'

interface InvoiceA4PrintModalProps {
  open: boolean
  mode: InvoicePrintMode
  invoice: CustomerInvoiceDto | null
  settings: PosBootstrapReceiptSettings | null
  fallbackFarmName: string
  paymentAccounts?: PosBootstrapPaymentAccount[]
  paymentGateways?: ActivePaymentGatewaySummary[]
  tenantFallback?: TenantSummary | null
  onClose: () => void
  onModeChange?: (mode: InvoicePrintMode) => void
  onThermalNotice?: (msg: string) => void
}

function formatDateId(raw: string | null | undefined): string {
  return formatTanggalId(raw)
}

function stockBadgeLabel(stockAction: string): string {
  if (stockAction === 'deduct_warehouse') return 'Stok Gudang'
  if (stockAction === 'created_warehouse_asset') return 'Aset Gudang Baru'
  return 'Jasa / Layanan'
}

export function InvoiceA4PrintModal({
  open,
  mode,
  invoice,
  settings,
  fallbackFarmName,
  paymentAccounts,
  paymentGateways,
  tenantFallback,
  onClose,
  onModeChange,
  onThermalNotice,
}: InvoiceA4PrintModalProps) {
  const { user } = useAuth()
  const [modalNotice, setModalNotice] = useState('')
  const [savingPdf, setSavingPdf] = useState(false)
  const [logoBroken, setLogoBroken] = useState(false)
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null)
  const [qrPngDataUrl, setQrPngDataUrl] = useState<string | null>(null)

  const a4LogoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: settings?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: tenantFallback?.logo_url || user?.tenant?.logo_url,
  })

  useEffect(() => {
    setModalNotice('')
    setLogoBroken(false)
  }, [open, invoice?.public_id, mode, settings?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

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
    const qrText = (invoice?.invoice_no || '').trim()
    if (!open || !qrText) {
      setQrPngDataUrl(null)
      return () => {
        active = false
      }
    }
    void QRCode.toDataURL(qrText, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 168,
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
  }, [open, invoice?.invoice_no])

  useEffect(() => {
    if (!open || !invoice) return undefined
    document.body.classList.add('niatra-a4-receipt-active')
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.classList.remove('niatra-a4-receipt-active')
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, invoice, onClose])

  const qrModel = useMemo(
    () => buildQrSvgModel(invoice?.invoice_no || ''),
    [invoice?.invoice_no],
  )

  if (!open || !invoice || typeof document === 'undefined') return null

  const vendorName = settings?.farm_name || fallbackFarmName || 'Usaha Niatra'
  const vendorAddress =
    settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = settings?.store_whatsapp || '-'
  const resolvedDisplayLogoSrc = logoDataUrl || a4LogoSrc || NIATRA_FALLBACK_LOGO_SRC
  const logoSrc = settings?.receipt_show_logo === false ? '' : resolvedDisplayLogoSrc

  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0
  const isPartial = !isPaid && Number(invoice.paid_amount) > 0
  const statusLabel = isPaid
    ? 'LUNAS (SELESAI)'
    : isPartial
      ? 'CICILAN / DP'
      : 'BELUM LUNAS'
  const paperWidthMm = settings?.receipt_paper_size === '80mm' ? '80mm' : '58mm'
  const paymentShareInfo: InvoicePaymentShareInfo = {
    bankName: settings?.bank_name || tenantFallback?.bank_name || null,
    bankAccountNumber: settings?.bank_account_number || tenantFallback?.bank_account_number || null,
    bankAccountHolder: settings?.bank_account_holder || tenantFallback?.bank_account_holder || null,
    paymentAccounts: paymentAccounts || null,
    hasQris: Boolean(settings?.qris_image_url || tenantFallback?.qris_image_url),
    qrisImageUrl: settings?.qris_image_url || tenantFallback?.qris_image_url || null,
    paymentGateways: paymentGateways || tenantFallback?.active_payment_gateways || null,
  }
  const paymentInfoLines = buildInvoicePaymentInfoLines(paymentShareInfo)
  const whatsappUrl = buildInvoiceWhatsappUrl(
    invoice,
    vendorName,
    settings?.store_whatsapp ?? null,
    paymentShareInfo,
  )

  function handleThermalPrintClick() {
    if (!invoice) return
    const payload = buildInvoiceThermalReceiptPayload(invoice, settings, fallbackFarmName)
    const via = triggerReceiptPrint(payload, (res) => {
      const msg = res.success
        ? `Kuitansi berhasil dicetak ke ${res.printerName || 'Printer Thermal'}${
            res.pingMs > 0 ? ` (Ping ${res.pingMs} ms)` : ''
          }.`
        : res.message
      setModalNotice(msg)
      onThermalNotice?.(msg)
    })
    if (via === 'android') {
      const sendingMsg = 'Mengirim ping bangun & data kuitansi ke printer Bluetooth...'
      setModalNotice(sendingMsg)
      onThermalNotice?.(sendingMsg)
    }
  }

  async function handleSaveA4PdfClick() {
    if (!invoice || savingPdf) return
    setSavingPdf(true)
    setModalNotice('Menyiapkan file PDF kuitansi ukuran A4...')
    try {
      const blob = await buildCustomerInvoiceA4PdfBlob(invoice, {
        settings,
        fallbackFarmName,
        paymentShareInfo,
        logoUrl: resolvedDisplayLogoSrc,
        signer: resolveEffectiveSigner({
          docSigner: invoice.signer_info,
          user,
          fallbackName: fallbackFarmName,
        }),
      })
      const safeNo = (invoice.invoice_no || 'kuitansi').replace(/[^a-zA-Z0-9_-]+/g, '_')
      const res = await savePdfDocumentWithFeedback(blob, `Kuitansi_${safeNo}_A4.pdf`)
      setModalNotice(res.message)
      onThermalNotice?.(res.message)
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal membuat atau menyimpan file PDF A4.'
      setModalNotice(msg)
    } finally {
      setSavingPdf(false)
    }
  }

  return createPortal(
    <div
      id="niatra-a4-receipt-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Cetak Tagihan ${invoice.invoice_no}`}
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

      {/* Bar Kontrol Atas (Non-Print) */}
      <div
        className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white lg:px-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            {mode === 'thermal'
              ? `Struk Thermal (${paperWidthMm})`
              : 'Pratinjau Kuitansi · Kertas A4 (210 × 297 mm)'}{' '}
            &bull; {invoice.invoice_no}
          </p>
          <p className="truncate text-[11px] text-[#CBEAFB]">
            {invoice.customer_name} &bull; {formatRupiah(invoice.total_amount)}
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

          {mode === 'a4' ? (
            <>
              <button
                type="button"
                disabled={savingPdf}
                onClick={() => void handleSaveA4PdfClick()}
                data-testid="invoice-a4-print-btn"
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
              data-testid="invoice-thermal-print-btn"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#2EC5E6] hover:text-[#063A5E]"
            >
              Cetak Printer Thermal
            </button>
          )}

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="invoice-modal-wa-btn"
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
          >
            Kirim WhatsApp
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

      {/* Konten Kertas */}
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
              <p className="mt-1 font-bold">
                {settings?.receipt_header_note || 'KUITANSI / TAGIHAN RESMI'}
              </p>
            </div>

            <div className="my-2 space-y-0.5 border-b border-dashed border-[#5B7A8C] pb-2">
              <p>No: {invoice.invoice_no}</p>
              <p>Tgl: {formatDateId(invoice.invoice_date)}</p>
              <p>Pelanggan: {invoice.customer_name}</p>
              {invoice.customer_whatsapp && <p>WA: {invoice.customer_whatsapp}</p>}
              {invoice.due_date && <p>Jatuh Tempo: {formatDateId(invoice.due_date)}</p>}
              {invoice.billing_mode === 'recurring' && invoice.recurring_frequency && (
                <p>
                  Rutin: {RECURRING_FREQUENCY_LABELS[invoice.recurring_frequency] || invoice.recurring_frequency}
                </p>
              )}
            </div>

            <div className="space-y-1.5 border-b border-dashed border-[#5B7A8C] pb-2">
              {invoice.items.map((it) => (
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
              <div className="flex justify-between font-bold">
                <span>TOTAL TAGIHAN</span>
                <span>{formatRupiah(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Dibayar</span>
                <span>{formatRupiah(invoice.paid_amount)}</span>
              </div>
              <div className="flex justify-between font-extrabold">
                <span>Sisa Tagihan</span>
                <span>{formatRupiah(invoice.remaining_amount)}</span>
              </div>
              {Number(invoice.overpaid_amount || 0) > 0 && (
                <div className="flex justify-between font-bold text-[#0A6EBD]">
                  <span>Titipan / Lebih Bayar</span>
                  <span>{formatRupiah(invoice.overpaid_amount || '0')}</span>
                </div>
              )}
              {invoice.last_payment_method && (
                <div className="flex justify-between text-[10px]">
                  <span>Cara Bayar</span>
                  <span>
                    {formatInvoicePaymentMethodLabel(
                      invoice.last_payment_method,
                      invoice.last_payment_method_label,
                    )}
                  </span>
                </div>
              )}
              <p className="pt-1 text-center font-extrabold">STATUS: {statusLabel}</p>
            </div>

            {invoice.notes && (
              <p className="border-t border-dashed border-[#5B7A8C] pt-1.5 text-[10px]">
                Catatan: {invoice.notes}
              </p>
            )}
            <p className="mt-2 border-t border-dashed border-[#5B7A8C] pt-2 text-center text-[10px]">
              {sanitizeUniversalFooterNote(
                settings?.receipt_footer_note,
                'Terima kasih atas kepercayaan Anda.',
              )}
            </p>
          </article>
        ) : (
          <article
            data-testid="invoice-a4-sheet"
            className="niatra-invoice-a4-sheet mx-auto flex w-full max-w-[794px] flex-col gap-5 rounded-[12px] border border-[#0B2A3F]/20 bg-white p-6 text-[#0B2A3F] shadow-xl sm:p-8"
          >
            {/* 1. Header Modern + QR Code Nomor Kuitansi (Selaras ReceiptA4ModernPrint) */}
            <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#063A5E] pb-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                {resolvedDisplayLogoSrc && !logoBroken ? (
                  <img
                    src={resolvedDisplayLogoSrc}
                    alt={vendorName}
                    onError={() => setLogoBroken(true)}
                    className="h-14 w-14 shrink-0 rounded-[8px] border border-[#063A5E]/25 bg-white p-1 object-contain"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[#063A5E]/25 bg-[#063A5E] text-[18px] font-extrabold text-white">
                    {getBrandInitials(vendorName)}
                  </div>
                )}
                <div className="min-w-0">
                  <span className="inline-block rounded-[4px] bg-[#063A5E] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                    KUITANSI / TAGIHAN RESMI
                  </span>
                  <h1 className="mt-1.5 text-[20px] font-extrabold leading-tight text-[#0B2A3F]">
                    {vendorName}
                  </h1>
                  <p className="mt-0.5 text-[12px] leading-snug text-[#486581]">
                    {vendorAddress}
                  </p>
                  <p className="mt-0.5 text-[12px] font-semibold text-[#0A6EBD]">
                    Telp / WA: {vendorPhone}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3 rounded-[10px] border border-[#063A5E]/25 bg-[#F8FCFF] p-3">
                <div className="text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#486581]">
                    No. Kuitansi
                  </p>
                  <p
                    data-testid="invoice-a4-no"
                    className="font-mono text-[14px] font-extrabold text-[#063A5E]"
                  >
                    {invoice.invoice_no}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#486581]">
                    Tanggal: {formatDateId(invoice.invoice_date)}
                  </p>
                  <span
                    className={`mt-1 inline-block rounded-[4px] px-2 py-0.5 text-[10.5px] font-extrabold uppercase ${
                      isPaid
                        ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                        : isPartial
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-[#FEE2E2] text-[#DC2626]'
                    }`}
                  >
                    {statusLabel}
                  </span>
                  {!isPaid && invoice.due_date && (
                    <p className="mt-0.5 text-[10.5px] font-bold text-[#DC2626]">
                      Jatuh Tempo: {formatDateId(invoice.due_date)}
                    </p>
                  )}
                </div>

                {(qrPngDataUrl || (qrModel.size > 0 && qrModel.pathData)) && (
                  <div className="flex flex-col items-center rounded-[6px] border border-[#0B2A3F]/20 bg-white p-1.5">
                    {qrPngDataUrl ? (
                      <img
                        src={qrPngDataUrl}
                        alt={`QR Code Kuitansi ${invoice.invoice_no}`}
                        className="h-[74px] w-[74px] object-contain"
                      />
                    ) : (
                      <svg
                        aria-label={`QR Code Kuitansi ${invoice.invoice_no}`}
                        viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                        className="h-[74px] w-[74px]"
                      >
                        <rect x="0" y="0" width={qrModel.size} height={qrModel.size} fill="#FFFFFF" />
                        <path d={qrModel.pathData} fill="#0B2A3F" />
                      </svg>
                    )}
                    <span className="mt-0.5 font-mono text-[8px] font-bold text-[#486581]">
                      {invoice.invoice_no}
                    </span>
                  </div>
                )}
              </div>
            </header>

            {/* 2. Metadata Pelanggan & Jadwal */}
            <section className="grid grid-cols-1 gap-3 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 sm:grid-cols-2">
              <div className="space-y-1 text-[12px]">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Diterima Dari / Ditagihkan Kepada
                </p>
                <p className="text-[14.5px] font-extrabold text-[#0B2A3F]">
                  {invoice.customer_name}
                </p>
                <p className="text-[#334E68]">
                  Telp / WA:{' '}
                  <strong className="text-[#0B2A3F]">{invoice.customer_whatsapp || '-'}</strong>
                </p>
              </div>

              <div className="space-y-1 text-[12px] sm:text-right">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Detail Kuitansi &amp; Penagihan
                </p>
                <p>
                  Tanggal Terbit:{' '}
                  <strong className="text-[#063A5E]">{formatDateId(invoice.invoice_date)}</strong>
                </p>
                <p>
                  Jatuh Tempo:{' '}
                  <strong className={isPaid ? 'text-[#063A5E]' : 'text-[#DC2626]'}>
                    {invoice.due_date ? formatDateId(invoice.due_date) : 'Segera / Tunai'}
                  </strong>
                </p>
                <p>
                  Jenis:{' '}
                  <strong className="text-[#0A6EBD]">
                    {invoice.billing_mode === 'recurring' && invoice.recurring_frequency
                      ? `Rutin (${RECURRING_FREQUENCY_LABELS[invoice.recurring_frequency] || invoice.recurring_frequency})`
                      : 'Satu Kali'}
                  </strong>
                </p>
                {invoice.billing_mode === 'recurring' && invoice.next_run_date && (
                  <p className="text-[11px] text-[#486581]">
                    Terbit Berikutnya:{' '}
                    <strong className="text-[#063A5E]">{formatDateId(invoice.next_run_date)}</strong>
                  </p>
                )}
              </div>
            </section>

            {/* 3. Tabel Rincian Item Barang / Jasa */}
            <section className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-y-2 border-[#063A5E] bg-[#EFF8FD] text-[11px] font-extrabold uppercase text-[#063A5E]">
                    <th className="w-10 px-2.5 py-2 text-center">No</th>
                    <th className="px-2.5 py-2">Rincian Item / Jasa</th>
                    <th className="px-2.5 py-2">Sumber</th>
                    <th className="w-24 px-2.5 py-2 text-center">Qty</th>
                    <th className="w-32 px-2.5 py-2 text-right">Harga Satuan</th>
                    <th className="w-36 px-2.5 py-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EDF5]">
                  {invoice.items.map((item, idx) => (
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
                      <td className="px-2.5 py-2 text-[11px] font-bold text-[#0A6EBD]">
                        {stockBadgeLabel(item.stock_action)}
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

            {/* 4. Ringkasan Pembayaran & Terbilang */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_280px]">
              <div className="flex flex-col justify-between gap-2 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 text-[12px]">
                <div>
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                    Terbilang Total Tagihan
                  </p>
                  <p className="mt-1 font-bold italic text-[#0B2A3F]">
                    &ldquo;{terbilangRupiah(invoice.total_amount)}&rdquo;
                  </p>
                </div>
                {invoice.notes && (
                  <div className="border-t border-dashed border-[#BCD8EA] pt-2">
                    <p className="text-[10.5px] font-bold uppercase text-[#486581]">
                      Catatan Kuitansi
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[11.5px] text-[#0B2A3F]">
                      {invoice.notes}
                    </p>
                  </div>
                )}
                {!isPaid && paymentInfoLines.length > 0 && (
                  <div
                    data-testid="invoice-modal-payment-channels"
                    className="border-t border-dashed border-[#BCD8EA] pt-2"
                  >
                    <p className="text-[10.5px] font-extrabold uppercase text-[#0A6EBD]">
                      Info Pembayaran Outlet
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[11px] font-semibold text-[#063A5E]">
                      {paymentInfoLines.map((line, idx) => (
                        <li key={idx}>{line.replace(/\*/g, '')}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 rounded-[10px] border border-[#063A5E]/25 p-3.5 text-[12px] tabular-nums">
                <div className="flex justify-between border-b-2 border-[#063A5E] pb-1.5 text-[14px] font-extrabold text-[#063A5E]">
                  <span>TOTAL TAGIHAN</span>
                  <span className="font-mono">{formatRupiah(invoice.total_amount)}</span>
                </div>
                <div className="flex justify-between pt-1 text-[#0A6EBD]">
                  <span className="font-semibold">Sudah Dibayar / DP</span>
                  <span className="font-mono font-bold">{formatRupiah(invoice.paid_amount)}</span>
                </div>
                <div
                  className={`flex justify-between rounded-[6px] px-2 py-1 font-extrabold ${
                    isPaid ? 'bg-[#E6F4FB] text-[#063A5E]' : 'bg-[#FEE2E2] text-[#DC2626]'
                  }`}
                >
                  <span>{isPaid ? 'Status Pembayaran' : 'Sisa Belum Lunas'}</span>
                  <span className="font-mono">
                    {isPaid ? 'LUNAS' : formatRupiah(invoice.remaining_amount)}
                  </span>
                </div>
                {Number(invoice.overpaid_amount || 0) > 0 && (
                  <div className="flex justify-between rounded-[6px] bg-[#EFF8FD] px-2 py-1 font-bold text-[#0A6EBD]">
                    <span>Titipan / Kelebihan Bayar</span>
                    <span className="font-mono">
                      {formatRupiah(invoice.overpaid_amount || '0')}
                    </span>
                  </div>
                )}
                {invoice.last_payment_method && (
                  <div className="flex justify-between px-1 pt-0.5 text-[11px] text-[#486581]">
                    <span>Cara Bayar Terakhir</span>
                    <span className="font-bold text-[#063A5E]">
                      {formatInvoicePaymentMethodLabel(
                        invoice.last_payment_method,
                        invoice.last_payment_method_label,
                      )}
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* 5. Footer Kuitansi Modern Resmi & Tanda Tangan Basah */}
            <footer className="mt-2 flex flex-wrap items-end justify-between gap-4 border-t border-[#D6EBF7] pt-4 text-[11.5px] break-inside-avoid">
              <div className="max-w-[360px] text-[#486581]">
                <p className="font-bold text-[#063A5E]">Keterangan Sah:</p>
                <p className="mt-0.5">
                  Dokumen kuitansi ini diterbitkan secara resmi oleh{' '}
                  <strong className="text-[#0B2A3F]">{vendorName}</strong> untuk nomor kuitansi{' '}
                  <span className="font-mono font-bold text-[#063A5E]">{invoice.invoice_no}</span>.
                </p>
              </div>
              <A4FormalSignatureBlock
                className="!mt-0"
                signer={resolveEffectiveSigner({
                  docSigner: invoice.signer_info,
                  user,
                  fallbackName: vendorName,
                })}
                docMeta={{
                  docType: 'customer_invoice',
                  docNumber: invoice.invoice_no,
                  docPublicId: invoice.public_id,
                  docDate: invoice.invoice_date,
                }}
                vendorName={vendorName}
              />
            </footer>
          </article>
        )}
      </div>
    </div>,
    document.body,
  )
}
