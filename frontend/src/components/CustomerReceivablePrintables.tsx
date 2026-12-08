import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type CustomerPosVendorInfoDto,
  type CustomerReceivableDetailRowDto,
} from '../services/customerService'
import { triggerReceiptPrint, type PosSaleDto } from '../services/posService'
import { useAuth } from '../stores/authStore'
import { buildCustomerReceivableA4PdfBlob } from '../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../utils/androidBridge'
import { buildQrSvgModel } from '../utils/barcodeQrSvg'
import { formatRupiah, normalizeWhatsappNumber } from '../utils/formatters'
import {
  getBrandInitials,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
} from '../utils/media'
import { A4FormalSignatureBlock } from './A4FormalSignatureBlock'
import { terbilangRupiah } from '../utils/terbilang'
import { formatDueDateShort, formatDueStatusText } from './CustomerCreditBanner'

export function buildCustomerReceivableWhatsappUrl(
  row: CustomerReceivableDetailRowDto,
  vendorInfo?: CustomerPosVendorInfoDto | null,
): string {
  const vendorName = vendorInfo?.name || 'Usaha Niatra'
  const dueText = formatDueStatusText(
    row.nearest_due_date,
    row.max_overdue_days,
    row.days_until_due,
  )

  const invLines = row.unpaid_invoices.map((inv) => {
    const itemsStr = inv.items_summary
      .map((it) => `${it.item_name} (${it.qty} ${it.unit})`)
      .join(', ')
    return `- ${inv.invoice_no}: Sisa *${formatRupiah(inv.remaining_debt)}*${
      inv.due_date ? ` (Tempo ${formatDueDateShort(inv.due_date)})` : ''
    }${itemsStr ? `\n  Item: ${itemsStr}` : ''}`
  })

  const lines = [
    `*${vendorName}*`,
    `Halo *${row.name}*${row.company_name ? ` (${row.company_name})` : ''},`,
    `Berikut rincian piutang / sisa tagihan Anda:`,
    `Total Sisa Hutang: *${formatRupiah(row.total_debt)}*`,
    `Status Kolektibilitas: *${row.collectibility_label}*`,
    `Jadwal Jatuh Tempo: ${dueText}`,
    ...(invLines.length > 0 ? ['Rincian Nota & Item:', ...invLines] : []),
    `Mohon konfirmasi pelunasan atau pembayaran melalui rekening kami. Terima kasih.`,
  ].filter(Boolean)

  const text = encodeURIComponent(lines.join('\n'))
  const phoneNormalized = normalizeWhatsappNumber(row.phone)
  return phoneNormalized
    ? `https://wa.me/${phoneNormalized}?text=${text}`
    : `https://wa.me/?text=${text}`
}

export function triggerCustomerReceivableThermal(
  row: CustomerReceivableDetailRowDto,
  vendorInfo: CustomerPosVendorInfoDto | null,
  onAndroidResult?: (message: string, isError?: boolean) => void,
): 'android' | 'browser' {
  const primaryInv = row.unpaid_invoices[0]
  const refInvoiceNo = primaryInv?.invoice_no || `PIUTANG-${row.name.slice(0, 8).toUpperCase()}`
  const mergedItems = row.unpaid_invoices.flatMap((inv, invIdx) =>
    inv.items_summary.map((it, idx) => ({
      id: invIdx * 100 + idx + 1,
      source_mode: 'direct' as const,
      koi_item_id: null,
      warehouse_id: null,
      item_name: `${it.item_name} (${inv.invoice_no})`,
      qty: it.qty,
      unit_hpp: null,
      unit_price: it.subtotal,
      subtotal_hpp: null,
      subtotal_price: it.subtotal,
    })),
  )

  const syntheticSale: PosSaleDto = {
    public_id: row.customer_public_id,
    branch_id: '',
    client_request_id: row.customer_public_id,
    invoice_number: refInvoiceNo,
    invoice_no: refInvoiceNo,
    transaction_code: refInvoiceNo,
    sale_date: primaryInv?.transaction_date || new Date().toISOString(),
    customer_name: row.name,
    customer_whatsapp: row.phone,
    shipping_address: row.address,
    shipping_provider: null,
    shipping_fee: '0.00',
    packing_name: null,
    packing_fee: '0.00',
    subtotal_sales: row.total_spent,
    discount_amount: '0.00',
    dpp_amount: row.total_spent,
    is_pkp_applied: false,
    tax_percent: '0.00',
    tax_amount: '0.00',
    grand_total: row.total_spent,
    total_hpp: null,
    gross_profit: null,
    payment_method: 'tempo',
    payment_account_id: null,
    paid_amount: row.total_paid,
    remaining_debt: row.total_debt,
    due_date: row.nearest_due_date,
    payment_status: Number(row.total_paid || 0) > 0 ? 'partial' : 'unpaid',
    notes: `${row.collectibility_label}`,
    whatsapp_receipt_text: '',
    can_view_cost: false,
    items: mergedItems,
    created_at: new Date().toISOString(),
  }

  return triggerReceiptPrint(
    {
      paperSize: '58mm',
      farmName: vendorInfo?.name || 'Usaha Niatra',
      farmAddress: vendorInfo?.address ?? null,
      storeWhatsapp: vendorInfo?.whatsapp ?? vendorInfo?.phone ?? null,
      show_whatsapp: Boolean(vendorInfo?.whatsapp || vendorInfo?.phone),
      headerNote: `TAGIHAN PIUTANG (${row.collectibility_badge})`,
      footerNote: `Jatuh tempo terdekat: ${formatDueDateShort(row.nearest_due_date)}`,
      sale: syntheticSale,
    },
    (res) => {
      onAndroidResult?.(res.message, !res.success)
    },
  )
}

