import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  EXPENSE_CATEGORY_OPTIONS,
  createExpense,
  getDatePresetRange,
  type CashPaymentMethod,
} from '../../services/financeService'
import {
  generateClientRequestId,
  getPosBootstrap,
  type PosBootstrapPaymentAccount,
} from '../../services/posService'
import { useAccess } from '../../utils/access'

export function ExpenseCreatePage() {
  const navigate = useNavigate()
  const { canAccess } = useAccess()
  const canCreate = canAccess('finance_sak', 'create_edit')

  const [categoryCode, setCategoryCode] = useState('6101')
  const [title, setTitle] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [expenseDate, setExpenseDate] = useState(() => getDatePresetRange('today').endDate)
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [accounts, setAccounts] = useState<PosBootstrapPaymentAccount[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [clientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canCreate) return
    getPosBootstrap()
      .then((boot) => {
        if (boot.payment_accounts.length > 0) {
          setAccounts(boot.payment_accounts)
          setSelectedAccountId(boot.payment_accounts[0].public_id)
        }
      })
      .catch(() => {
        // Rekening opsional saat cash
      })
  }, [canCreate])

  const selectedCategoryInfo = EXPENSE_CATEGORY_OPTIONS.find((c) => c.code === categoryCode)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canCreate || submitting) return
    setErrorMsg('')

    const trimmedTitle = title.trim()
    const numAmount = Number(amountInput)
    if (!trimmedTitle) {
      setErrorMsg('Judul pengeluaran wajib diisi.')
      return
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErrorMsg('Nominal pengeluaran wajib lebih besar dari Rp 0.')
      return
    }

    setSubmitting(true)
    try {
      const created = await createExpense({
        client_request_id: clientRequestId,
        expense_date: expenseDate,
        category_account_code: categoryCode,
        title: trimmedTitle,
        amount: numAmount.toFixed(2),
        payment_method: paymentMethod,
        payment_account_public_id:
          paymentMethod === 'transfer' && selectedAccountId ? selectedAccountId : null,
        notes: notes.trim() || null,
      })
      navigate('/app/finance/expenses', {
        replace: true,
        state: {
          successMessage: created.offline_queued
            ? 'Biaya disimpan offline & akan otomatis disinkronkan.'
            : `Pengeluaran '${created.title}' (${created.category_account_code}) tersimpan & dijurnal otomatis.`,
        },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Catat Pengeluaran" subtitle="Biaya Harian & Setor Ongkir">
      {!canCreate ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Biaya"
          message="Peran akun Anda tidak memiliki izin mencatat pengeluaran Keuangan & SAK."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Catat Biaya / Setor Ongkir"
            subtitle="Otomatis menjurnal ke Laba Rugi (6101..6103) atau mengurangi Titipan Ongkir (2103)."
            backTo="/app/finance/expenses"
            backLabel="Daftar Biaya"
          />

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="pond-card flex flex-col gap-3 p-3 lg:p-5">
            <div>
              <label htmlFor="exp-cat" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Kategori Akun SAK
              </label>
              <select
                id="exp-cat"
                value={categoryCode}
                onChange={(e) => setCategoryCode(e.target.value)}
                className="pond-input mt-0.5 w-full px-2.5 font-semibold"
              >
                {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {selectedCategoryInfo && (
                <p className="pond-meta mt-1 text-[var(--text-muted)]">
                  {selectedCategoryInfo.description}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="exp-title" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Judul / Keperluan Pengeluaran
              </label>
              <input
                id="exp-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  categoryCode === '2103'
                    ? 'Contoh: Setor Titipan Ongkir ke Bus Herona'
                    : 'Contoh: Beli Pelet Koi & Listrik Kolam'
                }
                className="pond-input mt-0.5 w-full px-3"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="exp-amount" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nominal (Rp)
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Contoh: 150000"
                  className="pond-input mt-0.5 w-full px-3 font-extrabold"
                />
              </div>
              <div>
                <label htmlFor="exp-date" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Tanggal Pengeluaran
                </label>
                <input
                  id="exp-date"
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="pond-input mt-0.5 w-full px-3"
                />
              </div>
            </div>

            <div>
              <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Dibayar Dari
              </p>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                {(['cash', 'transfer', 'qris'] as CashPaymentMethod[]).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`min-h-[40px] rounded-[10px] border text-[12px] font-bold transition ${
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
                <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Rekening Sumber Transfer
                </p>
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

            <div>
              <label htmlFor="exp-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Catatan Tambahan (Opsional)
              </label>
              <textarea
                id="exp-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Nomor resi, nama ekspedisi, atau keterangan tambahan"
                className="pond-input mt-0.5 w-full p-2.5"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
            >
              {submitting ? 'Menyimpan Pengeluaran...' : 'Simpan Pengeluaran'}
            </button>
          </form>
        </div>
      )}
    </AppShell>
  )
}
