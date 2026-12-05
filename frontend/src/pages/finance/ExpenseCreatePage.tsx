import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { RupiahInput } from '../../components/RupiahInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  EXPENSE_CATEGORY_OPTIONS,
  createExpense,
  getDatePresetRange,
  getFinanceCategories,
  type CashPaymentMethod,
} from '../../services/financeService'
import {
  generateClientRequestId,
  getPosBootstrap,
  type PosBootstrapPaymentAccount,
} from '../../services/posService'
import { useAccess } from '../../utils/access'

interface ExpenseCategoryChip {
  code: string
  name: string
  sakNote: string
}

const FALLBACK_CHIPS: ExpenseCategoryChip[] = EXPENSE_CATEGORY_OPTIONS.map((c) => ({
  code: c.code,
  name: c.shortLabel,
  sakNote: c.description,
}))

export function ExpenseCreatePage() {
  const navigate = useNavigate()
  const { canAccess } = useAccess()
  const canCreate = canAccess('finance_sak', 'create_edit')

  const [categories, setCategories] = useState<ExpenseCategoryChip[]>(FALLBACK_CHIPS)
  const [categoryCode, setCategoryCode] = useState('6104')
  const [title, setTitle] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [expenseDate, setExpenseDate] = useState(() => getDatePresetRange('today').endDate)
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [accounts, setAccounts] = useState<PosBootstrapPaymentAccount[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [clientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canCreate) return
    getFinanceCategories()
      .then((res) => {
        if (res.expenses.length > 0) {
          setCategories(
            res.expenses.map((item) => ({
              code: item.code,
              name: item.name,
              sakNote: item.sak_note,
            })),
          )
        }
      })
      .catch(() => {
        // Fallback ke daftar lokal saat offline
      })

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

  const selectedCategoryInfo = useMemo(
    () => categories.find((c) => c.code === categoryCode) || FALLBACK_CHIPS[0],
    [categories, categoryCode],
  )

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
        attachment_url: attachmentUrl,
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
            title="Catat Pengeluaran / Setor Ongkir"
            subtitle="Ketuk 1 kategori di bawah, lalu isi nominal & metode bayar."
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

          <form onSubmit={(e) => void handleSubmit(e)} className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-5">
            <div>
              <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Pilih Kategori Pengeluaran SAK
              </p>
              <div className="mt-1 grid grid-cols-2 gap-[6px] sm:grid-cols-3">
                {categories.map((cat) => {
                  const selected = categoryCode === cat.code
                  return (
                    <button
                      key={cat.code}
                      type="button"
                      data-testid={`exp-cat-${cat.code}`}
                      onClick={() => setCategoryCode(cat.code)}
                      className={`flex min-h-[42px] flex-col items-start justify-center rounded-[12px] border px-2.5 py-1.5 text-left transition ${
                        selected
                          ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                          : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)] hover:bg-[var(--aqua-soft)]'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-extrabold ${
                          selected ? 'text-[var(--aqua-soft)]' : 'text-[var(--blue-pond)]'
                        }`}
                      >
                        {cat.code}
                      </span>
                      <span className="mt-0.5 line-clamp-1 text-[11.5px] font-bold leading-tight">
                        {cat.name}
                      </span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-1.5 rounded-[10px] bg-[var(--blue-water-bg-2)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--blue-deep)]">
                Dampak SAK: {selectedCategoryInfo.sakNote}
              </p>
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
                    : 'Contoh: Beli Kardus Packing & Plastik Oksigen'
                }
                className="pond-input mt-0.5 w-full px-3"
              />
            </div>

            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
              <div>
                <label htmlFor="exp-amount" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nominal Pengeluaran
                </label>
                <RupiahInput
                  id="exp-amount"
                  testId="exp-amount"
                  required
                  value={amountInput}
                  onChange={setAmountInput}
                  placeholder="150.000"
                  className="mt-0.5 min-h-[42px]"
                  inputClassName="text-[14px] font-extrabold"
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
              <p className="pond-meta font-bold text-[var(--blue-navy-text)]">Dibayar Dari</p>
              <div className="mt-1 grid grid-cols-3 gap-[6px]">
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
                <div className="mt-1 flex flex-wrap gap-[6px]">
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

            <TransactionImagePicker
              attachmentUrl={attachmentUrl}
              onChange={setAttachmentUrl}
              onProcessingChange={setImageBusy}
              label="Tambah Gambar Nota / Barang (Opsional)"
              testId="exp-image-picker"
            />

            <button
              type="submit"
              disabled={submitting || imageBusy}
              className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
            >
              {imageBusy
                ? 'Memproses Gambar...'
                : submitting
                  ? 'Menyimpan Pengeluaran...'
                  : 'Simpan Pengeluaran'}
            </button>
          </form>
        </div>
      )}
    </AppShell>
  )
}