export function CustomerReceivableA4PrintModal({
  open,
  row,
  vendorInfo,
  onClose,
}: {
  open: boolean
  row: CustomerReceivableDetailRowDto | null
  vendorInfo?: CustomerPosVendorInfoDto | null
  onClose: () => void
}) {
  const { user } = useAuth()
  const [savingPdf, setSavingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    setPdfNotice('')
    setLogoBroken(false)
  }, [open, row?.customer_public_id, vendorInfo?.logo_url, user?.branch_logo_url, user?.tenant?.logo_url])

  useEffect(() => {
    if (!open || !row) return undefined
    document.body.classList.add('niatra-rec-a4-active')
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.classList.remove('niatra-rec-a4-active')
      window.removeEventListener('keydown', handleKey)
    }
  }, [open, row, onClose])

  const docCode = row?.unpaid_invoices[0]?.invoice_no || row?.customer_public_id || ''
  const qrModel = useMemo(() => buildQrSvgModel(docCode), [docCode])

  if (!open || !row || typeof document === 'undefined') return null

  const vendorName = vendorInfo?.name || 'Usaha Niatra'
  const vendorAddr = vendorInfo?.address || 'Alamat usaha belum diisi'
  const vendorPhone = vendorInfo?.whatsapp || vendorInfo?.phone || '-'
  const logoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: vendorInfo?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })

  return createPortal(
    <div
      id="niatra-rec-a4-portal"
      role="dialog"
      aria-modal="true"
      aria-label={`Rekap Piutang A4 ${row.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#063A5E]/75 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
          }
          body.niatra-rec-a4-active > *:not(#niatra-rec-a4-portal) {
            display: none !important;
          }
          body.niatra-rec-a4-active #niatra-rec-a4-portal {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.niatra-rec-a4-active #niatra-rec-a4-toolbar {
            display: none !important;
          }
          body.niatra-rec-a4-active #niatra-rec-a4-scroll {
            padding: 0 !important;
            overflow: visible !important;
            display: block !important;
          }
          body.niatra-rec-a4-active #niatra-rec-a4-sheet {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
        }
      `}</style>

      <div
        id="niatra-rec-a4-toolbar"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#063A5E] px-3 py-2.5 text-white sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-extrabold">
            Pratinjau Rekap Piutang Pelanggan · A4 (210 × 297 mm)
          </p>
          <p className="truncate text-[11px] text-[#BEE6FA]">
            {row.name} · Sisa Hutang {formatRupiah(row.total_debt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingPdf}
            data-testid="receivable-a4-print-btn"
            onClick={async () => {
              if (!row || savingPdf) return
              setSavingPdf(true)
              setPdfNotice('Menyiapkan file PDF rekap piutang A4...')
              try {
                const blob = await buildCustomerReceivableA4PdfBlob(
                  row,
                  vendorInfo,
                  user?.branch_logo_url || user?.tenant?.logo_url,
                  resolveEffectiveSigner({
                    user,
                    fallbackName: vendorName,
                  }),
                )
                const safeSlug = row.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'pelanggan'
                const res = await savePdfDocumentWithFeedback(blob, `Piutang_${safeSlug}_A4.pdf`)
                setPdfNotice(res.message)
              } catch (err) {
                setPdfNotice(
                  err instanceof Error ? err.message : 'Gagal menyimpan file PDF A4.',
                )
              } finally {
                setSavingPdf(false)
              }
            }}
            className="min-h-[44px] rounded-[10px] bg-[#0A6EBD] px-3.5 text-[12.5px] font-extrabold text-white hover:bg-[#1982D6] disabled:opacity-60"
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

      <div
        id="niatra-rec-a4-scroll"
        onClick={(e) => e.stopPropagation()}
        className="flex-1 overflow-auto p-3 sm:p-6"
      >
        <div
          id="niatra-rec-a4-sheet"
          className="mx-auto flex w-full max-w-[794px] flex-col gap-4 rounded-[12px] border border-[#0B2A3F]/20 bg-white p-6 text-[#0B2A3F] shadow-xl sm:p-8"
        >
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#063A5E] pb-4">
            <div className="flex items-start gap-3">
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
              <div>
                <span className="inline-block rounded-[4px] bg-[#063A5E] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                  REKAP TAGIHAN PIUTANG
                </span>
                <h1 className="mt-1.5 text-[19px] font-extrabold text-[#0B2A3F]">
                  {vendorName}
                </h1>
                <p className="text-[11.5px] text-[#486581]">{vendorAddr}</p>
                <p className="text-[11.5px] font-semibold text-[#0A6EBD]">
                  Telp/WA: {vendorPhone}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-[10px] border border-[#063A5E]/25 bg-[#F8FCFF] p-3">
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase text-[#486581]">
                  Status Kolektibilitas
                </p>
                <p className="text-[12px] font-extrabold text-[#DC2626]">
                  {row.collectibility_label}
                </p>
                <p className="mt-0.5 text-[11px] text-[#486581]">
                  {formatDueStatusText(
                    row.nearest_due_date,
                    row.max_overdue_days,
                    row.days_until_due,
                  )}
                </p>
              </div>
              <svg
                aria-label={`QR Tagihan ${docCode}`}
                viewBox={`0 0 ${qrModel.size} ${qrModel.size}`}
                className="h-[68px] w-[68px] shrink-0"
              >
                <rect width={qrModel.size} height={qrModel.size} fill="#FFFFFF" />
                <path d={qrModel.pathData} fill="#0B2A3F" />
              </svg>
            </div>
          </header>

          <section className="rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] p-3.5 text-[12px]">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <p className="text-[10.5px] font-bold uppercase text-[#063A5E]">
                  Kepada Pelanggan
                </p>
                <p className="text-[15px] font-extrabold text-[#0B2A3F]">{row.name}</p>
                {row.company_name && (
                  <p className="font-semibold text-[#0A6EBD]">{row.company_name}</p>
                )}
                <p className="text-[#486581]">HP/WA: {row.phone || '-'}</p>
              </div>
              <div>
                <p className="text-[10.5px] font-bold uppercase text-[#063A5E]">
                  Alamat &amp; Ringkasan
                </p>
                <p className="text-[#0B2A3F]">{row.address || '-'}</p>
                <p className="mt-1 font-extrabold text-[#DC2626]">
                  Total Sisa Hutang: {formatRupiah(row.total_debt)}
                </p>
                <p className="text-[11px] italic text-[#486581]">
                  Terbilang: &ldquo;{terbilangRupiah(row.total_debt)}&rdquo;
                </p>
              </div>
            </div>
          </section>

          <section className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-y-2 border-[#063A5E] bg-[#EFF8FD] text-[11px] font-extrabold uppercase text-[#063A5E]">
                  <th className="px-2.5 py-2">No. Kuitansi</th>
                  <th className="px-2.5 py-2">Jatuh Tempo</th>
                  <th className="px-2.5 py-2">Item Transaksi Waktu Itu</th>
                  <th className="px-2.5 py-2 text-right">Total Nota</th>
                  <th className="px-2.5 py-2 text-right">Dibayar</th>
                  <th className="px-2.5 py-2 text-right">Sisa Hutang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EDF5]">
                {row.unpaid_invoices.map((inv) => (
                  <tr key={inv.public_id}>
                    <td className="px-2.5 py-2 font-mono font-bold text-[#063A5E]">
                      {inv.invoice_no}
                    </td>
                    <td className="px-2.5 py-2 text-[#0B2A3F]">
                      {formatDueDateShort(inv.due_date)}
                      {inv.overdue_days > 0 && (
                        <span className="block text-[10.5px] font-bold text-[#DC2626]">
                          Lewat {inv.overdue_days} hr
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-[#0B2A3F]">
                      {inv.items_summary.map((it, idx) => (
                        <div key={`${it.item_name}-${idx}`}>
                          • {it.item_name} ({it.qty} {it.unit})
                        </div>
                      ))}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono">
                      {formatRupiah(inv.grand_total)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono text-[#0A6EBD]">
                      {formatRupiah(inv.paid_amount)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono font-extrabold text-[#DC2626]">
                      {formatRupiah(inv.remaining_debt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <A4FormalSignatureBlock
            signer={resolveEffectiveSigner({
              user,
              fallbackName: vendorName,
            })}
            docMeta={{
              docType: 'receivable',
              docNumber: row.unpaid_invoices[0]?.invoice_no || row.customer_public_id.slice(0, 8),
              docPublicId: row.customer_public_id,
            }}
            vendorName={vendorName}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function CustomerReceivableThermalModal({
  open,
  row,
  vendorInfo,
  onClose,
}: {
  open: boolean
  row: CustomerReceivableDetailRowDto | null
  vendorInfo?: CustomerPosVendorInfoDto | null
  onClose: () => void
}) {
  useEffect(() => {
    if (!open || !row) return undefined
    document.body.classList.add('niatra-rec-thermal-active')
    return () => {
      document.body.classList.remove('niatra-rec-thermal-active')
    }
  }, [open, row])

  if (!open || !row || typeof document === 'undefined') return null
  const vendorName = vendorInfo?.name || 'Usaha Niatra'

  return createPortal(
    <div
      id="niatra-rec-thermal-portal"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#063A5E]/70 p-3"
      onClick={onClose}
    >
      <style>{`
        @media print {
          @page {
            size: 80mm auto;
            margin: 4mm;
          }
          body.niatra-rec-thermal-active > *:not(#niatra-rec-thermal-portal) {
            display: none !important;
          }
          body.niatra-rec-thermal-active #niatra-rec-thermal-portal {
            position: static !important;
            background: #ffffff !important;
            padding: 0 !important;
            display: block !important;
          }
          body.niatra-rec-thermal-active .niatra-rec-thermal-noprint {
            display: none !important;
          }
          body.niatra-rec-thermal-active #niatra-rec-thermal-paper {
            border: none !important;
            box-shadow: none !important;
            max-width: 72mm !important;
            margin: 0 !important;
          }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[340px] rounded-[16px] bg-white p-4 shadow-xl"
      >
        <div
          id="niatra-rec-thermal-paper"
          className="mx-auto max-w-[260px] rounded-[10px] border border-[var(--border)] bg-white p-3 font-mono text-[10.5px] text-[#0B2A3F]"
        >
          <p className="text-center text-[12px] font-extrabold uppercase text-[#063A5E]">
            {vendorName}
          </p>
          <p className="mt-0.5 text-center text-[10px] font-bold">
            TAGIHAN PIUTANG PELANGGAN
          </p>
          <div className="my-2 border-t border-dashed border-[#9CC5DE]" />
          <p>
            Nama: <strong>{row.name}</strong>
          </p>
          {row.company_name && <p>Toko: {row.company_name}</p>}
          <p>Status: {row.collectibility_badge}</p>
          <p>Tempo: {formatDueDateShort(row.nearest_due_date)}</p>
          <div className="my-2 border-t border-dashed border-[#9CC5DE]" />
          {row.unpaid_invoices.map((inv) => (
            <div key={inv.public_id} className="mb-1.5">
              <div className="flex justify-between font-bold">
                <span>{inv.invoice_no}</span>
                <span>{formatRupiah(inv.remaining_debt)}</span>
              </div>
              {inv.items_summary.map((it, i) => (
                <p key={`${it.item_name}-${i}`} className="text-[9.5px] text-[#486581]">
                  - {it.item_name} ({it.qty} {it.unit})
                </p>
              ))}
            </div>
          ))}
          <div className="my-2 border-t border-dashed border-[#9CC5DE]" />
          <div className="flex justify-between text-[12px] font-extrabold">
            <span>TOTAL HUTANG</span>
            <span>{formatRupiah(row.total_debt)}</span>
          </div>
        </div>

        <div className="niatra-rec-thermal-noprint mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="pond-btn-primary min-h-[40px] text-[12px]"
          >
            Cetak Thermal
          </button>
          <button
            type="button"
            onClick={onClose}
            className="pond-btn-secondary min-h-[40px] text-[12px]"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
