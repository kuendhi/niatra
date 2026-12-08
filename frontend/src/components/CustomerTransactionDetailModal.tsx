import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type CustomerDto,
  type CustomerPosSaleHistoryDto,
} from '../services/customerService'
import { formatTanggalJamId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import {
  getBrandInitials,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
} from '../utils/media'
import { A4FormalSignatureBlock } from './A4FormalSignatureBlock'
import { useAuth } from '../stores/authStore'
import { formatDueStatusText } from './CustomerCreditBanner'
import { AttachmentThumbnail, ImagePreviewLightbox } from './ImagePreviewLightbox'
import { paymentMethodLabel } from './pos/ReceiptPreviewModal'
import { type SalePaymentMethod } from '../services/posService'

interface CustomerTransactionDetailModalProps {
  open: boolean
  sale: CustomerPosSaleHistoryDto | null
  customer: CustomerDto | null
  onClose: () => void
  onPrintThermal: (sale: CustomerPosSaleHistoryDto) => void
  onOpenA4: (sale: CustomerPosSaleHistoryDto) => void
  onSendWa: (sale: CustomerPosSaleHistoryDto) => void
  onOpenShippingA5: (sale: CustomerPosSaleHistoryDto) => void
}

export function CustomerTransactionDetailModal({
  open,
  sale,
  customer,
  onClose,
  onPrintThermal,
  onOpenA4,
  onSendWa,
  onOpenShippingA5,
}: CustomerTransactionDetailModalProps) {
  const { user } = useAuth()
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(
    null,
  )
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setLogoBroken(false)
  }, [open, sale?.public_id, sale?.vendor_info?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    if (!open || !sale) return undefined
    document.body.classList.add('niatra-detail-print-active')
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.classList.remove('niatra-detail-print-active')
      window.removeEventListener('keydown', onKey)
    }
  }, [open, sale, onClose])

  if (!open || !sale || typeof document === 'undefined') return null

  const invoiceNo = sale.invoice_no || sale.invoice_number
  const items = sale.items || []
  const debtNum = Number(sale.remaining_debt || 0)
  const vendorName = sale.vendor_info?.name || 'Usaha Niatra'
  const logoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: sale.vendor_info?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })
  const method = (sale.payment_method || 'cash') as SalePaymentMethod

  return createPortal(
    <div
      id="niatra-detail-print-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail Transaksi ${invoiceNo}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/70 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
          }
          body.niatra-detail-print-active > *:not(#niatra-detail-print-portal) {
            display: none !important;
          }
          body.niatra-detail-print-active #niatra-detail-print-portal {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.niatra-detail-print-active #niatra-detail-print-toolbar,
          body.niatra-detail-print-active .niatra-detail-noprint {
            display: none !important;
          }
          body.niatra-detail-print-active #niatra-detail-print-card {
            box-shadow: none !important;
            border: 1px solid #0B2A3F !important;
            max-width: none !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
        }
      `}</style>

      <div
        id="niatra-detail-print-toolbar"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Detail Transaksi · {invoiceNo}
          </p>
          <p className="truncate text-[11px] text-[#BEE6FA]">
            {customer?.name || 'Pelanggan'} · {vendorName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="detail-modal-print-btn"
            onClick={() => window.print()}
            className="anim-bounce-btn min-h-[38px] rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white hover:bg-[#1982D6]"
          >
            Cetak Rincian
          </button>
          <button
            type="button"
            onClick={onClose}
            className="anim-bounce-btn min-h-[38px] rounded-[10px] border border-white/30 bg-white/10 px-3 text-[12px] font-bold text-white hover:bg-white/20"
          >
            Tutup
          </button>
        </div>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex-1 overflow-y-auto p-3 sm:p-5"
      >
        <div
          id="niatra-detail-print-card"
          className="mx-auto flex w-full max-w-[680px] flex-col gap-3 rounded-[14px] border border-[var(--border)] bg-white p-4 text-[#0B2A3F] shadow-xl sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-3">
            <div className="flex min-w-0 items-start gap-2.5">
              {logoSrc && !logoBroken ? (
                <img
                  src={logoSrc}
                  alt={vendorName}
                  onError={() => setLogoBroken(true)}
                  className="h-11 w-11 shrink-0 rounded-[8px] border border-[#D6EBF7] bg-white p-0.5 object-contain"
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] bg-[#063A5E] text-[14px] font-extrabold text-white">
                  {getBrandInitials(vendorName)}
                </div>
              )}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0A6EBD]">
                  {vendorName}
                </p>
                <h2 className="text-[17px] font-extrabold text-[#063A5E]">
                  Rincian Transaksi {invoiceNo}
                </h2>
                <p className="text-[11.5px] text-[#5B7A8C]">
                  {formatTanggalJamId(sale.transaction_date || sale.sale_date)} · Pembayaran:{' '}
                  {paymentMethodLabel(method)}
                </p>
              </div>
            </div>
            <span
              className={`pond-chip px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                debtNum <= 0
                  ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                  : 'bg-[#FEE2E2] text-[#DC2626]'
              }`}
            >
              {debtNum <= 0 ? 'Lunas' : 'DP / Belum Lunas'}
            </span>
          </div>

          {/* Daftar Item */}
          <div>
            <p className="pond-meta mb-1.5 font-bold uppercase text-[#063A5E]">
              Item Pembelian ({items.length})
            </p>
            <div className="divide-y divide-[#EAF4FA] rounded-[10px] border border-[var(--border-soft)]">
              {items.length === 0 ? (
                <p className="p-2.5 text-[12px] text-[#5B7A8C]">
                  Total transaksi {formatRupiah(sale.grand_total)}
                </p>
              ) : (
                items.map((it, idx) => (
                  <div
                    key={`${it.id}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-[12px]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {it.attachment_url && (
                        <AttachmentThumbnail
                          url={it.attachment_url}
                          label={it.item_name}
                          onOpen={(url, title) => setPreviewImg({ url, title })}
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#0B2A3F]">
                          {it.item_name}
                        </p>
                        <p className="text-[11px] text-[#5B7A8C]">
                          {it.qty} {it.unit || 'pcs'} × {formatRupiah(it.unit_price)}
                        </p>
                      </div>
                    </div>
                    <p className="shrink-0 font-mono font-extrabold text-[#063A5E]">
                      {formatRupiah(it.subtotal || it.subtotal_price)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Rincian Pembayaran & Piutang */}
          <div className="space-y-1 rounded-[10px] border border-[var(--border)] bg-[#F8FCFF] p-3 text-[12px]">
            <div className="flex justify-between text-[#5B7A8C]">
              <span>Subtotal</span>
              <span>{formatRupiah(sale.subtotal_amount ?? sale.grand_total)}</span>
            </div>
            {Number(sale.packing_cost || 0) > 0 && (
              <div className="flex justify-between text-[#5B7A8C]">
                <span>Biaya Packing</span>
                <span>{formatRupiah(sale.packing_cost || '0')}</span>
              </div>
            )}
            {Number(sale.shipping_cost || 0) > 0 && (
              <div className="flex justify-between text-[#5B7A8C]">
                <span>Ongkos Kirim</span>
                <span>{formatRupiah(sale.shipping_cost || '0')}</span>
              </div>
            )}
            {Number(sale.discount_amount || 0) > 0 && (
              <div className="flex justify-between text-[#DC2626]">
                <span>Diskon</span>
                <span>-{formatRupiah(sale.discount_amount || '0')}</span>
              </div>
            )}
            {sale.is_pkp_applied && Number(sale.tax_amount || 0) > 0 && (
              <div className="flex justify-between text-[#5B7A8C]">
                <span>PPN ({sale.tax_percent}%)</span>
                <span>{formatRupiah(sale.tax_amount || '0')}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-[var(--border)] pt-1.5 text-[14px] font-extrabold text-[#063A5E]">
              <span>Total Tagihan</span>
              <span>{formatRupiah(sale.grand_total)}</span>
            </div>
            <div className="flex justify-between text-[#0A6EBD]">
              <span>Sudah Dibayar / DP</span>
              <span className="font-bold">{formatRupiah(sale.paid_amount)}</span>
            </div>
            {debtNum > 0 && (
              <div className="mt-1 rounded-[8px] border border-[#DC2626]/30 bg-[#FEE2E2] px-2.5 py-1.5">
                <div className="flex justify-between font-extrabold text-[#DC2626]">
                  <span>Sisa Kekurangan / Piutang</span>
                  <span>{formatRupiah(sale.remaining_debt)}</span>
                </div>
                <p className="mt-0.5 text-[11px] font-bold text-[#991B1B]">
                  {formatDueStatusText(sale.due_date, sale.overdue_days ?? 0)}
                </p>
              </div>
            )}
          </div>

          {/* Info Pengiriman & Catatan */}
          {(sale.has_shipping || sale.notes) && (
            <div className="space-y-1.5 rounded-[10px] border border-[var(--border-soft)] p-3 text-[12px]">
              {sale.has_shipping && (
                <div>
                  <p className="text-[11px] font-bold uppercase text-[#063A5E]">
                    Pengiriman
                  </p>
                  <p className="text-[#0B2A3F]">
                    Ekspedisi: <strong>{sale.shipping_provider || 'Ekspedisi'}</strong>
                    {sale.shipping_recipient_name
                      ? ` · Penerima: ${sale.shipping_recipient_name}`
                      : ''}
                  </p>
                  {sale.shipping_address && (
                    <p className="mt-0.5 text-[#5B7A8C]">{sale.shipping_address}</p>
                  )}
                </div>
              )}
              {sale.notes && (
                <div>
                  <p className="text-[11px] font-bold uppercase text-[#063A5E]">
                    Catatan
                  </p>
                  <p className="text-[#0B2A3F]">{sale.notes}</p>
                </div>
              )}
            </div>
          )}

          <A4FormalSignatureBlock
            signer={resolveEffectiveSigner({
              docSigner: sale.signer_info,
              user,
              fallbackName: sale.vendor_info?.name || user?.tenant?.name,
            })}
            docMeta={{
              docType: 'pos_sale',
              docNumber: invoiceNo,
              docPublicId: sale.public_id,
              docDate: sale.transaction_date || sale.sale_date,
            }}
            vendorName={sale.vendor_info?.name || user?.tenant?.name}
          />

          {/* Lampiran Foto Nota / Resi */}
          {(sale.attachment_url || sale.shipping_receipt_url) && (
            <div className="niatra-detail-noprint flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--border-soft)] bg-[#EFF8FD] p-2.5">
              <span className="text-[11.5px] font-bold text-[#063A5E]">
                Lampiran Foto:
              </span>
              {sale.attachment_url && (
                <AttachmentThumbnail
                  url={sale.attachment_url}
                  label={`Bukti Nota ${invoiceNo}`}
                  onOpen={(url, title) => setPreviewImg({ url, title })}
                />
              )}
              {sale.shipping_receipt_url && (
                <AttachmentThumbnail
                  url={sale.shipping_receipt_url}
                  label={`Foto Resi ${invoiceNo}`}
                  onOpen={(url, title) => setPreviewImg({ url, title })}
                />
              )}
            </div>
          )}

          {/* Aksi Cepat dari Detail */}
          <div className="niatra-detail-noprint grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onPrintThermal(sale)}
              className="pond-btn-secondary min-h-[40px] px-3 text-[12px]"
            >
              Cetak Thermal
            </button>
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenA4(sale)
              }}
              className="pond-btn-primary min-h-[40px] px-3 text-[12px]"
            >
              Kuitansi A4 + QR
            </button>
            <button
              type="button"
              onClick={() => onSendWa(sale)}
              className="min-h-[40px] rounded-[12px] border border-[#0A6EBD] bg-[#E6F4FB] px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
            >
              Kirim via WA
            </button>
            {sale.has_shipping && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenShippingA5(sale)
                }}
                className="min-h-[40px] rounded-[12px] border border-[#063A5E] bg-white px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#EFF8FD] sm:col-span-3"
              >
                Cetak Resi Pengiriman (A5 Landscape)
              </button>
            )}
          </div>
        </div>
      </div>

      <ImagePreviewLightbox
        open={previewImg !== null}
        imageUrl={previewImg?.url || ''}
        title={previewImg?.title}
        onClose={() => setPreviewImg(null)}
      />
    </div>,
    document.body,
  )
}
