import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import { CircularRedMicButton } from '../CircularRedMicButton'
import { PaymentChannelInfoBox } from '../PaymentChannelInfoBox'
import { RupiahInput } from '../RupiahInput'
import { SmartCustomerNameInput } from '../SmartCustomerNameInput'
import { VoiceMicButton } from '../VoiceMicButton'
import { VoiceQuickReceiptAgentModal } from './VoiceQuickReceiptAgentModal'
import { getVoiceQuickReceiptStatus } from '../../services/aiVoiceQuickReceiptService'
import type { VoiceSaleStatusResponseDto } from '../../services/aiVoiceSaleService'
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
  buildInvoiceWhatsappUrl,
  createCustomerInvoice,
  getCustomerInvoiceSummary,
  getCustomerInvoices,
  invoiceStatusMeta,
  processDueRecurringInvoices,
  type BillingMode,
  type CustomerInvoiceDto,
  type CustomerInvoiceSummaryDto,
  type InvoicePaymentMethod,
  type InvoicePaymentShareInfo,
  type RecurringFrequency,
} from '../../services/invoiceService'
import {
  generateClientRequestId,
  getPosBootstrap,
  type PosBootstrapDto,
} from '../../services/posService'
import { useAccess } from '../../utils/access'
import { useAuth } from '../../stores/authStore'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

interface DashboardInvoiceSectionProps {
  onInvoiceMutated?: () => void
  onSummaryLoaded?: (sum: CustomerInvoiceSummaryDto) => void
}

interface ReceiptPaymentWidgetCardProps {
  summary: CustomerInvoiceSummaryDto | null
  loading?: boolean
  staggerIndex?: number
}

