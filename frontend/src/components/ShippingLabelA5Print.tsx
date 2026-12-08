import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type PosBootstrapReceiptSettings,
  type PosSaleDto,
} from '../services/posService'
import { useAuth } from '../stores/authStore'
import { buildShippingLabelA5PdfBlob } from '../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../utils/androidBridge'
import { buildCode128SvgModel, buildQrSvgModel } from '../utils/barcodeQrSvg'
import { formatTanggalId } from '../utils/dateId'
import { getBrandInitials, resolveOutletOrVendorLogoUrl } from '../utils/media'

interface ShippingLabelA5PrintProps {
  open: boolean
  sale: PosSaleDto | null
  settings?: PosBootstrapReceiptSettings | null
  onClose: () => void
}

function formatDateId(raw: string | null | undefined): string {
  return formatTanggalId(raw)
}

export function ShippingLabelA5Print({
  open,
  sale,
  settings,
  onClose,
}: ShippingLabelA5PrintProps) {
  const { user } = useAuth()
  const [savingPdf, setSavingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setPdfNotice('')
    setLogoBroken(false)
  }, [open, sale?.public_id, sale?.vendor_info?.logo_url, settings?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    if (!open || !sale) return undefined
    document.body.classList.add('niatra-a5-print-active')
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.classList.remove('niatra-a5-print-active')
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, sale, onClose])

  const transactionCode = useMemo(() => {
    if (!sale) return ''
    return sale.transaction_code || sale.invoice_no || sale.invoice_number
  }, [sale])

  const barcodeModel = useMemo(
    () => buildCode128SvgModel(transactionCode),
    [transactionCode],
  )
  const qrModel = useMemo(
    () => buildQrSvgModel(transactionCode),
    [transactionCode],
  )

  if (!open || !sale || typeof document === 'undefined') return null

  const vendorName = sale.vendor_info?.name || settings?.farm_name || 'Usaha Niatra'
  const vendorAddress =
    sale.vendor_info?.address ||
    settings?.farm_address ||
    'Alamat outlet belum dilengkapi di Pengaturan Profil'
  const vendorPhone =
    sale.vendor_info?.whatsapp ||
    sale.vendor_info?.phone ||
    settings?.store_whatsapp ||
    '-'
  const vendorLogoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: sale.vendor_info?.logo_url,
    tenantLogoUrl: settings?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    fallbackLogoUrl: user?.tenant?.logo_url,
  })

  const recipientName = sale.shipping_recipient_name || sale.customer_name
  const recipientPhone =
    sale.shipping_recipient_phone || sale.customer_whatsapp || '-'
  const recipientAddress =
    sale.shipping_address || 'Alamat tujuan pengiriman belum diisi'

  const shippingPayerLabel =
    sale.shipping_payer === 'vendor'
      ? 'Ditanggung Vendor'
      : 'Ditanggung Pembeli'
  const packingPayerLabel =
    sale.packing_payer === 'vendor'
      ? 'Ditanggung Vendor'
      : 'Ditanggung Pembeli'

  const totalQty = sale.items.reduce((sum, it) => sum + (it.qty || 0), 0)

  return createPortal(
    <div
      id="niatra-a5-print-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Resi Pengiriman A5 Landscape ${transactionCode}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: A5 landscape;
            margin: 6mm;
          }
          body.niatra-a5-print-active > *:not(#niatra-a5-print-portal) {
            display: none !important;
          }
          body.niatra-a5-print-active #niatra-a5-print-portal {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.niatra-a5-print-active #niatra-a5-toolbar {
            display: none !important;
          }
          body.niatra-a5-print-active #niatra-a5-scrollwrap {
            padding: 0 !important;
            overflow: visible !important;
            display: block !important;
          }
          body.niatra-a5-print-active #niatra-shipping-label-a5 {
            width: 196mm !important;
            min-width: 196mm !important;
            min-height: 134mm !important;
            max-height: 136mm !important;
            margin: 0 auto !important;
            border: 1.5px solid #0B2A3F !important;
            border-radius: 4px !important;
            box-shadow: none !important;
            page-break-after: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Toolbar Aksi Pratinjau */}
      <div
        id="niatra-a5-toolbar"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white shadow-md sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Pratinjau Resi Pengiriman · A5 Landscape (210 × 148 mm)
          </p>
          <p className="truncate text-[11px] text-[#BEE6FA]">
            No. Transaksi / Pengiriman: {transactionCode}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingPdf}
            data-testid="a5-print-confirm-btn"
            onClick={async () => {
              if (!sale || savingPdf) return
              setSavingPdf(true)
              setPdfNotice('Menyiapkan file PDF resi A5...')
              try {
                const blob = await buildShippingLabelA5PdfBlob(
                  sale,
                  settings,
                  user?.branch_logo_url || user?.tenant?.logo_url,
                )
                const safeCode = transactionCode.replace(/[^a-zA-Z0-9_-]+/g, '_')
                const res = await savePdfDocumentWithFeedback(blob, `Resi_${safeCode}_A5.pdf`)
                setPdfNotice(res.message)
              } catch (err) {
                setPdfNotice(
                  err instanceof Error ? err.message : 'Gagal menyimpan file PDF resi.',
                )
              } finally {
                setSavingPdf(false)
              }
            }}
            className="min-h-[44px] rounded-[10px] bg-[#0A6EBD] px-3.5 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-[#1982D6] disabled:opacity-60"
          >
            {savingPdf ? 'Menyimpan PDF...' : 'Simpan PDF (A5)'}
          </button>
          {!isRunningInsideNiatraApp() && (
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] rounded-[10px] border border-white/30 bg-white/15 px-3 text-[12.5px] font-bold text-white hover:bg-white/25"
            >
              Cetak Langsung
            </button>
          )}
          <button
            type="button"
            data-testid="a5-print-close-btn"
            onClick={onClose}
            className="min-h-[44px] rounded-[10px] border border-white/30 bg-white/10 px-3 text-[12.5px] font-bold text-white hover:bg-white/20"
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

      {/* Area Pratinjau Kertas A5 Landscape */}
      <div
        id="niatra-a5-scrollwrap"
        onClick={(e) => e.stopPropagation()}
        className="flex-1 overflow-auto p-3 sm:p-6"
      >
        <div
          id="niatra-shipping-label-a5"
          data-testid="shipping-label-a5-sheet"
          className="mx-auto flex w-full min-w-[680px] max-w-[794px] flex-col justify-between rounded-[8px] border-2 border-[#0B2A3F] bg-white p-4 text-[#0B2A3F] shadow-xl"
        >
          {/* Header Atas: Logo & Nama Vendor + Badge & Barcode Code128 */}
          <div className="flex items-start justify-between gap-4 border-b-2 border-[#0B2A3F] pb-3">
            <div className="flex min-w-0 items-center gap-3">
              {vendorLogoSrc && !logoBroken ? (
                <img
                  src={vendorLogoSrc}
                  alt={vendorName}
                  onError={() => setLogoBroken(true)}
                  className="h-12 w-12 shrink-0 rounded-[6px] border border-[#0B2A3F]/30 bg-white p-0.5 object-contain"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[6px] border border-[#0B2A3F]/30 bg-[#063A5E] text-[15px] font-extrabold text-white">
                  {getBrandInitials(vendorName)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Niatra Express · Dokumen Pengiriman
                </p>
                <h1 className="truncate text-[17px] font-extrabold leading-tight text-[#0B2A3F]">
                  {vendorName}
                </h1>
                <p className="text-[11px] font-semibold text-[#334E68]">
                  Telp/WA: {vendorPhone}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end text-right">
              <div className="flex items-center gap-2">
                <span className="rounded-[4px] bg-[#063A5E] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                  RESI PENGIRIMAN
                </span>
                <span className="text-[13px] font-extrabold tracking-wide text-[#0B2A3F]">
                  {transactionCode}
                </span>
              </div>
              <div className="mt-1.5 rounded-[4px] border border-[#0B2A3F]/25 bg-white px-2 py-1">
                <svg
                  aria-label={`Barcode ${transactionCode}`}
                  viewBox={`0 0 ${barcodeModel.totalWidth} 40`}
                  className="h-[34px] w-[220px]"
                  preserveAspectRatio="none"
                >
                  <rect width={barcodeModel.totalWidth} height={40} fill="#FFFFFF" />
                  <path d={barcodeModel.pathData} fill="#0B2A3F" />
                </svg>
                <p className="mt-0.5 text-center font-mono text-[9.5px] font-bold tracking-[0.16em] text-[#0B2A3F]">
                  {transactionCode}
                </p>
              </div>
            </div>
          </div>

          {/* 2 Kolom Pengirim & Penerima */}
          <div className="my-3 grid grid-cols-2 gap-3">
            <div className="rounded-[6px] border border-[#0B2A3F]/40 p-2.5">
              <p className="border-b border-[#0B2A3F]/20 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                PENGIRIM (VENDOR / OUTLET)
              </p>
              <p className="mt-1.5 text-[13.5px] font-extrabold text-[#0B2A3F]">
                {vendorName}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#063A5E]">
                HP/WA: {vendorPhone}
              </p>
              <p className="mt-1 text-[11.5px] leading-snug text-[#0B2A3F]">
                {vendorAddress}
              </p>
            </div>

            <div className="rounded-[6px] border-2 border-[#063A5E] bg-[#F8FCFF] p-2.5">
              <p className="border-b border-[#063A5E]/25 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                PENERIMA (TUJUAN PENGIRIMAN)
              </p>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                <p className="text-[14.5px] font-extrabold text-[#0B2A3F]">
                  {recipientName}
                </p>
                {sale.customer_company_name && (
                  <span className="text-[11px] font-bold text-[#063A5E]">
                    ({sale.customer_company_name})
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11.5px] font-bold text-[#063A5E]">
                Telp/WA: {recipientPhone}
              </p>
              <p
                data-testid="a5-recipient-address"
                className="mt-1 text-[12.5px] font-extrabold leading-snug text-[#0B2A3F]"
              >
                {recipientAddress}
              </p>
            </div>
          </div>

          {/* Bagian Bawah: Kiri Detail Pengiriman & Isi Paket + Kanan QR Code */}
          <div className="grid grid-cols-[1fr_148px] items-stretch gap-3 border-t-2 border-[#0B2A3F] pt-2.5">
            <div className="flex flex-col justify-between gap-2 text-[11px]">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[6px] border border-[#0B2A3F]/25 px-2.5 py-2">
                <div>
                  <span className="text-[#486581]">Ekspedisi / Kurir: </span>
                  <strong className="text-[#0B2A3F]">
                    {sale.shipping_provider || 'Ekspedisi'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#486581]">Status Ongkir: </span>
                  <strong className="text-[#0B2A3F]">{shippingPayerLabel}</strong>
                </div>
                <div>
                  <span className="text-[#486581]">Tgl Dikirim: </span>
                  <strong className="text-[#0B2A3F]">
                    {formatDateId(sale.shipping_date || sale.sale_date.slice(0, 10))}
                  </strong>
                </div>
                <div>
                  <span className="text-[#486581]">Status Packing: </span>
                  <strong className="text-[#0B2A3F]">
                    {packingPayerLabel}
                    {sale.packing_name ? ` (${sale.packing_name})` : ''}
                  </strong>
                </div>
                <div className="col-span-2">
                  <span className="text-[#486581]">Perkiraan Sampai: </span>
                  <strong className="text-[#0B2A3F]">
                    {formatDateId(sale.estimated_arrival_date)}
                    {typeof sale.estimated_shipping_days === 'number'
                      ? ` (Estimasi ${sale.estimated_shipping_days} hari)`
                      : ''}
                  </strong>
                </div>
              </div>

              <div className="rounded-[6px] border border-[#0B2A3F]/25 px-2.5 py-1.5">
                <div className="flex items-center justify-between text-[10px] font-extrabold uppercase text-[#063A5E]">
                  <span>Isi Paket ({totalQty} qty)</span>
                  <span>Nota: {transactionCode}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-semibold text-[#0B2A3F]">
                  {sale.items.map((it, idx) => (
                    <span key={`${it.id}-${idx}`}>
                      • {it.item_name} ({it.qty}x)
                    </span>
                  ))}
                </div>
                {sale.notes && (
                  <p className="mt-1 border-t border-dashed border-[#0B2A3F]/20 pt-1 text-[10.5px] italic text-[#334E68]">
                    Catatan: {sale.notes}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-[6px] border border-[#0B2A3F]/40 bg-white p-2 text-center">
              <svg
                aria-label={`QR Code ${transactionCode}`}
                viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                className="h-[96px] w-[96px]"
              >
                <rect width={qrModel.size} height={qrModel.size} fill="#FFFFFF" />
                <path d={qrModel.pathData} fill="#0B2A3F" />
              </svg>
              <p className="mt-1 text-[8.5px] font-bold uppercase tracking-wide text-[#486581]">
                No. Transaksi / Pengiriman
              </p>
              <p className="font-mono text-[10px] font-extrabold text-[#0B2A3F]">
                {transactionCode}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
