import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import { RupiahInput } from '../RupiahInput'
import { SmartCustomerNameInput } from '../SmartCustomerNameInput'
import { VoiceMicButton } from '../VoiceMicButton'
import {
  InvoiceItemsEditor,
  createEmptyInvoiceDraftRow,
  type InvoiceDraftItemRow,
} from '../invoices/InvoiceItemsEditor'
import {
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import {
  createCustomerInvoice,
  getCustomerInvoiceSummary,
  processDueRecurringInvoices,
  type BillingMode,
  type CustomerInvoiceDto,
  type CustomerInvoiceSummaryDto,
  type InvoicePaymentMethod,
  type RecurringFrequency,
} from '../../services/invoiceService'
import {
  generateClientRequestId,
  getPosBootstrap,
  type PosBootstrapDto,
} from '../../services/posService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

interface DashboardInvoiceSectionProps {
  onInvoiceMutated?: () => void
  onSummaryLoaded?: (sum: CustomerInvoiceSummaryDto) => void
}

interface ReceiptPaymentWidgetCardProps {
  summary: CustomerInvoiceSummaryDto | null
  loading?: boolean
}

export function ReceiptPaymentWidgetCard({
  summary,
  loading = false,
}: ReceiptPaymentWidgetCardProps) {
  if (loading && !summary) {
    return (
      <div className="col-span-2 lg:col-span-3">
        <CardLoadingSkeleton
          variant="detail"
          rows={2}
          label="Menghitung pembayaran kuitansi..."
        />
      </div>
    )
  }

  const totalCollected = summary?.collected_amount || '0'
  const totalOutstanding = summary?.outstanding_amount || '0'
  const paidToday = summary?.paid_amount_today || '0'
  const paidThisMonth = summary?.paid_amount_this_month || '0'

  const recCollected = summary?.recurring_collected_amount || '0'
  const recOutstanding = summary?.recurring_outstanding_amount || '0'
  const recUnpaidCount = summary?.recurring_unpaid_count ?? 0

  const oneCollected = summary?.one_time_collected_amount || '0'
  const oneOutstanding = summary?.one_time_outstanding_amount || '0'
  const oneUnpaidCount = summary?.one_time_unpaid_count ?? 0

  const hasOutstanding = Number(totalOutstanding) > 0

  return (
    <div
      data-testid="widget-receipt-payments"
      className="pond-card col-span-2 flex flex-col gap-2.5 border-[#0A6EBD]/25 bg-white p-3 lg:col-span-3 lg:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="pond-h2 text-[#063A5E]">Pembayaran Kuitansi</p>
            <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-extrabold text-[#0A6EBD]">
              Rutin &amp; Sekali Bayar
            </span>
          </div>
          <p className="pond-meta text-[#5B7A8C]">
            Sudah masuk total{' '}
            <strong className="text-[#063A5E]">{formatRupiah(totalCollected)}</strong> &bull;
            Hari ini{' '}
            <strong className="text-[#0A6EBD]">{formatRupiah(paidToday)}</strong> &bull;
            Bulan ini{' '}
            <strong className="text-[#063A5E]">{formatRupiah(paidThisMonth)}</strong>
          </p>
        </div>

        <Link
          to="/app/invoices"
          data-testid="widget-receipt-open-invoices-btn"
          className="pond-btn-secondary inline-flex min-h-[44px] shrink-0 items-center px-3.5 text-[12px]"
        >
          Kelola Kuitansi &rarr;
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3">
        {/* Rutin / Bulanan */}
        <Link
          to="/app/invoices?mode=recurring"
          data-testid="widget-receipt-recurring-box"
          className="flex items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/50 bg-[#EFF8FD] px-3 py-2.5 transition hover:border-[#0A6EBD]"
        >
          <div className="min-w-0">
            <p className="pond-meta font-extrabold text-[#063A5E]">Rutin / Bulanan</p>
            <p className="mt-0.5 text-[15px] font-extrabold text-[#0A6EBD] tabular-nums lg:text-[17px]">
              {formatRupiah(recCollected)}
            </p>
            <p className="pond-meta text-[#5B7A8C]">Sudah dibayar pelanggan</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="pond-meta font-bold text-[#B45309]">Belum dibayar</p>
            <p className="text-[13px] font-extrabold text-[#DC2626] tabular-nums">
              {formatRupiah(recOutstanding)}
            </p>
            <p className="pond-meta font-semibold text-[#5B7A8C]">
              {recUnpaidCount} belum lunas
            </p>
          </div>
        </Link>

        {/* Sekali Bayar */}
        <Link
          to="/app/invoices?mode=one_time"
          data-testid="widget-receipt-onetime-box"
          className="flex items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#F8FCFF] px-3 py-2.5 transition hover:border-[#0A6EBD]"
        >
          <div className="min-w-0">
            <p className="pond-meta font-extrabold text-[#063A5E]">Sekali Bayar</p>
            <p className="mt-0.5 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
              {formatRupiah(oneCollected)}
            </p>
            <p className="pond-meta text-[#5B7A8C]">Sudah dibayar pelanggan</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="pond-meta font-bold text-[#B45309]">Belum dibayar</p>
            <p className="text-[13px] font-extrabold text-[#DC2626] tabular-nums">
              {formatRupiah(oneOutstanding)}
            </p>
            <p className="pond-meta font-semibold text-[#5B7A8C]">
              {oneUnpaidCount} belum lunas
            </p>
          </div>
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-1.5 text-[11.5px]">
        <span className="font-semibold text-[#5B7A8C]">
          Total Kuitansi:{' '}
          <strong className="text-[#063A5E]">{summary?.total_invoices_count ?? 0}</strong> ({summary?.paid_invoices_count ?? 0} lunas)
        </span>
        <span
          className={`font-extrabold tabular-nums ${
            hasOutstanding ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
          }`}
        >
          {hasOutstanding
            ? `Sisa belum dibayar: ${formatRupiah(totalOutstanding)}`
            : 'Semua kuitansi sudah lunas'}
        </span>
      </div>
    </div>
  )
}

export function DashboardInvoiceSection({
  onInvoiceMutated,
  onSummaryLoaded,
}: DashboardInvoiceSectionProps) {
  const { canAccess } = useAccess()
  const canViewInvoices = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreateInvoices =
    canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')

  const [autoGeneratedNotice, setAutoGeneratedNotice] = useState('')

  // Wizard Buat Kuitansi Cepat 3 Langkah di Dashboard (Sinkron Multi-Item dengan /app/invoices)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [customerName, setCustomerName] = useState('')
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerWhatsapp, setCustomerWhatsapp] = useState('')
  const [billingMode, setBillingMode] = useState<BillingMode>('one_time')
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('monthly')
  const [customDays, setCustomDays] = useState('30')
  const [dueDate, setDueDate] = useState('')

  const [draftItems, setDraftItems] = useState<InvoiceDraftItemRow[]>(() => [
    createEmptyInvoiceDraftRow(),
  ])
  const [bootstrap, setBootstrap] = useState<PosBootstrapDto | null>(null)

  const [initialPaidInput, setInitialPaidInput] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('transfer')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [wizardError, setWizardError] = useState('')
  const [createdInvoice, setCreatedInvoice] = useState<CustomerInvoiceDto | null>(null)

  const triggeredRef = useRef(false)
  const canViewCost = Boolean(bootstrap?.can_view_cost)
  const itemSuggestions = useMemo(
    () =>
      (bootstrap?.catalog_items || [])
        .map((c) => c.name)
        .filter((name): name is string => Boolean(name)),
    [bootstrap?.catalog_items],
  )

  const loadSummary = useCallback(async () => {
    if (!canViewInvoices) {
      return
    }
    try {
      const [res, bootRes] = await Promise.all([
        getCustomerInvoiceSummary(),
        getPosBootstrap().catch(() => null),
      ])
      onSummaryLoaded?.(res)
      if (bootRes) setBootstrap(bootRes)
    } catch {
      // Abaikan sementara jika offline tanpa cache
    }
  }, [canViewInvoices, onSummaryLoaded])

  useEffect(() => {
    if (!canViewInvoices) {
      return
    }
    if (!triggeredRef.current && canCreateInvoices) {
      triggeredRef.current = true
      void (async () => {
        try {
          const proc = await processDueRecurringInvoices()
          if (proc.generated_count > 0) {
            setAutoGeneratedNotice(
              `${proc.generated_count} tagihan rutin jatuh tempo otomatis dibuat hari ini.`,
            )
            onInvoiceMutated?.()
          }
        } catch {
          // Offline / skip silent
        } finally {
          void loadSummary()
        }
      })()
    } else {
      void loadSummary()
    }
  }, [canCreateInvoices, canViewInvoices, loadSummary, onInvoiceMutated])

  if (!canViewInvoices) return null

  const validDraftItems = useMemo(
    () => draftItems.filter((it) => it.itemName.trim().length >= 2 && Number(it.qtyInput) > 0),
    [draftItems],
  )

  const stepTotalAmount = useMemo(
    () =>
      draftItems.reduce((sum, row) => {
        const qty = Math.max(0, Number(row.qtyInput) || 0)
        const price = Math.max(0, Number(row.unitPriceInput) || 0)
        return sum + qty * price
      }, 0),
    [draftItems],
  )

  function handleCustomerPick(
    name: string,
    pubId: string | null,
    picked?: CustomerSuggestionDto,
  ) {
    setCustomerName(name)
    setCustomerPublicId(pubId)
    if (picked && (picked.whatsapp || picked.phone)) {
      setCustomerWhatsapp(picked.whatsapp || picked.phone || '')
    }
  }

  async function handleSaveWizardInvoice() {
    setWizardError('')
    if (customerName.trim().length < 2 && customerWhatsapp.trim().length < 6) {
      setWizardError('Isi nama atau No. WA pelanggan di Langkah 1.')
      setStep(1)
      return
    }
    if (validDraftItems.length === 0 || stepTotalAmount <= 0) {
      setWizardError('Isi minimal 1 item & harga satuan di Langkah 2.')
      setStep(2)
      return
    }
    setSubmitting(true)
    try {
      const inv = await createCustomerInvoice({
        customer_id: customerPublicId,
        customer_name: customerName.trim(),
        customer_whatsapp: customerWhatsapp.trim() || null,
        due_date: dueDate || null,
        billing_mode: billingMode,
        recurring_frequency: billingMode === 'recurring' ? recurringFrequency : null,
        recurring_interval_days:
          billingMode === 'recurring' && recurringFrequency === 'custom'
            ? Math.max(1, Number(customDays) || 30)
            : null,
        initial_paid_amount: String(Math.max(0, Number(initialPaidInput) || 0)),
        payment_method: paymentMethod,
        notes: notes.trim() || null,
        client_request_id: generateClientRequestId(),
        items: validDraftItems.map((it) => ({
          koi_item_public_id: it.koiItemPublicId,
          item_name: it.itemName.trim(),
          item_notes: it.itemNotes.trim() || null,
          item_type: it.itemType,
          qty: String(Math.max(0.01, Number(it.qtyInput) || 1)),
          unit: it.unit.trim() || 'unit',
          unit_price: String(Math.max(0, Number(it.unitPriceInput) || 0)),
          unit_cost: String(Math.max(0, Number(it.unitCostInput) || 0)),
        })),
      })
      setCreatedInvoice(inv)
      setCustomerName('')
      setCustomerPublicId(null)
      setCustomerWhatsapp('')
      setDraftItems([createEmptyInvoiceDraftRow()])
      setInitialPaidInput('0')
      setNotes('')
      setStep(1)
      if (inv.auto_created_customer) {
        void refreshCustomerSuggestionsCache()
      }
      await loadSummary()
      onInvoiceMutated?.()
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Gagal membuat tagihan cepat.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!canCreateInvoices && !autoGeneratedNotice) return null

  return (
    <section
      data-testid="dashboard-invoice-section"
      aria-label="Buat Kuitansi Cepat Pelanggan"
      className="pond-card border-[#0A6EBD]/25 p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="pond-h2 text-[#063A5E]">Buat Kuitansi Cepat</h2>
          <p className="pond-meta text-[#5B7A8C]">
            Catat tagihan rutin bulanan atau sekali bayar langsung untuk pelanggan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateInvoices && (
            <button
              type="button"
              onClick={() => {
                setWizardOpen((prev) => !prev)
                setCreatedInvoice(null)
                setWizardError('')
              }}
              data-testid="dashboard-invoice-wizard-toggle"
              className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-3.5 text-[12px] font-extrabold"
            >
              {wizardOpen ? 'Tutup Buat Kuitansi' : '+ Buat Kuitansi'}
            </button>
          )}
          <Link
            to="/app/invoices"
            className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3.5 text-[12px]"
          >
            Daftar Kuitansi &rarr;
          </Link>
        </div>
      </div>

      {autoGeneratedNotice && (
        <div className="mt-2 rounded-[10px] border border-[#2EC5E6]/60 bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#063A5E]">
          {autoGeneratedNotice}
        </div>
      )}

      {/* Wizard Pembuatan Tagihan 3 Langkah di Dashboard */}
      {wizardOpen && canCreateInvoices && (
        <div
          data-testid="dashboard-invoice-wizard-box"
          className="mt-3 space-y-3 rounded-[14px] border border-[#2EC5E6] bg-[#EFF8FD] p-3 lg:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-extrabold text-[#063A5E]">
              Buat Kuitansi &bull; Langkah {step} dari 3
            </p>
            <div className="flex gap-1">
              {[1, 2, 3].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setStep(num as 1 | 2 | 3)}
                  className={`min-h-[34px] rounded-full px-3 text-[11px] font-extrabold ${
                    step === num
                      ? 'bg-[#0A6EBD] text-white'
                      : 'border border-[#D6EBF7] bg-white text-[#063A5E]'
                  }`}
                >
                  {num}. {num === 1 ? 'Pelanggan' : num === 2 ? 'Item' : 'Simpan'}
                </button>
              ))}
            </div>
          </div>

          {createdInvoice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#0A6EBD]/30 bg-white px-3 py-2 text-[12px]">
              <span className="font-bold text-[#063A5E]">
                Kuitansi {createdInvoice.invoice_no} untuk {createdInvoice.customer_name} berhasil dibuat!
              </span>
              <Link
                to="/app/invoices"
                className="inline-flex min-h-[38px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white"
              >
                Cetak A4 / Kirim WA &rarr;
              </Link>
            </div>
          )}

          {wizardError && (
            <p className="rounded-[10px] bg-[#FEE2E2] px-3 py-2 text-[12px] font-bold text-[#DC2626]">
              {wizardError}
            </p>
          )}

          {step === 1 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                  Nama Pelanggan (Baru Otomatis Jadi Member)
                </label>
                <SmartCustomerNameInput
                  value={customerName}
                  customerPublicId={customerPublicId}
                  onChange={handleCustomerPick}
                  placeholder="Pilih member atau ketik nama baru"
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>
              <div>
                <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                  No. WhatsApp (Opsional)
                </label>
                <input
                  type="tel"
                  value={customerWhatsapp}
                  onChange={(e) => setCustomerWhatsapp(e.target.value)}
                  placeholder="0812..."
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>
              <div>
                <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                  Jenis Penagihan
                </label>
                <select
                  value={billingMode}
                  onChange={(e) => setBillingMode(e.target.value as BillingMode)}
                  className="pond-input min-h-[44px] w-full px-3"
                >
                  <option value="one_time">Satu Kali</option>
                  <option value="recurring">Rutin (Recurring)</option>
                </select>
              </div>
              {billingMode === 'recurring' ? (
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Frekuensi Rutin
                  </label>
                  <select
                    value={recurringFrequency}
                    onChange={(e) => setRecurringFrequency(e.target.value as RecurringFrequency)}
                    className="pond-input min-h-[44px] w-full px-3"
                  >
                    <option value="weekly">Mingguan</option>
                    <option value="monthly">Bulanan</option>
                    <option value="quarterly">3 Bulanan</option>
                    <option value="semi_annual">6 Bulanan</option>
                    <option value="annual">Tahunan</option>
                    <option value="custom">Kustom (Hari)</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Jatuh Tempo (Opsional)
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>
              )}
              {billingMode === 'recurring' && recurringFrequency === 'custom' && (
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Interval Hari
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>
              )}
              <div className="flex justify-end sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="pond-btn-primary min-h-[44px] px-5 text-[13px] font-extrabold"
                >
                  Lanjut ke Item &rarr;
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <InvoiceItemsEditor
                compact
                rows={draftItems}
                itemSuggestions={itemSuggestions}
                canViewCost={canViewCost}
                onChangeRows={setDraftItems}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#0A6EBD]/25 bg-white px-3 py-2 text-[12.5px]">
                <span className="font-bold text-[#5B7A8C]">
                  {validDraftItems.length} item siap ditagihkan
                </span>
                <span className="font-extrabold text-[#063A5E] tabular-nums">
                  Total: {formatRupiah(stepTotalAmount)}
                </span>
              </div>

              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="pond-btn-secondary min-h-[44px] px-4 text-[12.5px]"
                >
                  &larr; Kembali
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="pond-btn-primary min-h-[44px] px-5 text-[13px] font-extrabold"
                >
                  Lanjut Ringkasan &rarr;
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-2.5">
              <div className="rounded-[12px] border border-[#D6EBF7] bg-white p-3 text-[12.5px]">
                <p className="font-extrabold text-[#063A5E]">
                  {customerName || customerWhatsapp} &bull;{' '}
                  {billingMode === 'recurring' ? `Rutin (${recurringFrequency})` : 'Satu Kali'}
                </p>
                <ul className="mt-1.5 space-y-1 text-[12px] text-[#355E78]">
                  {validDraftItems.map((it) => (
                    <li key={it.rowKey} className="flex items-start justify-between gap-2">
                      <span>
                        {it.itemName} ({it.qtyInput} {it.unit})
                        {it.itemNotes.trim() ? ` — ${it.itemNotes.trim()}` : ''}
                      </span>
                      <strong className="shrink-0 text-[#063A5E] tabular-nums">
                        {formatRupiah((Number(it.qtyInput) || 0) * (Number(it.unitPriceInput) || 0))}
                      </strong>
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 border-t border-[#EAF4FA] pt-1.5 font-extrabold text-[#0A6EBD] tabular-nums">
                  Total Kuitansi: {formatRupiah(stepTotalAmount)}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    DP / Pembayaran Awal (Opsional, Rp)
                  </label>
                  <RupiahInput
                    value={initialPaidInput}
                    onChange={setInitialPaidInput}
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Metode Bayar
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
                    className="pond-input min-h-[44px] w-full px-3"
                  >
                    <option value="qris">QRIS</option>
                    <option value="cash">Tunai / Cash</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="other">Lainnya</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="pond-meta block font-bold text-[#0B2A3F]">
                    Catatan Kuitansi
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Catatan opsional"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                  <VoiceMicButton value={notes} onChange={setNotes} label="Dikte Catatan" />
                </div>
              </div>

              <div className="flex justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="pond-btn-secondary min-h-[44px] px-4 text-[12.5px]"
                >
                  &larr; Kembali
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSaveWizardInvoice()}
                  className="pond-btn-primary min-h-[44px] px-6 text-[13px] font-extrabold disabled:opacity-55"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Kuitansi Sekarang'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
