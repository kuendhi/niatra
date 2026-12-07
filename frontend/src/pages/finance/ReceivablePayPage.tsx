import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { PaymentChannelInfoBox } from '../../components/PaymentChannelInfoBox'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  getReceivables,
  payReceivable,
  type CashPaymentMethod,
  type ReceivableItemDto,
} from '../../services/financeService'
import {
  generateClientRequestId,
  getPosBootstrap,
  type PosBootstrapPaymentAccount,
} from '../../services/posService'
import type { ActivePaymentGatewaySummary } from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { useAuth } from '../../stores/authStore'
import { formatRupiah } from '../../utils/formatters'

export function ReceivablePayPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canEdit = canAccess('finance_sak', 'create_edit')

  const [item, setItem] = useState<ReceivableItemDto | null>(null)
  const [accounts, setAccounts] = useState<PosBootstrapPaymentAccount[]>([])
  const [bootQrisUrl, setBootQrisUrl] = useState<string | null>(null)
  const [bootBankFallback, setBootBankFallback] = useState<{
    bank_name?: string | null
    bank_account_number?: string | null
    bank_account_holder?: string | null
    farm_name?: string | null
    active_payment_gateways?: ActivePaymentGatewaySummary[]
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const [amountInput, setAmountInput] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null)
  const [proofBusy, setProofBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [clientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canEdit || !publicId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    Promise.all([
      getReceivables({ include_paid: true }),
      getPosBootstrap().catch(() => null),
    ])
      .then(([recvRes, bootRes]) => {
        if (cancelled) return
        const found = recvRes.items.find((r) => r.sale_public_id === publicId) || null
        if (!found) {
          setErrorMsg('Nota piutang tidak ditemukan.')
        } else {
          setItem(found)
          setAmountInput(String(Math.round(Number(found.remaining_debt))))
        }
        if (bootRes) {
          setBootQrisUrl(bootRes.settings.qris_image_url)
          setBootBankFallback({
            bank_name: bootRes.settings.bank_name,
            bank_account_number: bootRes.settings.bank_account_number,
            bank_account_holder: bootRes.settings.bank_account_holder,
            farm_name: bootRes.settings.farm_name,
            active_payment_gateways: bootRes.active_payment_gateways || [],
          })
          if (bootRes.payment_accounts.length > 0) {
            setAccounts(bootRes.payment_accounts)
            setSelectedAccountId(bootRes.payment_accounts[0].public_id)
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail piutang.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [canEdit, publicId])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!item || !publicId || submitting) return
    setErrorMsg('')

    const numAmount = Number(amountInput)
    const maxRemaining = Number(item.remaining_debt)
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErrorMsg('Nominal pelunasan harus lebih besar dari Rp 0.')
      return
    }
    if (numAmount > maxRemaining) {
      setErrorMsg(`Nominal melebihi sisa tagihan (${formatRupiah(item.remaining_debt)}).`)
      return
    }

    setSubmitting(true)
    try {
      const updated = await payReceivable(publicId, {
        client_request_id: clientRequestId,
        amount: numAmount.toFixed(2),
        payment_method: paymentMethod,
        payment_account_public_id:
          paymentMethod === 'transfer' && selectedAccountId ? selectedAccountId : null,
        notes: notes.trim() || null,
        attachment_url:
          paymentMethod === 'qris' || paymentMethod === 'transfer' ? attachmentUrl : null,
      })
      navigate('/app/finance/receivables', {
        replace: true,
        state: {
          successMessage: updated.offline_queued
            ? 'Pembayaran disimpan offline & akan otomatis disinkronkan.'
            : `Pembayaran ${formatRupiah(numAmount)} untuk ${updated.invoice_number} tersimpan & dijurnal otomatis.`,
        },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pelunasan piutang.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Pelunasan Piutang" subtitle="Catat Cicilan / Lunas">
      {!canEdit ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Pelunasan"
          message="Peran Anda tidak memiliki izin membuat atau mengubah transaksi Keuangan & SAK."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Form Pelunasan Piutang"
            subtitle="Otomatis membuat Jurnal Debit Kas/Bank & Kredit Piutang Usaha (1103)."
            backTo="/app/finance/receivables"
            backLabel="Daftar Piutang"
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
            <CardLoadingSkeleton variant="detail" label="Menyiapkan detail tagihan piutang..." />
          ) : !item ? null : (
            <form onSubmit={(e) => void handleSubmit(e)} className="pond-card anim-panel-enter flex flex-col gap-3 p-3 lg:p-5">
              {/* Ringkasan Nota */}
              <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13.5px] font-extrabold text-[var(--blue-deep)]">
                      {item.invoice_number}
                    </p>
                    <p className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                      {item.customer_name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="pond-meta font-semibold text-[var(--text-muted)]">
                      Sisa Piutang
                    </p>
                    <p className="text-[18px] font-extrabold text-[var(--danger)]">
                      {formatRupiah(item.remaining_debt)}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-2 border-t border-[var(--border-soft)] pt-1.5 text-[11.5px] text-[var(--text-muted)]">
                  <span>Total Nota: {formatRupiah(item.grand_total)}</span>
                  <span>Sudah Dibayar: {formatRupiah(item.paid_amount)}</span>
                </div>
              </div>

              {/* Nominal Bayar + Tombol Lunas Semua */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pay-amount" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Nominal Pembayaran (Rp)
                  </label>
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(Math.round(Number(item.remaining_debt))))}
                    className="pond-chip anim-bounce-btn bg-[var(--aqua-soft)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--blue-pond)]"
                  >
                    Lunas Semua
                  </button>
                </div>
                <input
                  id="pay-amount"
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="pond-input mt-1 w-full px-3 font-extrabold"
                />
              </div>

              {/* Metode Pembayaran */}
              <div>
                <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Diterima Melalui
                </p>
                <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(['cash', 'transfer', 'qris', 'payment_gateway'] as CashPaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`anim-bounce-btn min-h-[44px] rounded-[10px] border px-2 text-[12px] font-bold ${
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

              {paymentMethod === 'transfer' && accounts.length > 0 && (
                <div>
                  <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Rekening Bank Penerima
                  </label>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {accounts.map((acc) => (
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
                  accounts.find((acc) => acc.public_id === selectedAccountId) ?? accounts[0] ?? null
                return (
                  <PaymentChannelInfoBox
                    method={paymentMethod}
                    qrisImageUrl={bootQrisUrl || user?.tenant?.qris_image_url || null}
                    bankName={
                      selectedAcc?.bank_name ||
                      bootBankFallback?.bank_name ||
                      user?.tenant?.bank_name ||
                      null
                    }
                    bankAccountNumber={
                      selectedAcc?.account_number ||
                      bootBankFallback?.bank_account_number ||
                      user?.tenant?.bank_account_number ||
                      null
                    }
                    bankAccountHolder={
                      selectedAcc?.account_holder ||
                      bootBankFallback?.bank_account_holder ||
                      user?.tenant?.bank_account_holder ||
                      null
                    }
                    paymentGateways={
                      bootBankFallback?.active_payment_gateways ||
                      user?.tenant?.active_payment_gateways ||
                      null
                    }
                    amount={Number(amountInput) || Number(item.remaining_debt)}
                    farmName={bootBankFallback?.farm_name || user?.tenant?.name}
                    customerName={item.customer_name}
                    customerWhatsapp={item.customer_whatsapp}
                    referenceLabel={item.invoice_number}
                    compact
                    proofAttachmentUrl={attachmentUrl}
                    onProofAttachmentChange={
                      paymentMethod === 'qris' || paymentMethod === 'transfer'
                        ? setAttachmentUrl
                        : undefined
                    }
                    onProofProcessingChange={setProofBusy}
                    proofTestId="receivable-pay-proof-picker"
                  />
                )
              })()}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="pay-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Catatan (Opsional)
                </label>
                <input
                  id="pay-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Transfer pelunasan tahap 2"
                  className="pond-input w-full px-3"
                />
                <VoiceMicButton
                  value={notes}
                  onChange={setNotes}
                  label="Dikte Catatan Piutang"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || proofBusy || Number(item.remaining_debt) <= 0}
                className="pond-btn-primary anim-bounce-btn mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
              >
                {submitting ? 'Menyimpan Pembayaran...' : 'Simpan Pembayaran'}
              </button>
            </form>
          )}
        </div>
      )}
    </AppShell>
  )
}
