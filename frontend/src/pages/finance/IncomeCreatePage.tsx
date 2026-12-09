import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { RupiahInput } from '../../components/RupiahInput'
import { SmartCustomerNameInput } from '../../components/SmartCustomerNameInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  INCOME_CATEGORY_OPTIONS,
  createIncome,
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

interface IncomeCategoryChip {
  code: string
  name: string
  sakNote: string
}

const FALLBACK_CHIPS: IncomeCategoryChip[] = INCOME_CATEGORY_OPTIONS.map((c) => ({
  code: c.code,
  name: c.shortLabel,
  sakNote: c.description,
}))

function incomeMicroNote(code: string): string {
  if (code === '3101') {
    return 'Dicatat ke Ekuitas (Modal) di Neraca & Arus Kas — tidak masuk omzet pajak.'
  }
  return 'Masuk Pendapatan di Laba Rugi, Arus Kas & rekap omzet.'
}

export function IncomeCreatePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { canAccess } = useAccess()
  const canCreate = canAccess('finance_sak', 'create_edit')

  const [categories, setCategories] = useState<IncomeCategoryChip[]>(FALLBACK_CHIPS)
  const [categoryCode, setCategoryCode] = useState('4103')
  const [title, setTitle] = useState(() => (searchParams.get('item') || '').trim())
  const [payerName, setPayerName] = useState(() => (searchParams.get('customer') || '').trim())
  const [amountInput, setAmountInput] = useState('')
  const [incomeDate, setIncomeDate] = useState(() => getDatePresetRange('today').endDate)
  const [paymentMethod, setPaymentMethod] = useState<CashPaymentMethod>('cash')
  const [accounts, setAccounts] = useState<PosBootstrapPaymentAccount[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [notes, setNotes] = useState('')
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
  const [clientRequestId] = useState(() => generateClientRequestId())

  useEffect(() => {
    if (!canCreate) return
    getFinanceCategories()
      .then((res) => {
        if (res.incomes.length > 0) {
          setCategories(
            res.incomes.map((item) => ({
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
      setErrorMsg('Judul pemasukan wajib diisi.')
      return
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErrorMsg('Nominal pemasukan wajib lebih besar dari Rp 0.')
      return
    }

    if (stockLink && categoryCode !== '3101' && stockQty > stockLink.maxStock) {
      setErrorMsg(`Stok '${stockLink.itemName}' di gudang/panen tersisa ${stockLink.maxStock}.`)
      return
    }

    setSubmitting(true)
    try {
      const created = await createIncome({
        client_request_id: clientRequestId,
        income_date: incomeDate,
        category_account_code: categoryCode,
        title: trimmedTitle,
        payer_name: payerName.trim() || null,
        amount: numAmount.toFixed(2),
        payment_method: paymentMethod,
        payment_account_public_id:
          paymentMethod === 'transfer' && selectedAccountId ? selectedAccountId : null,
        notes: notes.trim() || null,
        attachment_url: attachmentUrl,
        source_module: stockLink && categoryCode !== '3101' ? stockLink.sourceModule : 'core',
        source_ref_id: stockLink && categoryCode !== '3101' ? stockLink.sourceRefId : null,
        use_existing_stock: Boolean(stockLink && categoryCode !== '3101'),
        stock_item_name: stockLink ? stockLink.itemName : null,
        stock_qty: stockLink ? Math.max(1, stockQty) : 1,
        koi_item_public_id: stockLink ? stockLink.koiItemPublicId : null,
        warehouse_public_id: stockLink ? stockLink.warehousePublicId : null,
      })
      navigate('/app/finance/incomes', {
        replace: true,
        state: {
          successMessage: created.offline_queued
            ? 'Pemasukan disimpan offline & akan otomatis disinkronkan.'
            : `Pemasukan '${created.title}' (${created.category_account_code}) tersimpan & dijurnal otomatis.`,
        },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pemasukan.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Catat Pemasukan" subtitle="Pendapatan Non-POS & Modal Pemilik">
      {!canCreate ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Pemasukan"
          message="Peran akun Anda tidak memiliki izin mencatat pemasukan Keuangan & SAK."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Catat Pemasukan Baru"
            subtitle="Pilih jenis pemasukan (jasa, komisi, penjualan non-kasir, atau modal pemilik)."
            backTo="/app/finance/incomes"
            backLabel="Daftar Pemasukan"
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
                Pilih Kategori Pemasukan SAK
              </p>
              <div className="mt-1 grid grid-cols-2 gap-[6px] sm:grid-cols-3">
                {categories.map((cat) => {
                  const selected = categoryCode === cat.code
                  const isModal = cat.code === '3101'
                  return (
                    <button
                      key={cat.code}
                      type="button"
                      data-testid={`inc-cat-${cat.code}`}
                      onClick={() => setCategoryCode(cat.code)}
                      className={`flex min-h-[42px] flex-col items-start justify-center rounded-[12px] border px-2.5 py-1.5 text-left transition ${
                        selected
                          ? isModal
                            ? 'border-[#063A5E] bg-[#063A5E] text-white shadow-sm'
                            : 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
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
              <p
                data-testid="inc-sak-micro-note"
                className="mt-1.5 rounded-[10px] bg-[var(--aqua-soft)]/70 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--blue-deep)]"
              >
                {incomeMicroNote(selectedCategoryInfo.code)}
              </p>
            </div>

            <div>
              <label htmlFor="inc-title" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Judul / Item Pemasukan
              </label>
              <SmartItemNameInput
                id="inc-title"
                testId="inc-title-input"
                required
                value={title}
                onChange={(nextVal) => {
                  setTitle(nextVal)
                  if (stockLink && nextVal.trim() !== stockLink.itemName) {
                    setStockLink(null)
                  }
                }}
                enableStockDetection={categoryCode !== '3101'}
                stockContextLabel="Jika diambil, stok berkurang & masuk laporan keuangan"
                activeStockBadge={categoryCode !== '3101' ? stockLink?.badge || null : null}
                onClearStockLink={() => setStockLink(null)}
                onSelectStockAction={(choice: StockChoiceResult) => {
                  if (choice.action === 'new_item' || !choice.stockItem) {
                    setStockLink(null)
                    return
                  }
                  const st = choice.stockItem
                  setTitle(st.item_name)
                  setStockQty(1)
                  const fallbackNominal = st.sell_price || st.unit_cost
                  if (!amountInput.trim() && fallbackNominal && Number(fallbackNominal) > 0) {
                    setAmountInput(String(Math.round(Number(fallbackNominal))))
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
                placeholder={
                  categoryCode === '3101'
                    ? 'Contoh: Tambahan Modal Pembesaran Kolam Baru'
                    : 'Contoh: Penjualan Non-Kasir Kohaku / Jasa Kolam Pak Budi'
                }
                className="pond-input mt-0.5 w-full px-3"
              />
            </div>

            {stockLink && categoryCode !== '3101' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[12px] font-bold text-[#063A5E]">
                    Jumlah Stok Terjual / Diambil
                  </p>
                  <p className="text-[11px] text-[#5B7A8C]">
                    Stok gudang/panen berkurang otomatis &amp; tercatat ke omzet SAK.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStockQty((q) => Math.max(1, q - 1))}
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-[var(--border)] bg-white text-[16px] font-extrabold text-[#063A5E]"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={stockLink.maxStock}
                    value={stockQty}
                    onChange={(e) =>
                      setStockQty(Math.min(stockLink.maxStock, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className="pond-input h-[38px] w-16 text-center text-[14px] font-extrabold"
                  />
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
              <label htmlFor="inc-payer" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Sumber / Pelanggan (Opsional)
              </label>
              <SmartCustomerNameInput
                id="inc-payer"
                testId="inc-payer-input"
                value={payerName}
                onChange={(nextName) => setPayerName(nextName)}
                placeholder="Pilih pembeli dari analisa atau ketik nama"
                className="pond-input mt-0.5 min-h-[44px] w-full px-3"
              />
            </div>

            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
              <div>
                <label htmlFor="inc-amount" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nominal Pemasukan
                </label>
                <RupiahInput
                  id="inc-amount"
                  testId="inc-amount"
                  required
                  value={amountInput}
                  onChange={setAmountInput}
                  placeholder="500.000"
                  className="mt-0.5 min-h-[42px]"
                  inputClassName="text-[14px] font-extrabold text-[var(--blue-pond)]"
                />
              </div>
              <div>
                <label htmlFor="inc-date" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Tanggal Pemasukan
                </label>
                <input
                  id="inc-date"
                  type="date"
                  required
                  value={incomeDate}
                  onChange={(e) => setIncomeDate(e.target.value)}
                  className="pond-input mt-0.5 w-full px-3"
                />
              </div>
            </div>

            <div>
              <p className="pond-meta font-bold text-[var(--blue-navy-text)]">Masuk Ke</p>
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

            {paymentMethod === 'transfer' && accounts.length > 0 && (
              <div>
                <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Rekening Tujuan Transfer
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

            <div className="flex flex-col gap-1.5">
              <label htmlFor="inc-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                Catatan Tambahan (Opsional)
              </label>
              <textarea
                id="inc-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Nomor bukti transfer, detail layanan kolam, atau keterangan tambahan"
                className="pond-input w-full p-2.5"
              />
              <VoiceMicButton
                value={notes}
                onChange={setNotes}
                label="Dikte Catatan Pemasukan"
              />
            </div>

            <TransactionImagePicker
              attachmentUrl={attachmentUrl}
              onChange={setAttachmentUrl}
              onProcessingChange={setImageBusy}
              label="Tambah Gambar Bukti / Item (Opsional)"
              testId="inc-image-picker"
            />

            <button
              type="submit"
              disabled={submitting || imageBusy}
              className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
            >
              {imageBusy
                ? 'Memproses Gambar...'
                : submitting
                  ? 'Menyimpan Pemasukan...'
                  : 'Simpan Pemasukan'}
            </button>
          </form>
        </div>
      )}
    </AppShell>
  )
}