export function ReceiptPaymentWidgetCard({
  summary,
  loading = false,
  staggerIndex = 6,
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
      style={getStaggerStyle(staggerIndex)}
      className="pond-card anim-stagger-card col-span-2 flex flex-col gap-2.5 border-[#0A6EBD]/25 bg-white p-3 lg:col-span-3 lg:p-4"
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
          className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center px-3.5 text-[12px]"
        >
          Kelola Kuitansi &rarr;
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3">
        {/* Rutin / Bulanan */}
        <Link
          to="/app/invoices?mode=recurring"
          data-testid="widget-receipt-recurring-box"
          className="anim-bounce-card flex items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/50 bg-[#EFF8FD] px-3 py-2.5 hover:border-[#0A6EBD]"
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
          className="anim-bounce-card flex items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#F8FCFF] px-3 py-2.5 hover:border-[#0A6EBD]"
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
  const navigate = useNavigate()
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const aiAddonActive = hasAddon('ai_assistant')
  const canViewInvoices = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreateInvoices =
    canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')

  const [autoGeneratedNotice, setAutoGeneratedNotice] = useState('')

  // Smart Search "Terima Bayar Cepat" langsung dari daftar kuitansi
  const [quickPayOpen, setQuickPayOpen] = useState(false)
  const [quickPayQuery, setQuickPayQuery] = useState('')
  const [quickPayInvoices, setQuickPayInvoices] = useState<CustomerInvoiceDto[]>([])
  const [quickPayRemoteResults, setQuickPayRemoteResults] = useState<CustomerInvoiceDto[] | null>(
    null,
  )
  const [quickPayLoading, setQuickPayLoading] = useState(false)
  const [quickPayError, setQuickPayError] = useState('')
  const quickPayLoadedRef = useRef(false)
  const quickPayInputRef = useRef<HTMLInputElement | null>(null)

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
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('cash')
  const [notes, setNotes] = useState('')
  const [paymentProofUrl, setPaymentProofUrl] = useState<string | null>(null)
  const [paymentProofBusy, setPaymentProofBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [wizardError, setWizardError] = useState('')
  const [createdInvoice, setCreatedInvoice] = useState<CustomerInvoiceDto | null>(null)
  const [voiceQuickReceiptOpen, setVoiceQuickReceiptOpen] = useState(false)
  const [precheckedQuickReceiptAiStatus, setPrecheckedQuickReceiptAiStatus] =
    useState<VoiceSaleStatusResponseDto | null>(null)
  const [quickReceiptStatusChecked, setQuickReceiptStatusChecked] = useState(false)

  useEffect(() => {
    if (!canCreateInvoices) return
    if (!aiAddonActive) {
      setPrecheckedQuickReceiptAiStatus(null)
      setQuickReceiptStatusChecked(true)
      return
    }
    let active = true
    setQuickReceiptStatusChecked(false)
    void getVoiceQuickReceiptStatus(user?.branch_id)
      .then((res) => {
        if (active) setPrecheckedQuickReceiptAiStatus(res)
      })
      .catch(() => {
        if (active) setPrecheckedQuickReceiptAiStatus(null)
      })
      .finally(() => {
        if (active) setQuickReceiptStatusChecked(true)
      })
    return () => {
      active = false
    }
  }, [aiAddonActive, canCreateInvoices, user?.branch_id])

  const canOpenAiSettings = user?.role === 'owner' || canAccess('settings', 'view')
  const isQuickReceiptMicReady =
    aiAddonActive && Boolean(precheckedQuickReceiptAiStatus?.is_connected)
  const showQuickReceiptMicHint = quickReceiptStatusChecked && !isQuickReceiptMicReady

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

  // Auto-focus & muat daftar kuitansi tenant aktif saat panel "Terima Bayar" dibuka
  useEffect(() => {
    if (!quickPayOpen || !canViewInvoices) return
    const rafId = window.requestAnimationFrame(() => {
      quickPayInputRef.current?.focus()
    })
    if (quickPayLoadedRef.current) {
      return () => window.cancelAnimationFrame(rafId)
    }
    let cancelled = false
    setQuickPayLoading(true)
    setQuickPayError('')
    void getCustomerInvoices({ limit: 200 })
      .then((res) => {
        if (cancelled) return
        setQuickPayInvoices(res.items || [])
        quickPayLoadedRef.current = true
      })
      .catch((err) => {
        if (cancelled) return
        setQuickPayError(
          err instanceof Error ? err.message : 'Gagal memuat daftar kuitansi pelanggan.',
        )
      })
      .finally(() => {
        if (!cancelled) setQuickPayLoading(false)
      })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [quickPayOpen, canViewInvoices])

  // Smart search server-side saat ketikan >= 2 huruf agar daftar >200 nama tetap akurat
  useEffect(() => {
    if (!quickPayOpen || !canViewInvoices) return
    const qTrim = quickPayQuery.trim()
    if (qTrim.length < 2) {
      setQuickPayRemoteResults(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void getCustomerInvoices({ q: qTrim, limit: 40 })
        .then((res) => {
          if (!cancelled) {
            setQuickPayRemoteResults(res.items || [])
          }
        })
        .catch(() => {
          // Tetap andalkan cache daftar lokal
        })
    }, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [quickPayOpen, quickPayQuery, canViewInvoices])

  const filteredQuickPayInvoices = useMemo(() => {
    const mergedMap = new Map<string, CustomerInvoiceDto>()
    for (const inv of quickPayInvoices) {
      mergedMap.set(inv.public_id, inv)
    }
    if (quickPayRemoteResults) {
      for (const inv of quickPayRemoteResults) {
        mergedMap.set(inv.public_id, inv)
      }
    }
    const qLower = quickPayQuery.trim().toLowerCase()
    const candidates = Array.from(mergedMap.values()).filter((inv) => {
      if (!qLower) return true
      return (
        inv.customer_name.toLowerCase().includes(qLower) ||
        inv.invoice_no.toLowerCase().includes(qLower) ||
        (inv.customer_whatsapp || '').toLowerCase().includes(qLower)
      )
    })
    candidates.sort((a, b) => {
      const aUnpaid = a.status !== 'paid' && Number(a.remaining_amount) > 0 ? 0 : 1
      const bUnpaid = b.status !== 'paid' && Number(b.remaining_amount) > 0 ? 0 : 1
      if (aUnpaid !== bUnpaid) return aUnpaid - bUnpaid
      if (qLower) {
        const aStarts = a.customer_name.toLowerCase().startsWith(qLower) ? 0 : 1
        const bStarts = b.customer_name.toLowerCase().startsWith(qLower) ? 0 : 1
        if (aStarts !== bStarts) return aStarts - bStarts
      }
      const remDiff = Number(b.remaining_amount) - Number(a.remaining_amount)
      if (remDiff !== 0) return remDiff
      return String(b.invoice_date).localeCompare(String(a.invoice_date))
    })
    return candidates.slice(0, 8)
  }, [quickPayInvoices, quickPayRemoteResults, quickPayQuery])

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

  if (!canViewInvoices) return null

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

  async function handleSaveWizardInvoice(openReceivePayment = false) {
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
        attachment_url:
          paymentMethod === 'qris' || paymentMethod === 'transfer' ? paymentProofUrl : null,
        client_request_id: generateClientRequestId(),
        items: validDraftItems.map((it) => ({
          koi_item_public_id: it.koiItemPublicId,
          item_code: it.itemCode || null,
          barcode: it.barcode || null,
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
      quickPayLoadedRef.current = false
      setCustomerName('')
      setCustomerPublicId(null)
      setCustomerWhatsapp('')
      setDraftItems([createEmptyInvoiceDraftRow()])
      setInitialPaidInput('0')
      setPaymentMethod('cash')
      setNotes('')
      setPaymentProofUrl(null)
      setStep(1)
      if (inv.auto_created_customer) {
        void refreshCustomerSuggestionsCache()
      }
      await loadSummary()
      onInvoiceMutated?.()
      if (openReceivePayment && inv.status !== 'paid' && Number(inv.remaining_amount) > 0) {
        navigate(`/app/invoices?pay=${encodeURIComponent(inv.public_id)}`, {
          state: { invoice: inv },
        })
      }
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
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:flex-1">
          <div className="min-w-0 flex-1">
            <h2 className="pond-h2 text-[#063A5E]">Buat Kuitansi Cepat</h2>
            <p className="pond-meta text-[#5B7A8C]">
              Catat tagihan rutin bulanan atau sekali bayar langsung untuk pelanggan.
            </p>
          </div>
          {canCreateInvoices && (
            <div className="flex flex-col items-end gap-1">
              <CircularRedMicButton
                disabled={!isQuickReceiptMicReady}
                onClick={() => {
                  if (!aiAddonActive || !isQuickReceiptMicReady) return
                  setQuickPayOpen(false)
                  setWizardOpen(false)
                  setVoiceQuickReceiptOpen(true)
                }}
                testId="dashboard-quick-receipt-mic-btn"
                ariaLabel={
                  isQuickReceiptMicReady
                    ? 'Buat Kuitansi Cepat Pakai Suara AI (MIC)'
                    : !aiAddonActive
                      ? 'Catat Suara nonaktif di Paket Basic — perlu Add-On AI & Suara'
                      : 'Mic suara nonaktif — isi kunci API dulu di pengaturan'
                }
                title={
                  isQuickReceiptMicReady
                    ? 'Buat kuitansi cepat pakai suara AI'
                    : !aiAddonActive
                      ? 'Fitur Catat Suara butuh Add-On AI & Suara (tidak termasuk Paket Basic).'
                      : 'Isi kunci API dulu di pengaturan agar mic ini bisa dipakai.'
                }
              />
            </div>
          )}
        </div>

        {canCreateInvoices && showQuickReceiptMicHint && (
          <p
            data-testid="dashboard-quick-receipt-mic-api-hint"
            className="w-full text-right text-[11px] font-semibold leading-snug text-[#5B7A8C]"
          >
            {!aiAddonActive ? (
              <>
                Catat Suara butuh Add-On AI &amp; Suara{' '}
                {user?.role === 'owner' ? (
                  <Link to="/app/settings/addons" className="font-bold text-[#0A6EBD] underline">
                    (Aktifkan)
                  </Link>
                ) : (
                  <span>(hubungi pemilik)</span>
                )}
                .
              </>
            ) : (
              <>
                Isi kunci API dulu{' '}
                {canOpenAiSettings ? (
                  <Link
                    to="/app/settings/integrations/ai"
                    className="font-bold text-[#0A6EBD] underline"
                  >
                    di pengaturan
                  </Link>
                ) : (
                  <span>di pengaturan</span>
                )}{' '}
                agar mic ini bisa dipakai.
              </>
            )}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {canCreateInvoices && (
            <>
              <button
                type="button"
                onClick={() => {
                  setQuickPayOpen((prev) => {
                    const next = !prev
                    if (next) setWizardOpen(false)
                    return next
                  })
                  setQuickPayError('')
                }}
                data-testid="dashboard-quick-pay-toggle"
                className={`anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] px-3.5 text-[12px] font-extrabold ${
                  quickPayOpen
                    ? 'border border-[#063A5E] bg-[#D9F0FB] text-[#063A5E]'
                    : 'bg-[#063A5E] text-white shadow-sm hover:bg-[#0A6EBD]'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 10h18M7 15h3m4 0h3M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"
                  />
                </svg>
                <span>{quickPayOpen ? 'Tutup Bayar' : 'Terima Bayar'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWizardOpen((prev) => {
                    const next = !prev
                    if (next) setQuickPayOpen(false)
                    return next
                  })
                  setCreatedInvoice(null)
                  setWizardError('')
                }}
                data-testid="dashboard-invoice-wizard-toggle"
                className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-3.5 text-[12px] font-extrabold"
              >
                {wizardOpen ? 'Tutup Buat Kuitansi' : '+ Buat Kuitansi'}
              </button>
              <Link
                to="/app/invoices?estimate=1"
                data-testid="dashboard-estimate-shortcut"
                className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                Perkiraan Harga
              </Link>
            </>
          )}
          <Link
            to="/app/invoices"
            className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3.5 text-[12px]"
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

      {/* Panel Terima Bayar Cepat + Smart Search Nama Daftar Kuitansi */}
      {quickPayOpen && canCreateInvoices && (
        <div
          data-testid="dashboard-quick-pay-box"
          className="anim-panel-enter mt-3 space-y-2.5 rounded-[14px] border border-[#2EC5E6] bg-[#EFF8FD] p-3 lg:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-extrabold text-[#063A5E]">
                Terima Bayar Kuitansi Cepat
              </p>
              <p className="pond-meta text-[#355E78]">
                Ketik nama pelanggan atau nomor kuitansi, lalu ketuk untuk langsung bayar.
              </p>
            </div>
            <span className="pond-chip bg-white px-2.5 py-0.5 text-[10.5px] font-bold text-[#0A6EBD]">
              Belum Lunas di Atas
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={quickPayInputRef}
              type="search"
              value={quickPayQuery}
              onChange={(e) => setQuickPayQuery(e.target.value)}
              data-testid="dashboard-quick-pay-input"
              placeholder="Cari nama pelanggan atau nomor kuitansi..."
              aria-label="Cari nama dari daftar kuitansi untuk terima bayar"
              className="pond-input min-h-[44px] w-full flex-1 bg-white px-3 text-[13px]"
            />
            {quickPayQuery.trim() && (
              <button
                type="button"
                onClick={() => {
                  setQuickPayQuery('')
                  quickPayInputRef.current?.focus()
                }}
                aria-label="Hapus kata kunci pencarian"
                className="pond-btn-secondary min-h-[44px] min-w-[44px] shrink-0 px-3 text-[12px]"
              >
                Reset
              </button>
            )}
          </div>

          {quickPayError && (
            <p className="rounded-[10px] bg-[#FEE2E2] px-3 py-2 text-[12px] font-bold text-[#DC2626]">
              {quickPayError}
            </p>
          )}

          {quickPayLoading && quickPayInvoices.length === 0 ? (
            <p className="rounded-[10px] border border-[#D6EBF7] bg-white px-3 py-2.5 text-[12px] font-semibold text-[#5B7A8C]">
              Memuat daftar kuitansi...
            </p>
          ) : filteredQuickPayInvoices.length === 0 ? (
            <div className="rounded-[10px] border border-[#D6EBF7] bg-white px-3 py-2.5 text-[12px] font-semibold text-[#5B7A8C]">
              {quickPayQuery.trim()
                ? 'Tidak ada kuitansi yang cocok dengan pencarian Anda.'
                : 'Belum ada kuitansi tercatat pada usaha Anda.'}
            </div>
          ) : (
            <div className="flex max-h-[268px] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {filteredQuickPayInvoices.map((inv) => {
                const st = invoiceStatusMeta(inv.status)
                const isUnpaid = inv.status !== 'paid' && Number(inv.remaining_amount) > 0
                return (
                  <button
                    key={inv.public_id}
                    type="button"
                    data-testid={`dashboard-quick-pay-item-${inv.public_id}`}
                    onClick={() =>
                      navigate(`/app/invoices?pay=${encodeURIComponent(inv.public_id)}`, {
                        state: { quickPayInvoice: inv },
                      })
                    }
                    className="anim-bounce-btn flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-white px-3 py-2 text-left hover:border-[#0A6EBD] hover:bg-[#F5FBFE]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-extrabold text-[#063A5E]">
                          {inv.customer_name}
                        </span>
                        <span className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${st.className}`}>
                          {st.label}
                        </span>
                      </div>
                      <p className="pond-meta truncate text-[#5B7A8C]">
                        {inv.invoice_no} &bull; {formatTanggalId(inv.invoice_date)} &bull;{' '}
                        {inv.billing_mode === 'recurring' ? 'Rutin' : 'Sekali'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {isUnpaid ? (
                        <>
                          <p className="text-[12.5px] font-extrabold text-[#DC2626] tabular-nums">
                            Sisa {formatRupiah(inv.remaining_amount)}
                          </p>
                          <p className="text-[10.5px] font-extrabold text-[#0A6EBD]">
                            Bayar &rarr;
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-[12px] font-bold text-[#0A6EBD] tabular-nums">
                            {formatRupiah(inv.total_amount)}
                          </p>
                          <p className="text-[10.5px] font-semibold text-[#5B7A8C]">
                            Detail &rarr;
                          </p>
                        </>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Wizard Pembuatan Tagihan 3 Langkah di Dashboard */}
      {wizardOpen && canCreateInvoices && (
        <div
          data-testid="dashboard-invoice-wizard-box"
          className="anim-panel-enter mt-3 space-y-3 rounded-[14px] border border-[#2EC5E6] bg-[#EFF8FD] p-3 lg:p-4"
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

          {createdInvoice && (() => {
            const shareInfo: InvoicePaymentShareInfo = {
              bankName: bootstrap?.settings.bank_name || user?.tenant?.bank_name || null,
              bankAccountNumber:
                bootstrap?.settings.bank_account_number || user?.tenant?.bank_account_number || null,
              bankAccountHolder:
                bootstrap?.settings.bank_account_holder || user?.tenant?.bank_account_holder || null,
              paymentAccounts: bootstrap?.payment_accounts || null,
              hasQris: Boolean(bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url),
              qrisImageUrl:
                bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null,
              paymentGateways:
                bootstrap?.active_payment_gateways || user?.tenant?.active_payment_gateways || null,
            }
            const waHref = buildInvoiceWhatsappUrl(
              createdInvoice,
              bootstrap?.settings.farm_name ||
                user?.tenant?.name ||
                getBusinessModeConfig(user?.tenant?.business_mode).menuLabels.entitySingular,
              bootstrap?.settings.store_whatsapp ?? null,
              shareInfo,
            )
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#0A6EBD]/30 bg-white px-3 py-2 text-[12px]">
                <span className="font-bold text-[#063A5E]">
                  Kuitansi {createdInvoice.invoice_no} untuk {createdInvoice.customer_name} berhasil dibuat!
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {createdInvoice.status !== 'paid' && Number(createdInvoice.remaining_amount) > 0 && (
                    <Link
                      to={`/app/invoices?pay=${encodeURIComponent(createdInvoice.public_id)}`}
                      state={{ invoice: createdInvoice }}
                      data-testid="dashboard-created-invoice-pay-btn"
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[10px] border-2 border-[#0A6EBD] bg-white px-3 text-[11.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                    >
                      Terima Bayar
                    </Link>
                  )}
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="dashboard-created-invoice-wa-btn"
                    className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD] bg-[#E6F4FB] px-3 text-[11.5px] font-extrabold text-[#063A5E]"
                  >
                    Kirim WhatsApp
                  </a>
                  <Link
                    to="/app/invoices"
                    className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white"
                  >
                    Cetak A4 / Daftar &rarr;
                  </Link>
                </div>
              </div>
            )
          })()}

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
                    <option value="cash">Tunai</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                    <option value="payment_gateway">Payment Gateway</option>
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

              {(paymentMethod === 'qris' ||
                paymentMethod === 'transfer' ||
                paymentMethod === 'payment_gateway') && (() => {
                const primaryAcc = bootstrap?.payment_accounts?.[0] ?? null
                return (
                  <PaymentChannelInfoBox
                    method={paymentMethod}
                    qrisImageUrl={
                      bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null
                    }
                    bankName={
                      primaryAcc?.bank_name ||
                      bootstrap?.settings.bank_name ||
                      user?.tenant?.bank_name ||
                      null
                    }
                    bankAccountNumber={
                      primaryAcc?.account_number ||
                      bootstrap?.settings.bank_account_number ||
                      user?.tenant?.bank_account_number ||
                      null
                    }
                    bankAccountHolder={
                      primaryAcc?.account_holder ||
                      bootstrap?.settings.bank_account_holder ||
                      user?.tenant?.bank_account_holder ||
                      null
                    }
                    amount={Number(initialPaidInput) > 0 ? Number(initialPaidInput) : stepTotalAmount}
                    paymentGateways={
                      bootstrap?.active_payment_gateways ||
                      user?.tenant?.active_payment_gateways ||
                      null
                    }
                    farmName={bootstrap?.settings.farm_name || user?.tenant?.name}
                    customerName={customerName}
                    customerWhatsapp={customerWhatsapp}
                    compact
                    proofAttachmentUrl={paymentProofUrl}
                    onProofAttachmentChange={
                      paymentMethod === 'qris' || paymentMethod === 'transfer'
                        ? setPaymentProofUrl
                        : undefined
                    }
                    onProofProcessingChange={setPaymentProofBusy}
                    proofTestId="dashboard-invoice-proof-picker"
                  />
                )
              })()}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="pond-btn-secondary min-h-[44px] px-4 text-[12.5px]"
                >
                  &larr; Kembali
                </button>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    disabled={submitting || paymentProofBusy}
                    data-testid="dashboard-save-and-receive-pay-btn"
                    onClick={() => void handleSaveWizardInvoice(true)}
                    className="anim-bounce-btn inline-flex min-h-[48px] items-center justify-center rounded-[12px] border-2 border-[#0A6EBD] bg-white px-4 text-[13px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-55"
                  >
                    {submitting ? 'Memproses...' : 'Simpan & Terima Bayar'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting || paymentProofBusy}
                    onClick={() => void handleSaveWizardInvoice(false)}
                    className="pond-btn-primary anim-bounce-btn min-h-[48px] px-6 text-[13px] font-extrabold disabled:opacity-55"
                  >
                    {submitting ? 'Menyimpan...' : 'Simpan Kuitansi Sekarang'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <VoiceQuickReceiptAgentModal
        open={voiceQuickReceiptOpen}
        onClose={() => setVoiceQuickReceiptOpen(false)}
        initialAiStatus={precheckedQuickReceiptAiStatus}
        onInvoiceSaved={(inv) => {
          setCreatedInvoice(inv)
          quickPayLoadedRef.current = false
          void loadSummary()
          onInvoiceMutated?.()
        }}
      />
    </section>
  )
}
