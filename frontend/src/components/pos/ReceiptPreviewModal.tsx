import { useState } from 'react'
import { BottomSheetModal } from '../BottomSheetModal'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../ImagePreviewLightbox'
import {
  triggerReceiptPrint,
  type PosBootstrapReceiptSettings,
  type PosSaleDto,
  type SalePaymentMethod,
  type SalePaymentStatus,
} from '../../services/posService'
import { formatRupiah, normalizeWhatsappNumber } from '../../utils/formatters'
import { resolveMediaUrl } from '../../utils/media'

export function paymentMethodLabel(method: SalePaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Tunai'
    case 'transfer':
      return 'Transfer Bank'
    case 'qris':
      return 'QRIS'
    case 'tempo':
      return 'Tempo / DP'
  }
}

export function paymentStatusMeta(status: SalePaymentStatus): {
  label: string
  className: string
} {
  if (status === 'paid') {
    return {
      label: 'Lunas',
      className: 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]',
    }
  }
  if (status === 'partial') {
    return {
      label: 'Cicilan / DP',
      className: 'bg-[var(--warning-bg)] text-[#B45309]',
    }
  }
  return {
    label: 'Belum Lunas',
    className: 'bg-[var(--danger-bg)] text-[var(--danger)]',
  }
}

interface ReceiptPreviewModalProps {
  open: boolean
  sale: PosSaleDto | null
  settings: PosBootstrapReceiptSettings | null
  primaryActionLabel?: string
  onClose: () => void
  onPrimaryAction?: () => void
}

