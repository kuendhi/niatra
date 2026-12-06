import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import {
  RECURRING_FREQUENCY_LABELS,
  buildInvoiceThermalReceiptPayload,
  type CustomerInvoiceDto,
} from '../../services/invoiceService'
import { triggerReceiptPrint, type PosBootstrapReceiptSettings } from '../../services/posService'
import { buildQrSvgModel } from '../../utils/barcodeQrSvg'
import { formatRupiah } from '../../utils/formatters'
import { resolveMediaUrl } from '../../utils/media'
import { terbilangRupiah } from '../../utils/terbilang'

export type InvoicePrintMode = 'a4' | 'thermal'

interface InvoiceA4PrintModalProps {
  open: boolean
  mode: InvoicePrintMode
  invoice: CustomerInvoiceDto | null
  settings: PosBootstrapReceiptSettings | null
  fallbackFarmName: string
  onClose: () => void
  onModeChange?: (mode: InvoicePrintMode) => void
  onThermalNotice?: (msg: string) => void
}

function formatDateId(raw: string | null | undefined): string {
  if (!raw) return '-'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim())
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    }
  }
  const dt = new Date(raw)
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
  }
  return raw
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
  onClose,
  onModeChange,
  onThermalNotice,
}: InvoiceA4PrintModalProps) {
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

  const vendorName = settings?.farm_name || fallbackFarmName || 'Niatra Farm'
  const vendorAddress =
    settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = settings?.store_whatsapp || '-'
  const logoSrc = resolveMediaUrl(settings?.logo_url)

  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0
  const isPartial = !isPaid && Number(invoice.paid_amount) > 0
  const statusLabel = isPaid
    ? 'LUNAS (SELESAI)'
    : isPartial
      ? 'CICILAN / DP'
      : 'BELUM LUNAS'
  const paperWidthMm = settings?.receipt_paper_size === '80mm' ? '80mm' : '58mm'

  function handleThermalPrintClick() {
    if (!invoice) return
    const payload = buildInvoiceThermalReceiptPayload(invoice, settings, fallbackFarmName)
    const via = triggerReceiptPrint(payload, (res) => {
      onThermalNotice?.(res.message)
    })
    if (via === 'android') {
      onThermalNotice?.('Mengirim tagihan ke Printer Thermal Android...')
    }
  }

  return createPortal(
    <div
      id="niatra-a4-receipt-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Cetak Tagihan ${invoice.invoice_no}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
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
            width: ${mode === 'thermal' ? paperWidthMm : '100%'} !important;
            max-width: ${mode === 'thermal' ? paperWidthMm : 'none'} !important;
            margin: 0 !important;
            padding: 0 !important;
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
            {mode === 'thermal' ? `Struk Thermal (${paperWidthMm})` : 'Invoice A4 Tagihan'} &bull;{' '}
            {invoice.invoice_no}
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
                className={`min-h-[38px] rounded-[8px] px-3 text-[12px] font-bold transition ${
                  mode === 'a4' ? 'bg-white text-[#063A5E]' : 'text-white hover:bg-white/10'
                }`}
              >
                Format A4
              </button>
              <button
                type="button"
                onClick={() => onModeChange('thermal')}
                className={`min-h-[38px] rounded-[8px] px-3 text-[12px] font-bold transition ${
                  mode === 'thermal' ? 'bg-white text-[#063A5E]' : 'text-white hover:bg-white/10'
                }`}
              >
                Thermal {paperWidthMm}
              </button>
            </div>
          )}

          {mode === 'a4' ? (
            <button
              type="button"
              onClick={() => window.print()}
              data-testid="invoice-a4-print-btn"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#2EC5E6] hover:text-[#063A5E]"
            >
              Cetak / Simpan PDF A4
            </button>
          ) : (
            <button
              type="button"
              onClick={handleThermalPrintClick}
              data-testid="invoice-thermal-print-btn"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#2EC5E6] hover:text-[#063A5E]"
            >
              Cetak Printer Thermal
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/30 bg-white/10 px-4 text-[13px] font-bold text-white hover:bg-white/20"
          >
            Tutup
          </button>
        </div>
      </div>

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
              <p className="text-[13px] font-extrabold uppercase">{vendorName}</p>
              {settings?.farm_address && <p className="text-[10px]">{settings.farm_address}</p>}
              {settings?.receipt_show_whatsapp !== false && settings?.store_whatsapp && (
                <p className="text-[10px]">WA: {settings.store_whatsapp}</p>
              )}
              <p className="mt-1 font-bold">
                {settings?.receipt_header_note || 'TAGIHAN PELANGGAN RESMI'}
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
              <p className="pt-1 text-center font-extrabold">STATUS: {statusLabel}</p>
            </div>

            {invoice.notes && (
              <p className="border-t border-dashed border-[#5B7A8C] pt-1.5 text-[10px]">
                Catatan: {invoice.notes}
              </p>
            )}
            <p className="mt-2 border-t border-dashed border-[#5B7A8C] pt-2 text-center text-[10px]">
              {settings?.receipt_footer_note || 'Terima kasih atas kepercayaan Anda.'}
            </p>
          </article>
        ) : (
          <article className="niatra-invoice-a4-sheet mx-auto w-full max-w-[794px] rounded-[12px] border border-[#D6EBF7] bg-white p-5 text-[#0B2A3F] shadow-xl lg:p-9">
            {/* Kop Dokumen + QR */}
            <header className="flex flex-col justify-between gap-4 border-b-2 border-[#063A5E] pb-4 sm:flex-row sm:items-start">
              <div className="flex items-start gap-3">
                {logoSrc && (
                  <img
                    src={logoSrc}
                    alt={vendorName}
                    className="h-14 w-14 shrink-0 rounded-[10px] border border-[#D6EBF7] object-cover"
                  />
                )}
                <div>
                  <h1 className="text-[19px] font-extrabold uppercase tracking-tight text-[#063A5E]">
                    {vendorName}
                  </h1>
                  <p className="mt-0.5 max-w-[360px] text-[11.5px] leading-snug text-[#476B84]">
                    {vendorAddress}
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-semibold text-[#063A5E]">
                    WhatsApp / Telp: {vendorPhone}
                  </p>
                </div>
              </div>

              <div className="flex items-start justify-between gap-3 sm:justify-end">
                <div className="sm:text-right">
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#0A6EBD]">
                    TAGIHAN PELANGGAN RESMI
                  </p>
                  <h2 className="mt-0.5 text-[18px] font-extrabold text-[#063A5E]">INVOICE</h2>
                  <p className="text-[12.5px] font-bold text-[#0B2A3F] tabular-nums">
                    {invoice.invoice_no}
                  </p>
                  <span
                    className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                      isPaid
                        ? 'bg-[#D9F0FB] text-[#063A5E]'
                        : isPartial
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-[#FEE2E2] text-[#DC2626]'
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>

                {qrModel.size > 0 && qrModel.pathData && (
                  <div className="shrink-0 rounded-[8px] border border-[#D6EBF7] bg-white p-1.5">
                    <svg
                      aria-label={`QR ${invoice.invoice_no}`}
                      width="68"
                      height="68"
                      viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                    >
                      <rect x="0" y="0" width={qrModel.size} height={qrModel.size} fill="#FFFFFF" />
                      <path d={qrModel.pathData} fill="#063A5E" />
                    </svg>
                  </div>
                )}
              </div>
            </header>

            {/* Metadata Pelanggan & Jadwal */}
            <section className="mt-4 grid grid-cols-1 gap-3 rounded-[10px] border border-[#D6EBF7] bg-[#EFF8FD] p-3.5 sm:grid-cols-2">
              <div className="space-y-1 text-[12px]">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#5B7A8C]">
                  Ditagihkan Kepada
                </p>
                <p className="text-[14px] font-extrabold text-[#063A5E]">
                  {invoice.customer_name}
                </p>
                {invoice.customer_whatsapp && (
                  <p className="text-[#476B84]">WA: {invoice.customer_whatsapp}</p>
                )}
              </div>

              <div className="space-y-1 text-[12px] sm:text-right">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#5B7A8C]">
                  Detail Penagihan
                </p>
                <p>
                  Tanggal Tagihan:{' '}
                  <strong className="text-[#063A5E]">{formatDateId(invoice.invoice_date)}</strong>
                </p>
                <p>
                  Jatuh Tempo:{' '}
                  <strong className={isPaid ? 'text-[#063A5E]' : 'text-[#DC2626]'}>
                    {invoice.due_date ? formatDateId(invoice.due_date) : '-'}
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
              </div>
            </section>

            {/* Tabel Rincian Item Barang / Jasa */}
            <section className="mt-4 overflow-hidden rounded-[10px] border border-[#D6EBF7]">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="bg-[#063A5E] text-white">
                    <th className="px-3 py-2 font-bold">No</th>
                    <th className="px-3 py-2 font-bold">Rincian Item / Jasa</th>
                    <th className="px-3 py-2 font-bold">Sumber</th>
                    <th className="px-3 py-2 text-right font-bold">Qty</th>
                    <th className="px-3 py-2 text-right font-bold">Harga</th>
                    <th className="px-3 py-2 text-right font-bold">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAF4FA]">
                  {invoice.items.map((item, idx) => (
                    <tr key={item.id || idx}>
                      <td className="px-3 py-2 text-[#5B7A8C] tabular-nums">{idx + 1}</td>
                      <td className="px-3 py-2 font-semibold text-[#0B2A3F]">
                        {item.item_name}
                      </td>
                      <td className="px-3 py-2 text-[11px] font-bold text-[#0A6EBD]">
                        {stockBadgeLabel(item.stock_action)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {Number(item.qty)} {item.unit}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatRupiah(item.unit_price)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-[#063A5E] tabular-nums">
                        {formatRupiah(item.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Ringkasan Nominal & Terbilang */}
            <section className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-2 sm:col-span-7">
                <div className="rounded-[10px] border border-[#D6EBF7] bg-[#EFF8FD] p-3">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#5B7A8C]">
                    Terbilang
                  </p>
                  <p className="mt-0.5 text-[12px] font-bold italic text-[#063A5E]">
                    {terbilangRupiah(invoice.total_amount)}
                  </p>
                </div>
                {invoice.notes && (
                  <div className="rounded-[10px] border border-[#D6EBF7] bg-white p-3">
                    <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#5B7A8C]">
                      Catatan
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[12px] text-[#0B2A3F]">
                      {invoice.notes}
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-[10px] border border-[#0A6EBD]/30 bg-white p-3.5 sm:col-span-5">
                <div className="space-y-1.5 text-[12px] tabular-nums">
                  <div className="flex justify-between font-bold">
                    <span className="text-[#5B7A8C]">Total Tagihan</span>
                    <span className="text-[14px] font-extrabold text-[#063A5E]">
                      {formatRupiah(invoice.total_amount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B7A8C]">Sudah Dibayar</span>
                    <span className="font-bold text-[#0A6EBD]">
                      {formatRupiah(invoice.paid_amount)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#D6EBF7] pt-2 text-[13px] font-extrabold">
                    <span className={isPaid ? 'text-[#063A5E]' : 'text-[#DC2626]'}>
                      Sisa Belum Lunas
                    </span>
                    <span className={isPaid ? 'text-[#063A5E]' : 'text-[#DC2626]'}>
                      {formatRupiah(invoice.remaining_amount)}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </article>
        )}
      </div>
    </div>,
    document.body,
  )
}
