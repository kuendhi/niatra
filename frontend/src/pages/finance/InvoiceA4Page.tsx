import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import { buildInvoicePaymentInfoLines, type InvoicePaymentShareInfo } from '../../services/invoiceService'
import {
  getRecurringInvoiceDetail,
  type RecurringInvoiceDocumentDto,
} from '../../services/recurringService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { buildRecurringInvoiceA4PdfBlob } from '../../utils/a4ReceiptPdfBuilder'
import {
  isRunningInsideNiatraApp,
  savePdfDocumentWithFeedback,
} from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import {
  getBrandInitials,
  resolveEffectiveSigner,
  resolveOutletOrVendorLogoUrl,
  sanitizeUniversalFooterNote,
} from '../../utils/media'
import { A4FormalSignatureBlock } from '../../components/A4FormalSignatureBlock'
import { terbilangRupiah } from '../../utils/terbilang'

function buildWhatsappDocumentLink(
  doc: RecurringInvoiceDocumentDto,
  paymentInfo?: InvoicePaymentShareInfo | null,
): string {
  const { invoice, company, customer } = doc
  const statusLabel = invoice.status === 'paid' ? 'LUNAS' : 'BELUM LUNAS'
  const lines = [
    `*${company.farm_name}*`,
    `Dokumen: *${invoice.invoice_number}*`,
    `Perihal: ${invoice.title} (${invoice.period_label})`,
    `Nominal: *${formatRupiah(invoice.grand_total)}*`,
    `Status: *${statusLabel}*`,
    invoice.status === 'unpaid' ? `Jatuh Tempo: ${formatTanggalId(invoice.due_date)}` : '',
  ].filter(Boolean)

  if (invoice.invoice_type === 'income' && invoice.status !== 'paid') {
    const channelLines = buildInvoicePaymentInfoLines({
      ...(paymentInfo || {}),
      paymentAccounts:
        paymentInfo?.paymentAccounts && paymentInfo.paymentAccounts.length > 0
          ? paymentInfo.paymentAccounts
          : doc.payment_accounts,
    })
    if (channelLines.length > 0) {
      lines.push('', '*Info Cara Pembayaran:*', ...channelLines)
    }
  }

  const text = encodeURIComponent(lines.join('\n'))
  const rawPhone = (customer?.whatsapp || '').replace(/\D/g, '')
  if (rawPhone) {
    const normalized = rawPhone.startsWith('0') ? `62${rawPhone.slice(1)}` : rawPhone
    return `https://wa.me/${normalized}?text=${text}`
  }
  return `https://wa.me/?text=${text}`
}

