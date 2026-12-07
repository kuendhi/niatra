import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { PaymentChannelInfoBox } from '../../components/PaymentChannelInfoBox'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import { getDatePresetRange, type CashPaymentMethod } from '../../services/financeService'
import { generateClientRequestId } from '../../services/posService'
import {
  getRecurringInvoiceDetail,
  payRecurringInvoice,
  type RecurringInvoiceDocumentDto,
} from '../../services/recurringService'
import { useAccess } from '../../utils/access'
import { useAuth } from '../../stores/authStore'
import { formatRupiah } from '../../utils/formatters'

export function RecurringInvoicePayPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canEdit = canAccess('finance_sak', 'create_edit')

  const [doc, setDoc] = useState<RecurringInvoiceDocumentDto | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('transfer')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => getDatePresetRange('today').endDate)
  const [paymentNotes, setPaymentNotes] = useState('')
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null)
  const [proofBusy, setProofBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [clientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canEdit || !publicId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    getRecurringInvoiceDetail(publicId)
      .then((res) => {
        if (cancelled) return
        setDoc(res)
        if (res.payment_accounts.length > 0) {
          setSelectedAccountId(res.payment_accounts[0].public_id)
        } else {
          setPaymentMethod('cash')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail tagihan.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [canEdit, publicId])

  const inv = doc?.invoice
  const backPath =
    inv?.invoice_type === 'expense'
      ? '/app/finance/recurring-expenses'
      : '/app/finance/recurring-incomes'

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canEdit || !publicId || !inv || submitting) return
    setErrorMsg('')
    setSubmitting(true)
    try {
      const paid = await payRecurringInvoice(publicId, {
        client_request_id: clientRequestId,
        payment_date: paymentDate,
        payment_method: paymentMethod,
        payment_account_public_id:
          paymentMethod === 'transfer' && selectedAccountId ? selectedAccountId : null,
        payment_notes: paymentNotes.trim() || null,
        attachment_url:
          paymentMethod === 'qris' || paymentMethod === 'transfer' ? attachmentUrl : null,
      })
      navigate(backPath, {
        replace: true,
        state: {
          successMessage: `Tagihan ${paid.invoice_number} (${formatRupiah(paid.grand_total)}) lunas & tercatat ke Jurnal SAK.`,
        },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melunasi tagihan.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Pelunasan Tagihan Tetap" subtitle="Konfirmasi Lunas & Jurnal SAK">
      {!canEdit ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Melunasi Tagihan"
          message="Peran akun Anda belum memiliki izin mencatat pelunasan Keuangan & SAK."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Pelunasan Tagihan Tetap"
            subtitle="Konfirmasi pembayaran otomatis memposting Kas/Bank vs Piutang/Utang ke SAK."
            backTo={backPath}
            backLabel="Kembali ke Daftar"
          />

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {loading ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan rincian tagihan..." />
          ) : !doc || !inv ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Tagihan tidak ditemukan.
            </div>
          ) : (
            <>
              <section className="pond-card flex flex-col gap-1.5 bg-[var(--blue-water-bg-2)] p-3 lg:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="pond-chip bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                    {inv.invoice_number}
                  </span>
                  <span className="pond-meta font-bold text-[var(--blue-deep)]">
                    Periode: {inv.period_label}
                  </span>
                </div>
                <p className="text-[14px] font-extrabold text-[var(--blue-navy-text)]">
                  {inv.title}
                </p>
                <p className="pond-meta text-[var(--blue-deep)]">
                  {inv.invoice_type === 'income' ? 'Pelanggan' : 'Vendor / Penerima'}:{' '}
                  <strong>{inv.counterparty_name}</strong>
                </p>
                <div className="mt-1 flex items-baseline justify-between border-t border-[var(--border)] pt-2">
                  <span className="text-[12.5px] font-bold text-[var(--text-muted)]">
                    Total Tagihan (Grand Total)
                  </span>
                  <span className="text-[20px] font-extrabold text-[#0A6EBD]">
                    {formatRupiah(inv.grand_total)}
                  </span>
                </div>
              </section>

              {inv.status === 'paid' ? (
                <div className="pond-card p-4 text-center">
                  <p className="font-bold text-[#0A6EBD]">Tagihan ini sudah berstatus Lunas.</p>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleSubmit(e)}
                  className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-5"
                >
                  <div>
                    <label
                      htmlFor="pay-rec-date"
                      className="pond-meta font-bold text-[var(--blue-navy-text)]"
                    >
                      Tanggal Pembayaran
                    </label>
                    <input
                      id="pay-rec-date"
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="pond-input mt-0.5 w-full px-3"
                    />
                  </div>

                  <div>
                    <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                      Metode Pembayaran
                    </p>
                    <div className="mt-1 grid grid-cols-2 gap-[6px] sm:grid-cols-4">
                      {(['cash', 'transfer', 'qris', 'payment_gateway'] as CashPaymentMethod[]).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`min-h-[44px] rounded-[10px] border px-2 text-[12px] font-bold transition ${
                            paymentMethod === method
                              ? 'border-[var(--blue-pond)] bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                              : 'border-[var(--border)] bg-white text-[var(--text-muted)]'
                          }`}
                        >
                          {paymentMethodLabel(method)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {paymentMethod === 'transfer' && doc.payment_accounts.length > 0 && (
                    <div>
                      <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Pilih Rekening Bank
                      </p>
                      <div className="mt-1 flex flex-wrap gap-[6px]">
                        {doc.payment_accounts.map((acc) => (
                          <button
                            key={acc.public_id}
                            type="button"
                            onClick={() => setSelectedAccountId(acc.public_id)}
                            className={`pond-chip border px-2.5 py-1 text-[11px] font-bold ${
                              selectedAccountId === acc.public_id
                                ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                                : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                            }`}
                          >
                            {acc.bank_name} · {acc.account_number}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(paymentMethod === 'qris' ||
                    paymentMethod === 'transfer' ||
                    paymentMethod === 'payment_gateway') && (() => {
                    const selectedAcc =
                      doc.payment_accounts.find((acc) => acc.public_id === selectedAccountId) ??
                      doc.payment_accounts[0] ??
                      null
                    return (
                      <PaymentChannelInfoBox
                        method={paymentMethod}
                        qrisImageUrl={user?.tenant?.qris_image_url || null}
                        bankName={selectedAcc?.bank_name || user?.tenant?.bank_name || null}
                        bankAccountNumber={
                          selectedAcc?.account_number || user?.tenant?.bank_account_number || null
                        }
                        bankAccountHolder={
                          selectedAcc?.account_holder || user?.tenant?.bank_account_holder || null
                        }
                        paymentGateways={user?.tenant?.active_payment_gateways || null}
                        amount={Number(inv.grand_total)}
                        farmName={doc.company.farm_name || user?.tenant?.name}
                        customerName={inv.counterparty_name}
                        customerWhatsapp={doc.customer?.whatsapp || doc.customer?.phone}
                        referenceLabel={inv.title || inv.invoice_number}
                        compact
                        proofAttachmentUrl={attachmentUrl}
                        onProofAttachmentChange={
                          paymentMethod === 'qris' || paymentMethod === 'transfer'
                            ? setAttachmentUrl
                            : undefined
                        }
                        onProofProcessingChange={setProofBusy}
                        proofTestId="recurring-pay-proof-picker"
                      />
                    )
                  })()}

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="pay-rec-notes"
                      className="pond-meta font-bold text-[var(--blue-navy-text)]"
                    >
                      Catatan Pembayaran (Opsional)
                    </label>
                    <input
                      id="pay-rec-notes"
                      type="text"
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      placeholder="Contoh: Transfer BCA a.n. Pelanggan / Lunas Tunai"
                      className="pond-input w-full px-3"
                    />
                    <VoiceMicButton
                      value={paymentNotes}
                      onChange={setPaymentNotes}
                      label="Dikte Catatan Bayar"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || proofBusy}
                    className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
                  >
                    {submitting ? 'Memproses Pelunasan...' : 'Konfirmasi Lunas & Catat ke SAK'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
