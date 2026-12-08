import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type CustomerDto,
  type CustomerPosSaleHistoryDto,
} from '../services/customerService'
import { useAuth } from '../stores/authStore'
import { buildPosReceiptA4PdfBlob } from '../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../utils/androidBridge'
import { buildQrSvgModel } from '../utils/barcodeQrSvg'
import { formatTanggalId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import {
  getBrandInitials,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
} from '../utils/media'
import { A4FormalSignatureBlock } from './A4FormalSignatureBlock'
import { terbilangRupiah } from '../utils/terbilang'

interface ReceiptA4ModernPrintProps {
  open: boolean
  sale: CustomerPosSaleHistoryDto | null
  customer: CustomerDto | null
  onClose: () => void
}

function formatDateId(raw: string | null | undefined): string {
  return formatTanggalId(raw)
}

function formatDueShort(raw: string | null | undefined): string {
  return formatTanggalId(raw)
}

export function ReceiptA4ModernPrint({
  open,
  sale,
  customer,
  onClose,
}: ReceiptA4ModernPrintProps) {
  const { user } = useAuth()
  const [savingPdf, setSavingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setPdfNotice('')
    setLogoBroken(false)
  }, [open, sale?.public_id, sale?.vendor_info?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    if (!open || !sale) return undefined
    document.body.classList.add('niatra-a4-receipt-active')
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.classList.remove('niatra-a4-receipt-active')
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, sale, onClose])

  const invoiceNo = useMemo(() => {
    if (!sale) return ''
    return sale.invoice_no || sale.invoice_number
  }, [sale])

  const qrModel = useMemo(() => buildQrSvgModel(invoiceNo), [invoiceNo])

  if (!open || !sale || typeof document === 'undefined') return null

  const vendorName = sale.vendor_info?.name || 'Usaha Niatra'
  const vendorAddress =
    sale.vendor_info?.address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone =
    sale.vendor_info?.whatsapp || sale.vendor_info?.phone || '-'
  const logoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: sale.vendor_info?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })

  const debtNum = Number(sale.remaining_debt || 0)
  const paidNum = Number(sale.paid_amount || 0)
  const shippingNum = Number(sale.shipping_cost || 0)
  const packingNum = Number(sale.packing_cost || 0)
  const discountNum = Number(sale.discount_amount || 0)
  const taxNum = Number(sale.tax_amount || 0)
  const isPaid = debtNum <= 0

  const statusLabel = isPaid
    ? 'LUNAS'
    : paidNum > 0
      ? 'DP / PIUTANG BERJALAN'
      : 'BELUM LUNAS'

  const items = sale.items || []
  const customerPhone =
    customer?.whatsapp || customer?.phone || sale.shipping_recipient_phone || '-'
  const customerAddr =
    sale.shipping_address || customer?.address || '-'

  return createPortal(
    <div
      id="niatra-a4-receipt-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Kuitansi A4 ${invoiceNo}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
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
          body.niatra-a4-receipt-active #niatra-a4-receipt-toolbar {
            display: none !important;
          }
          body.niatra-a4-receipt-active #niatra-a4-receipt-scrollwrap {
            padding: 0 !important;
            overflow: visible !important;
            display: block !important;
          }
          body.niatra-a4-receipt-active #niatra-a4-receipt-sheet {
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

      {/* Toolbar Aksi Pratinjau */}
      <div
        id="niatra-a4-receipt-toolbar"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white shadow-md sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Pratinjau Kuitansi Modern · Kertas A4 (210 × 297 mm)
          </p>
          <p className="truncate text-[11px] text-[#BEE6FA]">
            No. Kuitansi: {invoiceNo} · {customer?.name || 'Pelanggan'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingPdf}
            data-testid="a4-receipt-print-btn"
            onClick={async () => {
              if (!sale || savingPdf) return
              setSavingPdf(true)
              setPdfNotice('Menyiapkan file PDF kuitansi A4...')
              try {
                const blob = await buildPosReceiptA4PdfBlob(
                  sale,
                  customer,
                  user?.branch_logo_url || user?.tenant?.logo_url,
                  resolveEffectiveSigner({
                    docSigner: sale.signer_info,
                    user,
                    fallbackName: vendorName,
                  }),
                )
                const safeNo = invoiceNo.replace(/[^a-zA-Z0-9_-]+/g, '_')
                const res = await savePdfDocumentWithFeedback(blob, `Nota_${safeNo}_A4.pdf`)
                setPdfNotice(res.message)
              } catch (err) {
                setPdfNotice(
                  err instanceof Error ? err.message : 'Gagal menyimpan file PDF A4.',
                )
              } finally {
                setSavingPdf(false)
              }
            }}
            className="min-h-[44px] rounded-[10px] bg-[#0A6EBD] px-3.5 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-[#1982D6] disabled:opacity-60"
          >
            {savingPdf ? 'Menyimpan PDF...' : 'Simpan PDF (A4)'}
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
            data-testid="a4-receipt-close-btn"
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

      {/* Konten Kuitansi A4 Modern */}
      <div
        id="niatra-a4-receipt-scrollwrap"
        onClick={(e) => e.stopPropagation()}
        className="flex-1 overflow-auto p-3 sm:p-6"
      >
        <div
          id="niatra-a4-receipt-sheet"
          data-testid="a4-receipt-sheet"
          className="mx-auto flex w-full max-w-[794px] flex-col gap-5 rounded-[12px] border border-[#0B2A3F]/20 bg-white p-6 text-[#0B2A3F] shadow-xl sm:p-8"
        >
          {/* 1. Header Modern + QR Code Nomor Kuitansi */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#063A5E] pb-4">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              {logoSrc && !logoBroken ? (
                <img
                  src={logoSrc}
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
                  KUITANSI TRANSAKSI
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
                  data-testid="a4-receipt-invoice-no"
                  className="font-mono text-[14px] font-extrabold text-[#063A5E]"
                >
                  {invoiceNo}
                </p>
                <p className="mt-0.5 text-[11px] text-[#486581]">
                  Tanggal: {formatDateId(sale.transaction_date || sale.sale_date)}
                </p>
                <span
                  className={`mt-1 inline-block rounded-[4px] px-2 py-0.5 text-[10.5px] font-extrabold uppercase ${
                    isPaid
                      ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                      : 'bg-[#FEE2E2] text-[#DC2626]'
                  }`}
                >
                  {statusLabel}
                </span>
                {!isPaid && sale.due_date && (
                  <p className="mt-0.5 text-[10.5px] font-bold text-[#DC2626]">
                    Jatuh Tempo: {formatDueShort(sale.due_date)}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-center rounded-[6px] border border-[#0B2A3F]/20 bg-white p-1.5">
                <svg
                  aria-label={`QR Code Kuitansi ${invoiceNo}`}
                  data-testid="a4-receipt-qr-svg"
                  viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                  className="h-[74px] w-[74px]"
                >
                  <rect width={qrModel.size} height={qrModel.size} fill="#FFFFFF" />
                  <path d={qrModel.pathData} fill="#0B2A3F" />
                </svg>
                <span className="mt-0.5 font-mono text-[8px] font-bold text-[#486581]">
                  {invoiceNo}
                </span>
              </div>
            </div>
          </header>

          {/* 2. Informasi Pelanggan */}
          <section className="grid grid-cols-1 gap-3 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 sm:grid-cols-2">
            <div>
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                Diterima Dari / Pelanggan
              </p>
              <p className="mt-1 text-[14.5px] font-extrabold text-[#0B2A3F]">
                {customer?.name || sale.shipping_recipient_name || 'Pelanggan'}
              </p>
              {customer?.company_name && (
                <p className="text-[12px] font-semibold text-[#0A6EBD]">
                  {customer.company_name}
                </p>
              )}
              <p className="mt-0.5 text-[12px] text-[#334E68]">
                Telp / WA: <strong className="text-[#0B2A3F]">{customerPhone}</strong>
              </p>
            </div>
            <div>
              <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                Alamat / Tujuan
              </p>
              <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                {customerAddr}
              </p>
              {sale.has_shipping && (
                <p className="mt-1 text-[11px] font-semibold text-[#0A6EBD]">
                  Pengiriman: {sale.shipping_provider || 'Ekspedisi'}
                </p>
              )}
            </div>
          </section>

          {/* 3. Tabel Rincian Item (Bebas HPP) */}
          <section className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-y-2 border-[#063A5E] bg-[#EFF8FD] text-[11px] font-extrabold uppercase text-[#063A5E]">
                  <th className="w-10 px-2.5 py-2 text-center">No</th>
                  <th className="px-2.5 py-2">Nama Item / Barang</th>
                  <th className="w-24 px-2.5 py-2 text-center">Qty</th>
                  <th className="w-32 px-2.5 py-2 text-right">Harga Satuan</th>
                  <th className="w-36 px-2.5 py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EDF5]">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-[#5B7A8C]">
                      Ringkasan transaksi {invoiceNo} ({formatRupiah(sale.grand_total)})
                    </td>
                  </tr>
                ) : (
                  items.map((it, idx) => (
                    <tr key={`${it.id}-${idx}`}>
                      <td className="px-2.5 py-2 text-center font-semibold text-[#486581]">
                        {idx + 1}
                      </td>
                      <td className="px-2.5 py-2 font-bold text-[#0B2A3F]">
                        {it.item_name}
                      </td>
                      <td className="px-2.5 py-2 text-center font-semibold">
                        {it.qty} {it.unit || 'pcs'}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono">
                        {formatRupiah(it.unit_price)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-[#0B2A3F]">
                        {formatRupiah(it.subtotal || it.subtotal_price)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          {/* 4. Ringkasan Pembayaran, Piutang & Terbilang */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_280px]">
            <div className="flex flex-col justify-between gap-2 rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 text-[12px]">
              <div>
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                  Terbilang Total Tagihan
                </p>
                <p className="mt-1 font-bold italic text-[#0B2A3F]">
                  &ldquo;{terbilangRupiah(sale.grand_total)}&rdquo;
                </p>
              </div>
              {sale.notes && (
                <div className="border-t border-dashed border-[#BCD8EA] pt-2">
                  <p className="text-[10.5px] font-bold uppercase text-[#486581]">
                    Catatan Transaksi
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#0B2A3F]">{sale.notes}</p>
                </div>
              )}
            </div>

            <div className="space-y-1.5 rounded-[10px] border border-[#063A5E]/25 p-3.5 text-[12px]">
              <div className="flex justify-between text-[#486581]">
                <span>Subtotal Item</span>
                <span className="font-mono font-semibold text-[#0B2A3F]">
                  {formatRupiah(sale.subtotal_amount ?? sale.grand_total)}
                </span>
              </div>
              {packingNum > 0 && (
                <div className="flex justify-between text-[#486581]">
                  <span>Biaya Packing</span>
                  <span className="font-mono text-[#0B2A3F]">
                    {formatRupiah(packingNum)}
                  </span>
                </div>
              )}
              {shippingNum > 0 && (
                <div className="flex justify-between text-[#486581]">
                  <span>Ongkos Kirim</span>
                  <span className="font-mono text-[#0B2A3F]">
                    {formatRupiah(shippingNum)}
                  </span>
                </div>
              )}
              {discountNum > 0 && (
                <div className="flex justify-between text-[#DC2626]">
                  <span>Diskon</span>
                  <span className="font-mono font-semibold">
                    -{formatRupiah(discountNum)}
                  </span>
                </div>
              )}
              {sale.is_pkp_applied && taxNum > 0 && (
                <div className="flex justify-between text-[#486581]">
                  <span>PPN ({sale.tax_percent}%)</span>
                  <span className="font-mono text-[#0B2A3F]">
                    {formatRupiah(taxNum)}
                  </span>
                </div>
              )}

              <div className="flex justify-between border-t-2 border-[#063A5E] pt-1.5 text-[14px] font-extrabold text-[#063A5E]">
                <span>TOTAL TAGIHAN</span>
                <span className="font-mono">{formatRupiah(sale.grand_total)}</span>
              </div>

              <div className="flex justify-between text-[#0A6EBD]">
                <span className="font-semibold">Sudah Dibayar / DP</span>
                <span className="font-mono font-bold">
                  {formatRupiah(sale.paid_amount)}
                </span>
              </div>

              {debtNum > 0 && (
                <div className="flex justify-between rounded-[6px] bg-[#FEE2E2] px-2 py-1 font-extrabold text-[#DC2626]">
                  <span>Sisa Kekurangan</span>
                  <span className="font-mono">{formatRupiah(sale.remaining_debt)}</span>
                </div>
              )}
            </div>
          </section>

          {/* 5. Footer Kuitansi Modern & Tanda Tangan Basah */}
          <footer className="mt-2 flex flex-wrap items-end justify-between gap-4 border-t border-[#D6EBF7] pt-4 text-[11.5px] break-inside-avoid">
            <div className="max-w-[360px] text-[#486581]">
              <p className="font-bold text-[#063A5E]">Keterangan Sah:</p>
              <p className="mt-0.5">
                Dokumen kuitansi ini diterbitkan secara resmi oleh{' '}
                <strong className="text-[#0B2A3F]">{vendorName}</strong> untuk nomor transaksi{' '}
                <span className="font-mono font-bold text-[#063A5E]">{invoiceNo}</span>.
              </p>
            </div>
            <A4FormalSignatureBlock
              className="!mt-0"
              signer={resolveEffectiveSigner({
                docSigner: sale.signer_info,
                user,
                fallbackName: vendorName,
              })}
              docMeta={{
                docType: 'pos_sale',
                docNumber: invoiceNo,
                docPublicId: sale.public_id,
                docDate: sale.transaction_date || sale.sale_date,
              }}
              vendorName={vendorName}
            />
          </footer>
        </div>
      </div>
    </div>,
    document.body,
  )
}