export function InvoiceA4Page() {
  const { publicId } = useParams<{ publicId: string }>()
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')
  const canEdit = canAccess('finance_sak', 'create_edit')

  const [doc, setDoc] = useState<RecurringInvoiceDocumentDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [savingPdf, setSavingPdf] = useState(false)
  const [pdfNotice, setPdfNotice] = useState('')
  const [logoBroken, setLogoBroken] = useState(false)

  useEffect(() => {
    if (!canView || !publicId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setErrorMsg('')
    getRecurringInvoiceDetail(publicId)
      .then((res) => {
        if (!cancelled) setDoc(res)
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat dokumen A4.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [canView, publicId])

  const inv = doc?.invoice
  const company = doc?.company
  const cust = doc?.customer
  const logoSrc = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: company?.logo_url,
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })

  const backTo =
    inv?.invoice_type === 'expense'
      ? '/app/finance/recurring-expenses'
      : '/app/finance/recurring-incomes'

  const docTitle = !inv
    ? 'DOKUMEN KEUANGAN'
    : inv.invoice_type === 'expense'
      ? 'BUKTI PENGELUARAN TETAP'
      : inv.status === 'paid'
        ? 'KUITANSI & INVOICE'
        : 'INVOICE TAGIHAN'

  const isPaid = inv?.status === 'paid'

  return (
    <AppShell title={inv?.invoice_number || 'Dokumen A4'} subtitle="Invoice & Kuitansi Modern">
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
          }
          #niatra-a4-document {
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
        }
      `}</style>

      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Dokumen Keuangan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Action Bar Atas (.no-print) */}
          <div className="no-print pond-card flex flex-wrap items-center justify-between gap-2 p-[8px] sm:p-3">
            <Link
              to={backTo}
              className="pond-btn-secondary inline-flex min-h-[40px] items-center px-3 text-[12px]"
            >
              &larr; Kembali
            </Link>

            {doc && inv && (() => {
              const docPaymentInfo: InvoicePaymentShareInfo = {
                bankName: user?.tenant?.bank_name || null,
                bankAccountNumber: user?.tenant?.bank_account_number || null,
                bankAccountHolder: user?.tenant?.bank_account_holder || null,
                paymentAccounts: doc.payment_accounts,
                hasQris: Boolean(user?.tenant?.qris_image_url),
                qrisImageUrl: user?.tenant?.qris_image_url || null,
                paymentGateways: user?.tenant?.active_payment_gateways || null,
              }
              return (
              <div className="flex flex-wrap items-center gap-[6px]">
                <a
                  href={buildWhatsappDocumentLink(doc, docPaymentInfo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pond-btn-secondary inline-flex min-h-[44px] items-center justify-center px-3 text-[12px]"
                >
                  Kirim ke WhatsApp
                </a>
                {!isPaid && canEdit && (
                  <Link
                    to={`/app/finance/recurring-invoices/${inv.public_id}/pay`}
                    className="pond-btn-secondary inline-flex min-h-[44px] items-center justify-center border-[#0A6EBD] px-3 text-[12px] text-[#0A6EBD]"
                  >
                    Catat Pembayaran
                  </Link>
                )}
                <button
                  type="button"
                  disabled={savingPdf}
                  onClick={async () => {
                    if (!doc || savingPdf) return
                    setSavingPdf(true)
                    setPdfNotice('Menyiapkan file PDF A4...')
                    try {
                      const blob = await buildRecurringInvoiceA4PdfBlob(
                        doc,
                        user?.branch_logo_url || user?.tenant?.logo_url,
                        resolveEffectiveSigner({
                          docSigner: doc.signer_info,
                          user,
                          fallbackName: doc.company.farm_name,
                        }),
                      )
                      const safeNo = (doc.invoice.invoice_number || 'tagihan').replace(
                        /[^a-zA-Z0-9_-]+/g,
                        '_',
                      )
                      const res = await savePdfDocumentWithFeedback(blob, `Tagihan_${safeNo}_A4.pdf`)
                      setPdfNotice(res.message)
                    } catch (err) {
                      setPdfNotice(
                        err instanceof Error ? err.message : 'Gagal menyimpan file PDF A4.',
                      )
                    } finally {
                      setSavingPdf(false)
                    }
                  }}
                  className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[12.5px] font-extrabold text-white shadow-sm hover:bg-[#085A9C] disabled:opacity-60"
                >
                  {savingPdf ? 'Menyimpan PDF...' : 'Simpan PDF (A4)'}
                </button>
                {!isRunningInsideNiatraApp() && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="pond-btn-secondary inline-flex min-h-[44px] items-center justify-center px-3 text-[12px]"
                  >
                    Cetak Langsung
                  </button>
                )}
              </div>
              )
            })()}
          </div>

          {pdfNotice && (
            <div
              role="status"
              className="no-print rounded-[12px] border border-[#2EC5E6]/50 bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#063A5E]"
            >
              {pdfNotice}
            </div>
          )}

          <p className="no-print text-center text-[11px] font-medium text-[var(--text-muted)] lg:hidden">
            Pratinjau menyesuaikan layar HP — saat klik Cetak / Simpan PDF otomatis berukuran A4 penuh.
          </p>

          {errorMsg && (
            <div className="no-print rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan dokumen A4 formal..." />
          ) : !doc || !inv || !company ? (
            <div className="pond-card p-6 text-center text-[var(--text-muted)]">
              Dokumen tidak ditemukan.
            </div>
          ) : (
            <article
              id="niatra-a4-document"
              className="relative mx-auto w-full max-w-[210mm] overflow-hidden rounded-[8px] border border-[#D6EBF7] bg-white p-4 font-['Barlow',sans-serif] text-[#0B2A3F] shadow-[0_6px_28px_rgba(6,58,94,0.10)] sm:p-8 lg:min-h-[297mm] lg:p-[14mm]"
            >
              {/* Kop Dokumen Modern */}
              <header className="flex flex-col justify-between gap-4 border-b-[3px] border-[#063A5E] pb-4 sm:flex-row sm:items-start">
                <div className="flex items-start gap-3">
                  {logoSrc && !logoBroken ? (
                    <img
                      src={logoSrc}
                      alt={company.farm_name}
                      onError={() => setLogoBroken(true)}
                      className="h-14 w-14 shrink-0 rounded-[8px] border border-[#D6EBF7] bg-white p-1 object-contain"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[#D6EBF7] bg-[#063A5E] text-[18px] font-extrabold text-white">
                      {getBrandInitials(company.farm_name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h1 className="text-[20px] font-extrabold tracking-tight text-[#063A5E]">
                      {company.farm_name}
                    </h1>
                    {(company.address || company.city) && (
                      <p className="mt-0.5 text-[12px] leading-snug text-[#476B84]">
                        {[company.address, company.city].filter(Boolean).join(', ')}
                      </p>
                    )}
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11.5px] font-medium text-[#476B84]">
                      {company.whatsapp && <span>WA: {company.whatsapp}</span>}
                      {company.is_pkp && company.npwp_number && (
                        <span>NPWP: {company.npwp_number}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 sm:text-right">
                  <h2 className="text-[20px] font-extrabold tracking-wide text-[#063A5E] sm:text-[22px]">
                    {docTitle}
                  </h2>
                  <p className="mt-1 text-[13px] font-extrabold text-[#0A6EBD]">
                    No. {inv.invoice_number}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#476B84]">
                    Tanggal Terbit: <strong className="text-[#0B2A3F]">{formatTanggalId(inv.issue_date)}</strong>
                  </p>
                  <p className="text-[11.5px] text-[#476B84]">
                    Jatuh Tempo: <strong className="text-[#0B2A3F]">{formatTanggalId(inv.due_date)}</strong>
                  </p>
                  <div className="mt-1.5">
                    <span
                      className={`inline-block rounded-full px-3 py-0.5 text-[11px] font-extrabold tracking-wide ${
                        isPaid
                          ? 'bg-[#0A6EBD] text-white'
                          : 'bg-[#FEE2E2] text-[#EF4444]'
                      }`}
                    >
                      {isPaid ? 'LUNAS' : 'BELUM LUNAS'}
                    </span>
                  </div>
                </div>
              </header>

              {/* Blok Informasi Pihak Terkait & Periode */}
              <section className="mt-5 grid grid-cols-1 gap-4 rounded-[10px] border border-[#D6EBF7] bg-[#F4FAFE] p-3.5 sm:grid-cols-2">
                <div>
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                    {inv.invoice_type === 'income' ? 'Ditagihkan Kepada' : 'Dibayarkan Kepada'}
                  </p>
                  <p className="mt-1 text-[14.5px] font-extrabold text-[#063A5E]">
                    {inv.counterparty_name}
                  </p>
                  {cust?.company_name && (
                    <p className="text-[12px] font-semibold text-[#0B2A3F]">{cust.company_name}</p>
                  )}
                  {(cust?.address || cust?.city) && (
                    <p className="mt-0.5 text-[12px] text-[#476B84]">
                      {[cust.address, cust.city].filter(Boolean).join(', ')}
                    </p>
                  )}
                  {cust?.whatsapp && (
                    <p className="mt-0.5 text-[12px] text-[#476B84]">WA: {cust.whatsapp}</p>
                  )}
                </div>

                <div className="space-y-1 text-[12px] sm:text-right">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                    Rincian Periode &amp; Akun SAK
                  </p>
                  <p className="text-[#476B84]">
                    Periode Tagihan: <strong className="text-[#063A5E]">{inv.period_label}</strong>
                  </p>
                  <p className="text-[#476B84]">
                    Kategori SAK:{' '}
                    <strong className="text-[#0B2A3F]">
                      {inv.category_account_code} {inv.category_name || ''}
                    </strong>
                  </p>
                  {isPaid && inv.payment_method && (
                    <p className="text-[#0A6EBD]">
                      Metode Pelunasan:{' '}
                      <strong>
                        {paymentMethodLabel(inv.payment_method)}
                        {inv.paid_at ? ` (${formatTanggalId(inv.paid_at)})` : ''}
                      </strong>
                    </p>
                  )}
                </div>
              </section>

              {/* Tabel Rincian Modern */}
              <section className="mt-5 overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="bg-[#063A5E] text-white">
                      <th className="w-10 px-3 py-2.5 font-bold">No</th>
                      <th className="px-3 py-2.5 font-bold">Deskripsi Layanan / Keterangan</th>
                      <th className="px-3 py-2.5 font-bold">Periode</th>
                      <th className="px-3 py-2.5 text-right font-bold">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-[#D6EBF7] bg-white">
                      <td className="px-3 py-3 align-top font-bold text-[#476B84]">1</td>
                      <td className="px-3 py-3 align-top">
                        <p className="font-extrabold text-[#0B2A3F]">{inv.title}</p>
                        {inv.description && (
                          <p className="mt-0.5 text-[11.5px] leading-snug text-[#476B84]">
                            {inv.description}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top font-semibold text-[#063A5E]">
                        {inv.period_label}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-bold tabular-nums text-[#0B2A3F]">
                        {formatRupiah(inv.subtotal_amount)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>

              {/* Blok Total & Terbilang */}
              <section className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="space-y-3 sm:col-span-7">
                  <div className="rounded-[10px] border border-[#D6EBF7] bg-[#F4FAFE] p-3">
                    <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                      Terbilang
                    </p>
                    <p className="mt-1 text-[13px] font-bold italic text-[#063A5E]">
                      &ldquo;{terbilangRupiah(inv.grand_total)}&rdquo;
                    </p>
                  </div>

                  {inv.invoice_type === 'income' &&
                    !isPaid &&
                    (doc.payment_accounts.length > 0 ||
                      Boolean(user?.tenant?.qris_image_url) ||
                      (user?.tenant?.active_payment_gateways?.length || 0) > 0) && (
                    <div className="rounded-[10px] border border-[#D6EBF7] bg-white p-3">
                      <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#063A5E]">
                        Informasi Cara Pembayaran
                      </p>
                      {doc.payment_accounts.length > 0 && (
                        <ul className="mt-1 space-y-1 text-[12px] text-[#0B2A3F]">
                          {doc.payment_accounts.map((acc) => (
                            <li key={acc.public_id} className="font-semibold">
                              <span className="text-[#0A6EBD]">{acc.bank_name}</span> ·{' '}
                              <span className="font-extrabold">{acc.account_number}</span> a.n.{' '}
                              {acc.account_holder}
                            </li>
                          ))}
                        </ul>
                      )}
                      {user?.tenant?.qris_image_url && (
                        <p className="mt-1 text-[11.5px] font-semibold text-[#063A5E]">
                          QRIS Outlet: Tersedia QRIS Statis di Pengaturan Outlet
                        </p>
                      )}
                      {user?.tenant?.active_payment_gateways &&
                        user.tenant.active_payment_gateways.length > 0 && (
                        <p className="mt-1 text-[11.5px] font-semibold text-[#0A6EBD]">
                          Payment Gateway Aktif:{' '}
                          {user.tenant.active_payment_gateways
                            .map((gw) => gw.display_name)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  )}

                  {inv.payment_notes && (
                    <p className="text-[11.5px] text-[#476B84]">
                      Catatan Pelunasan: <strong className="text-[#0B2A3F]">{inv.payment_notes}</strong>
                    </p>
                  )}
                </div>

                <div className="sm:col-span-5">
                  <div className="overflow-hidden rounded-[10px] border border-[#D6EBF7]">
                    <div className="flex justify-between px-3 py-2 text-[12.5px]">
                      <span className="text-[#476B84]">Subtotal</span>
                      <span className="font-bold tabular-nums">{formatRupiah(inv.subtotal_amount)}</span>
                    </div>
                    {inv.is_pkp_applied && (
                      <div className="flex justify-between border-t border-[#EAF4FA] px-3 py-2 text-[12.5px]">
                        <span className="text-[#476B84]">PPN ({inv.tax_percent}%)</span>
                        <span className="font-bold tabular-nums">{formatRupiah(inv.tax_amount)}</span>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between border-t border-[#D6EBF7] bg-[#E6F4FB] px-3 py-3 text-[#063A5E]">
                      <span className="text-[12px] font-extrabold uppercase">
                        {isPaid ? 'Total Bayar' : 'Total Tagihan'}
                      </span>
                      <span className="text-[18px] font-extrabold tabular-nums">
                        {formatRupiah(inv.grand_total)}
                      </span>
                    </div>
                  </div>

                  {/* Stempel Digital Modern LUNAS */}
                  {isPaid && (
                    <div className="mt-4 flex justify-end">
                      <div
                        data-testid="a4-paid-stamp"
                        className="-rotate-6 rounded-[8px] border-4 border-double border-[#0A6EBD] bg-[#E6F4FB]/40 px-4 py-1.5 text-center text-[#0A6EBD]"
                      >
                        <p className="text-[16px] font-extrabold tracking-widest leading-none">
                          LUNAS
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold">
                          {formatTanggalId(inv.paid_at || inv.issue_date)} ·{' '}
                          {inv.payment_method ? paymentMethodLabel(inv.payment_method) : 'Kas'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Kolom Pengesahan & Footer Formal */}
              <footer className="mt-10 border-t border-[#D6EBF7] pt-6 break-inside-avoid">
                <div className="grid grid-cols-1 gap-6 text-[12px] sm:grid-cols-2 sm:items-end">
                  <div className="text-center">
                    <p className="font-semibold text-[#476B84]">
                      {inv.invoice_type === 'income' ? 'Penerima / Pelanggan' : 'Pihak Penerima'}
                    </p>
                    <div className="h-16" />
                    <p className="mx-auto max-w-[180px] border-t border-[#94B4C7] pt-1 font-bold text-[#0B2A3F]">
                      {inv.counterparty_name}
                    </p>
                  </div>
                  <div className="flex justify-center sm:justify-end">
                    <A4FormalSignatureBlock
                      className="!mt-0"
                      signer={resolveEffectiveSigner({
                        docSigner: doc.signer_info,
                        user,
                        fallbackName: company.farm_name,
                      })}
                      docMeta={{
                        docType: 'recurring_invoice',
                        docNumber: inv.invoice_number,
                        docPublicId: inv.public_id,
                        docDate: inv.issue_date,
                      }}
                      city={company.city}
                      vendorName={company.farm_name}
                    />
                  </div>
                </div>

                {company.receipt_footer_note && (
                  <p className="mt-4 text-center text-[11px] text-[#476B84]">
                    {sanitizeUniversalFooterNote(company.receipt_footer_note)}
                  </p>
                )}
                <p className="mt-2 text-center text-[10.5px] font-medium text-[#5B7A8C]">
                  Dokumen ini diterbitkan secara elektronik oleh sistem akuntansi Niatra.
                </p>
              </footer>
            </article>
          )}
        </div>
      )}
    </AppShell>
  )
}
