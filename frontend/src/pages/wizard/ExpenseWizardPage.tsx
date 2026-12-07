import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { RupiahInput } from '../../components/RupiahInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { WizardShell } from '../../components/wizard/WizardShell'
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
import { formatRupiah } from '../../utils/formatters'

interface FriendlyExpenseOption {
  code: string
  friendlyTitle: string
  helper: string
  placeholder: string
}

const EXPENSE_WIZARD_META: Record<string, { friendlyTitle: string; helper: string; placeholder: string }> = {
  '6102': {
    friendlyTitle: 'Pakan & Rawat Kolam',
    helper: 'Pelet koi, probiotik, & bersih kolam',
    placeholder: 'Contoh: Beli pakan 2 sak',
  },
  '6104': {
    friendlyTitle: 'Plastik, Oksigen & Packing',
    helper: 'Plastik ikan, isi oksigen, kardus & box',
    placeholder: 'Contoh: Isi oksigen & plastik packing',
  },
  '6105': {
    friendlyTitle: 'Ongkos Kirim / Ekspedisi',
    helper: 'Biaya kirim barang yang ditanggung usaha',
    placeholder: 'Contoh: Ongkir ekspedisi pengiriman barang',
  },
  '6106': {
    friendlyTitle: 'Listrik, Air & Internet',
    helper: 'Token listrik pompa, air, & WiFi farm',
    placeholder: 'Contoh: Token listrik pompa & aerator',
  },
  '6103': {
    friendlyTitle: 'Gaji Karyawan / Komisi',
    helper: 'Upah harian helper kolam & komisi jual',
    placeholder: 'Contoh: Gaji karyawan kolam minggu ini',
  },
  '6107': {
    friendlyTitle: 'Obat & Karantina',
    helper: 'Obat ikan, garam kolam, & karantina',
    placeholder: 'Contoh: Beli garam ikan & obat karantina',
  },
  '6108': {
    friendlyTitle: 'Promosi / Kontes',
    helper: 'Pendaftaran kontes koi & biaya promosi',
    placeholder: 'Contoh: Biaya daftar kontes koi',
  },
  '6101': {
    friendlyTitle: 'Pengeluaran Umum Lainnya',
    helper: 'Alat kolam, perlengkapan, & biaya harian',
    placeholder: 'Contoh: Beli selang & serokan kolam',
  },
  '2103': {
    friendlyTitle: 'Setor Titipan Ongkir',
    helper: 'Setor ongkir pembeli ke bus / kurir',
    placeholder: 'Contoh: Setor titipan ongkir ke Bus Herona',
  },
}

const PREFERRED_ORDER = ['6102', '6104', '6105', '6106', '6103', '6107', '6108', '6101', '2103']

function sortExpenseCodes<T extends { code: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ia = PREFERRED_ORDER.indexOf(a.code)
    const ib = PREFERRED_ORDER.indexOf(b.code)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
}

const FALLBACK_OPTIONS: FriendlyExpenseOption[] = sortExpenseCodes(
  EXPENSE_CATEGORY_OPTIONS.map((c) => {
    const m = EXPENSE_WIZARD_META[c.code]
    return {
      code: c.code,
      friendlyTitle: m?.friendlyTitle || c.shortLabel,
      helper: m?.helper || c.description,
      placeholder: m?.placeholder || 'Contoh: Keterangan singkat biaya',
    }
  }),
)