export function ReceiptPreviewModal({
  open,
  sale,
  settings,
  primaryActionLabel = 'Transaksi Baru',
  onClose,
  onPrimaryAction,
}: ReceiptPreviewModalProps) {
  const [waNotice, setWaNotice] = useState('')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  if (!sale || !settings) return null

  const paperWidthClass =
    settings.receipt_paper_size === '80mm' ? 'max-w-[320px]' : 'max-w-[260px]'
  const logoSrc = settings.receipt_show_logo ? resolveMediaUrl(settings.logo_url) : ''
  const statusBadge = paymentStatusMeta(sale.payment_status)
  const saleDateText = new Date(sale.sale_date).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  function handlePrint() {
    if (!sale || !settings) return
    const target = triggerReceiptPrint(
      {
        paperSize: settings.receipt_paper_size,
        farmName: settings.farm_name,
        farmAddress: settings.farm_address,
        storeWhatsapp: settings.store_whatsapp,
        show_whatsapp: settings.receipt_show_whatsapp,
        headerNote: settings.receipt_header_note,
        footerNote: settings.receipt_footer_note,
        sale,
      },
      (result) => {
        if (result.success) {
          const printerLabel = result.printerName || 'Printer Thermal'
          const pingInfo = result.pingMs > 0 ? ` (Ping ${result.pingMs} ms)` : ''
          setWaNotice(`Struk berhasil dicetak ke ${printerLabel}${pingInfo}.`)
        } else {
          setWaNotice(result.message)
        }
      },
    )
    if (target === 'android') {
      setWaNotice('Mengirim ping bangun & data struk ke printer Bluetooth...')
    }
  }

  async function handleSendWa() {
    if (!sale) return
    const waNumber = normalizeWhatsappNumber(sale.customer_whatsapp)
    if (waNumber) {
      const url = `https://wa.me/${waNumber}?text=${encodeURIComponent(sale.whatsapp_receipt_text)}`
      window.open(url, '_blank', 'noopener,noreferrer')
      return
    }
    try {
      await navigator.clipboard.writeText(sale.whatsapp_receipt_text)
      setWaNotice('Nomor WA kosong — teks nota berhasil disalin. Tempel ke WhatsApp pembeli.')
    } catch {
      setWaNotice('Nomor WA pembeli belum diisi. Salin teks nota secara manual.')
    }
  }

  return (
    <BottomSheetModal
      open={open}
      title={`Struk ${sale.invoice_number}`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        {sale.offline_queued && (
          <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[#063A5E] px-3 py-2 text-white">
            <span className="pond-meta font-bold">
              Tersimpan Offline — Menunggu Sinkron
            </span>
            <span className="pond-chip pond-meta bg-white/15 px-2 py-0.5 font-semibold text-white">
              Antrean HP
            </span>
          </div>
        )}

        {/* Pratinjau Struk Thermal */}
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3">
          <div
            id="niatra-thermal-receipt"
            className={`mx-auto ${paperWidthClass} rounded-[10px] border border-[var(--border)] bg-white p-3 text-[#0B2A3F] shadow-sm`}
          >
            <div className="flex flex-col items-center text-center">
              {logoSrc && (
                <img
                  src={logoSrc}
                  alt={settings.farm_name}
                  className="mb-1.5 h-10 w-10 rounded-[8px] border border-[var(--border)] object-cover"
                />
              )}
              <p className="text-[13px] font-extrabold uppercase tracking-wide text-[#063A5E]">
                {settings.farm_name}
              </p>
              {settings.farm_address && (
                <p className="mt-0.5 text-[10px] leading-tight text-[#5B7A8C]">
                  {settings.farm_address}
                </p>
              )}
              {settings.receipt_show_whatsapp && settings.store_whatsapp && (
                <p className="mt-0.5 text-[10px] font-semibold text-[#0A6EBD]">
                  WA: {settings.store_whatsapp}
                </p>
              )}
              {settings.receipt_header_note && (
                <p className="mt-1 text-[10px] italic text-[#5B7A8C]">
                  {settings.receipt_header_note}
                </p>
              )}
            </div>

            <div className="my-2 border-t border-dashed border-[#9CC5DE]" />

            <div className="space-y-0.5 text-[10.5px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#5B7A8C]">Nota</span>
                <span className="font-bold">{sale.invoice_number}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5B7A8C]">Tanggal</span>
                <span>{saleDateText}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5B7A8C]">Pembeli</span>
                <span className="truncate font-semibold">{sale.customer_name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#5B7A8C]">Bayar</span>
                <span className="font-semibold">
                  {paymentMethodLabel(sale.payment_method)} · {statusBadge.label}
                </span>
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-[#9CC5DE]" />

            <div className="space-y-1.5 text-[11px]">
              {sale.items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#0B2A3F]">{item.item_name}</p>
                    <div className="flex justify-between text-[10.5px] text-[#5B7A8C]">
                      <span>
                        {item.qty} x {formatRupiah(item.unit_price)}
                      </span>
                      <span className="font-bold text-[#0B2A3F]">
                        {formatRupiah(item.subtotal_price)}
                      </span>
                    </div>
                  </div>
                  {item.attachment_url && (
                    <div className="print:hidden shrink-0">
                      <AttachmentThumbnail
                        url={item.attachment_url}
                        label={`Foto ${item.item_name}`}
                        onOpen={(url, title) => setPreviewImg({ url, title })}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="my-2 border-t border-dashed border-[#9CC5DE]" />

            <div className="space-y-0.5 text-[10.5px]">
              <div className="flex justify-between">
                <span className="text-[#5B7A8C]">Subtotal</span>
                <span>{formatRupiah(sale.subtotal_sales)}</span>
              </div>
              {Number(sale.discount_amount) > 0 && (
                <div className="flex justify-between text-[#EF4444]">
                  <span>Diskon</span>
                  <span>-{formatRupiah(sale.discount_amount)}</span>
                </div>
              )}
              {Number(sale.packing_fee) > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B7A8C]">
                    Packing{sale.packing_name ? ` (${sale.packing_name})` : ''}
                  </span>
                  <span>
                    {sale.packing_payer === 'vendor'
                      ? `Ditanggung Toko (${formatRupiah(sale.packing_fee)})`
                      : formatRupiah(sale.packing_fee)}
                  </span>
                </div>
              )}
              {sale.is_pkp_applied && Number(sale.tax_amount) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#5B7A8C]">PPN ({sale.tax_percent}%)</span>
                  <span>{formatRupiah(sale.tax_amount)}</span>
                </div>
              )}
              {Number(sale.shipping_fee) > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B7A8C]">
                    Ongkir{sale.shipping_provider ? ` (${sale.shipping_provider})` : ''}
                  </span>
                  <span>
                    {sale.shipping_payer === 'vendor'
                      ? `Ditanggung Toko (${formatRupiah(sale.shipping_fee)})`
                      : formatRupiah(sale.shipping_fee)}
                  </span>
                </div>
              )}
              <div className="mt-1 flex justify-between border-t border-[#D6EBF7] pt-1 text-[13px] font-extrabold text-[#063A5E]">
                <span>TOTAL</span>
                <span>{formatRupiah(sale.grand_total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5B7A8C]">Dibayar</span>
                <span className="font-bold">{formatRupiah(sale.paid_amount)}</span>
              </div>
              {Number(sale.remaining_debt) > 0 && (
                <div className="flex justify-between font-bold text-[#EF4444]">
                  <span>Sisa Piutang</span>
                  <span>{formatRupiah(sale.remaining_debt)}</span>
                </div>
              )}
              {sale.due_date && Number(sale.remaining_debt) > 0 && (
                <div className="flex justify-between text-[10px] text-[#5B7A8C]">
                  <span>Jatuh Tempo</span>
                  <span>{sale.due_date}</span>
                </div>
              )}
              {sale.has_shipping && (
                <div className="mt-1.5 space-y-0.5 border-t border-dashed border-[#D6EBF7] pt-1 text-[10px] text-[#5B7A8C]">
                  <div className="flex justify-between gap-2">
                    <span>Pengiriman</span>
                    <span className="font-semibold text-[#063A5E]">
                      {sale.shipping_provider || 'Ekspedisi'}
                    </span>
                  </div>
                  {sale.shipping_date && (
                    <div className="flex justify-between gap-2">
                      <span>Tgl Dikirim</span>
                      <span>{sale.shipping_date}</span>
                    </div>
                  )}
                  {sale.estimated_arrival_date && (
                    <div className="flex justify-between gap-2">
                      <span>Est. Sampai</span>
                      <span>
                        {sale.estimated_arrival_date}
                        {typeof sale.estimated_shipping_days === 'number'
                          ? ` (${sale.estimated_shipping_days} hr)`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {settings.receipt_footer_note && (
              <>
                <div className="my-2 border-t border-dashed border-[#9CC5DE]" />
                <p className="text-center text-[10px] leading-snug text-[#5B7A8C]">
                  {settings.receipt_footer_note}
                </p>
              </>
            )}
          </div>

          {sale.shipping_receipt_url && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-white px-2.5 py-2 print:hidden">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#063A5E]">
                  Lampiran Resi Pengiriman
                </p>
                <p className="text-[10px] text-[#5B7A8C]">
                  Ketuk foto resi di samping untuk memperbesar.
                </p>
              </div>
              <AttachmentThumbnail
                url={sale.shipping_receipt_url}
                label={`Resi ${sale.invoice_number}`}
                onOpen={(url, title) => setPreviewImg({ url, title })}
              />
            </div>
          )}
        </div>

        {waNotice && (
          <p className="rounded-[10px] bg-[var(--aqua-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--blue-deep)]">
            {waNotice}
          </p>
        )}

        {/* 3 Tombol Aksi */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="pond-btn-secondary flex min-h-[42px] items-center justify-center px-3 text-[12.5px]"
          >
            Cetak Struk
          </button>
          <button
            type="button"
            onClick={() => void handleSendWa()}
            className="pond-btn-primary flex min-h-[42px] items-center justify-center px-3 text-[12.5px]"
          >
            Kirim Nota WA
          </button>
          <button
            type="button"
            onClick={() => (onPrimaryAction ? onPrimaryAction() : onClose())}
            className="flex min-h-[42px] items-center justify-center rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12.5px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
          >
            {primaryActionLabel}
          </button>
        </div>
      </div>

      <ImagePreviewLightbox
        open={previewImg !== null}
        imageUrl={previewImg?.url || ''}
        title={previewImg?.title}
        onClose={() => setPreviewImg(null)}
      />
    </BottomSheetModal>
  )
}

interface QrisDisplayModalProps {
  open: boolean
  farmName: string
  qrisUrl: string
  grandTotalCents: number
  onClose: () => void
}

export function QrisDisplayModal({
  open,
  farmName,
  qrisUrl,
  grandTotalCents,
  onClose,
}: QrisDisplayModalProps) {
  return (
    <BottomSheetModal open={open} title={`Scan QRIS — ${farmName}`} onClose={onClose}>
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="w-full rounded-[14px] bg-[var(--aqua-soft)] p-3">
          <p className="pond-meta font-semibold text-[var(--blue-deep)]">
            Total yang Harus Dibayar Pembeli
          </p>
          <p className="mt-0.5 text-[24px] font-extrabold text-[var(--blue-deep)]">
            {formatRupiah(grandTotalCents / 100)}
          </p>
        </div>

        {qrisUrl ? (
          <img
            src={qrisUrl}
            alt="QRIS Pembayaran Farm"
            className="max-h-[340px] w-full max-w-[280px] rounded-[14px] border border-[var(--border)] bg-white object-contain p-2 shadow-sm"
          />
        ) : (
          <div className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-4 text-[12px] text-[var(--text-muted)]">
            Gambar QRIS statis belum diunggah. Pemilik farm dapat mengunggah gambar QRIS di menu{' '}
            <strong className="text-[var(--blue-navy-text)]">Pengaturan &rarr; Pembayaran &amp; Kas</strong>.
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="pond-btn-primary w-full min-h-[44px] px-4 text-[13px]"
        >
          Selesai Tampilkan QRIS
        </button>
      </div>
    </BottomSheetModal>
  )
}