export function ExpenseWizardPage() {
  const { canAccess } = useAccess()
  const canCreate = canAccess('finance_sak', 'create_edit')

  const [options, setOptions] = useState<FriendlyExpenseOption[]>(FALLBACK_OPTIONS)
  const [accounts, setAccounts] = useState<PosBootstrapPaymentAccount[]>([])
  const [step, setStep] = useState<1 | 2>(1)

  const [selectedCode, setSelectedCode] = useState('6102')
  const [amountInput, setAmountInput] = useState('')
  const [title, setTitle] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [stockQty, setStockQty] = useState(1)
  const [stockLink, setStockLink] = useState<{
    itemName: string
    sourceModule: string
    sourceRefId: string | null
    koiItemPublicId: string | null
    warehousePublicId: string | null
    maxStock: number
    badge: string
  } | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [savedResult, setSavedResult] = useState<{
    title: string
    amount: string
    offline: boolean
  } | null>(null)
  const [clientRequestId, setClientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canCreate) return
    getFinanceCategories()
      .then((res) => {
        if (res.expenses.length > 0) {
          setOptions(
            sortExpenseCodes(
              res.expenses.map((cat) => {
                const m = EXPENSE_WIZARD_META[cat.code]
                return {
                  code: cat.code,
                  friendlyTitle: m?.friendlyTitle || cat.name,
                  helper: m?.helper || cat.sak_note,
                  placeholder: m?.placeholder || `Contoh: ${cat.name}`,
                }
              }),
            ),
          )
        }
      })
      .catch(() => {
        // Fallback offline
      })

    getPosBootstrap()
      .then((boot) => {
        if (boot.payment_accounts.length > 0) {
          setAccounts(boot.payment_accounts)
          setSelectedAccountId(boot.payment_accounts[0].public_id)
        }
      })
      .catch(() => {
        // Rekening opsional
      })
  }, [canCreate])

  const selectedOption =
    options.find((o) => o.code === selectedCode) || FALLBACK_OPTIONS[0]

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canCreate || submitting) return
    setErrorMsg('')

    const numAmount = Number(amountInput)
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErrorMsg('Jumlah biaya wajib diisi lebih dari Rp 0.')
      return
    }
    const cleanTitle = title.trim() || selectedOption.friendlyTitle
    if (stockLink && selectedCode !== '2103' && stockQty > stockLink.maxStock) {
      setErrorMsg(`Stok '${stockLink.itemName}' di gudang/panen tersisa ${stockLink.maxStock}.`)
      return
    }

    setSubmitting(true)
    try {
      const created = await createExpense({
        client_request_id: clientRequestId,
        expense_date: getDatePresetRange('today').endDate,
        category_account_code: selectedCode,
        title: cleanTitle,
        amount: numAmount.toFixed(2),
        payment_method: paymentMethod,
        payment_account_public_id:
          paymentMethod === 'transfer' && selectedAccountId ? selectedAccountId : null,
        attachment_url: attachmentUrl,
        source_module: stockLink && selectedCode !== '2103' ? stockLink.sourceModule : 'core',
        source_ref_id: stockLink && selectedCode !== '2103' ? stockLink.sourceRefId : null,
        use_existing_stock: Boolean(stockLink && selectedCode !== '2103'),
        stock_item_name: stockLink ? stockLink.itemName : null,
        stock_qty: stockLink ? Math.max(1, stockQty) : 1,
        koi_item_public_id: stockLink ? stockLink.koiItemPublicId : null,
        warehouse_public_id: stockLink ? stockLink.warehousePublicId : null,
      })
      setSavedResult({
        title: created.title,
        amount: created.amount,
        offline: Boolean(created.offline_queued),
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleReset() {
    setAmountInput('')
    setTitle('')
    setPaymentMethod('cash')
    setAttachmentUrl(null)
    setStockLink(null)
    setStockQty(1)
    setSavedResult(null)
    setErrorMsg('')
    setStep(1)
    setClientRequestId(generateClientRequestId())
  }

  if (!canCreate) {
    return (
      <AppShell title="Wizard Pengeluaran" subtitle="Catat Pengeluaran Cepat">
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Pengeluaran"
          message="Peran akun Anda tidak memiliki izin mencatat pengeluaran Keuangan & SAK."
        />
      </AppShell>
    )
  }

  return (
    <WizardShell
      title="Catat Pengeluaran"
      subtitle="Panduan Uang Keluar Harian"
      currentStep={step}
      totalSteps={2}
      stepPrompt={
        step === 1
          ? 'Pengeluaran untuk apa hari ini?'
          : 'Berapa biayanya & bayar pakai apa?'
      }
      onBack={() => setStep(1)}
      fullModeTo="/app/finance/expenses/new"
      fullModeLabel="Buka Mode Lengkap"
      isCompleted={Boolean(savedResult)}
    >
      {errorMsg && (
        <div
          role="alert"
          className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
        >
          {errorMsg}
        </div>
      )}

      {savedResult ? (
        <section
          data-testid="wizard-expense-success"
          className="pond-card flex flex-col items-center gap-3 p-4 text-center lg:p-6"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0A6EBD] text-white shadow-sm">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-7 w-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 13 4 4L19 7" />
            </svg>
          </span>
          <div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <h2 className="text-[19px] font-extrabold text-[#063A5E]">
                Pengeluaran Berhasil Dicatat!
              </h2>
              {savedResult.offline && (
                <span className="pond-chip bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                  Tersimpan Offline
                </span>
              )}
            </div>
            <p className="mt-1 text-[13px] font-semibold text-[#5B7A8C]">
              {savedResult.title}
            </p>
            <p className="mt-1 text-[22px] font-extrabold text-[#063A5E]">
              -{formatRupiah(savedResult.amount)}
            </p>
          </div>

          <div className="grid w-full grid-cols-1 gap-[6px] sm:grid-cols-2">
            <button
              type="button"
              onClick={handleReset}
              className="pond-btn-primary min-h-[48px] px-4 text-[13.5px]"
            >
              Catat Pengeluaran Lagi
            </button>
            <Link
              to="/app/dashboard"
              className="pond-btn-secondary inline-flex min-h-[48px] items-center justify-center px-4 text-[13.5px]"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </section>
      ) : step === 1 ? (
        <section className="grid grid-cols-2 gap-[6px] sm:gap-2.5">
          {options.map((opt) => (
            <button
              key={opt.code}
              type="button"
              data-testid={`wizard-exp-cat-${opt.code}`}
              onClick={() => {
                setSelectedCode(opt.code)
                setStep(2)
              }}
              className={`pond-card flex min-h-[82px] flex-col items-start justify-between p-3 text-left transition hover:border-[#0A6EBD] hover:bg-[#EFF8FD] ${
                opt.code === '2103' ? 'col-span-2 sm:col-span-1 border-[#2EC5E6]' : ''
              }`}
            >
              <span className="text-[14px] font-extrabold leading-tight text-[#063A5E]">
                {opt.friendlyTitle}
              </span>
              <span className="mt-1 text-[11px] leading-snug text-[#5B7A8C]">{opt.helper}</span>
            </button>
          ))}
        </section>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-4"
        >
          <div className="flex items-center justify-between gap-2 rounded-[12px] bg-[#D9F0FB] px-3 py-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase text-[#0A6EBD]">Keperluan Dipilih</p>
              <p className="text-[13.5px] font-extrabold text-[#063A5E]">
                {selectedOption.friendlyTitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-[8px] bg-white px-2.5 py-1 text-[11.5px] font-bold text-[#0A6EBD]"
            >
              Ganti
            </button>
          </div>

          <div>
            <label htmlFor="wiz-exp-title" className="pond-meta font-bold text-[#0B2A3F]">
              Nama Barang / Keterangan Singkat
            </label>
            <SmartItemNameInput
              id="wiz-exp-title"
              testId="wiz-exp-title-input"
              value={title}
              onChange={(nextVal) => {
                setTitle(nextVal)
                if (stockLink && nextVal.trim() !== stockLink.itemName) {
                  setStockLink(null)
                }
              }}
              enableStockDetection={selectedCode !== '2103'}
              stockContextLabel="Kurangi stok & masuk beban SAK"
              activeStockBadge={selectedCode !== '2103' ? stockLink?.badge || null : null}
              onClearStockLink={() => setStockLink(null)}
              onSelectStockAction={(choice: StockChoiceResult) => {
                if (choice.action === 'new_item' || !choice.stockItem) {
                  setStockLink(null)
                  return
                }
                const st = choice.stockItem
                setTitle(st.item_name)
                setStockQty(1)
                if (!amountInput.trim() && st.unit_cost && Number(st.unit_cost) > 0) {
                  setAmountInput(String(Math.round(Number(st.unit_cost))))
                }
                setStockLink({
                  itemName: st.item_name,
                  sourceModule: st.source_module,
                  sourceRefId: st.source_ref_id,
                  koiItemPublicId: st.koi_item_public_id,
                  warehousePublicId: st.warehouse_public_id,
                  maxStock: st.available_qty,
                  badge: `Ambil dari ${st.source_badge} (${st.warehouse_name || 'Gudang'}) · Sisa ${st.available_qty} ${st.unit_label}`,
                })
              }}
              placeholder={selectedOption.placeholder}
              className="pond-input mt-0.5 min-h-[46px] w-full px-3 font-semibold"
            />
          </div>

          {stockLink && selectedCode !== '2103' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2">
              <p className="text-[12px] font-bold text-[#063A5E]">
                Jumlah Diambil dari Stok ({stockQty} dari {stockLink.maxStock})
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStockQty((q) => Math.max(1, q - 1))}
                  className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[var(--border)] bg-white text-[16px] font-extrabold text-[#063A5E]"
                >
                  −
                </button>
                <span className="min-w-[28px] text-center text-[14px] font-extrabold text-[#0A6EBD]">
                  {stockQty}
                </span>
                <button
                  type="button"
                  onClick={() => setStockQty((q) => Math.min(stockLink.maxStock, q + 1))}
                  className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[var(--border)] bg-white text-[16px] font-extrabold text-[#063A5E]"
                >
                  +
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="wiz-exp-amt" className="pond-meta font-bold text-[#0B2A3F]">
              Jumlah Biaya
            </label>
            <RupiahInput
              id="wiz-exp-amt"
              testId="wiz-exp-amt"
              required
              value={amountInput}
              onChange={setAmountInput}
              placeholder="150.000"
              className="mt-0.5 min-h-[50px]"
              inputClassName="text-[20px] font-extrabold text-[#063A5E]"
            />
          </div>

          <div>
            <p className="pond-meta font-bold text-[#0B2A3F]">Bayar pakai:</p>
            <div className="mt-1 grid grid-cols-2 gap-[6px] sm:grid-cols-4">
              {(
                [
                  { id: 'cash', label: 'Tunai' },
                  { id: 'transfer', label: 'Transfer Bank' },
                  { id: 'qris', label: 'QRIS' },
                  { id: 'payment_gateway', label: 'Payment Gateway' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMethod(m.id)}
                  className={`min-h-[46px] rounded-[12px] border px-2 text-[12.5px] font-extrabold transition ${
                    paymentMethod === m.id
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[var(--border)] bg-white text-[#063A5E]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'transfer' && accounts.length > 0 && (
            <div className="flex flex-wrap gap-[6px]">
              {accounts.map((acc) => (
                <button
                  key={acc.public_id}
                  type="button"
                  onClick={() => setSelectedAccountId(acc.public_id)}
                  className={`pond-chip border px-3 py-1.5 text-[11.5px] font-bold ${
                    selectedAccountId === acc.public_id
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E]'
                  }`}
                >
                  {acc.bank_name} · {acc.account_number}
                </button>
              ))}
            </div>
          )}

          <TransactionImagePicker
            attachmentUrl={attachmentUrl}
            onChange={setAttachmentUrl}
            onProcessingChange={setImageBusy}
            label="Tambah Gambar Nota / Barang (Opsional)"
            testId="wiz-exp-image"
          />

          <button
            type="submit"
            disabled={submitting || imageBusy}
            className="pond-btn-primary mt-1 min-h-[48px] w-full px-4 text-[15px] disabled:opacity-55"
          >
            {imageBusy
              ? 'Memproses Gambar...'
              : submitting
                ? 'Menyimpan Pengeluaran...'
                : 'Simpan Pengeluaran'}
          </button>
        </form>
      )}
    </WizardShell>
  )
}
