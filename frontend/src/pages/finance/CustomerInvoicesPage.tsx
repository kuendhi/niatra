import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { BottomSheetModal } from '../../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import { RupiahInput } from '../../components/RupiahInput'
import { SmartCustomerNameInput } from '../../components/SmartCustomerNameInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  InvoiceA4PrintModal,
  type InvoicePrintMode,
} from '../../components/invoices/InvoiceA4PrintModal'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import {
  RECURRING_FREQUENCY_LABELS,
  buildInvoiceThermalReceiptPayload,
  buildInvoiceWhatsappUrl,
  createCustomerInvoice,
  getCustomerInvoiceSummary,
  getCustomerInvoices,
  invoiceStatusMeta,
  payCustomerInvoice,
  processDueRecurringInvoices,
  type BillingMode,
  type CustomerInvoiceDto,
  type CustomerInvoiceSummaryDto,
  type InvoiceItemType,
  type InvoicePaymentMethod,
  type InvoiceStatus,
  type RecurringFrequency,
} from '../../services/invoiceService'
import {
  generateClientRequestId,
  getPosBootstrap,
  triggerReceiptPrint,
  type PosBootstrapDto,
} from '../../services/posService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { isAndroidHybridApp } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'

interface InvoiceDraftItemRow {
  rowKey: string
  koiItemPublicId: string | null
  itemName: string
  itemType: InvoiceItemType
  qtyInput: string
  unit: string
  unitPriceInput: string
  unitCostInput: string
  stockBadge: string | null
}

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function createEmptyItemRow(): InvoiceDraftItemRow {
  return {
    rowKey: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    koiItemPublicId: null,
    itemName: '',
    itemType: 'goods',
    qtyInput: '1',
    unit: 'unit',
    unitPriceInput: '0',
    unitCostInput: '0',
    stockBadge: null,
  }
}

function formatDayHeading(isoDate: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!parts) return isoDate
  const dt = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
  if (Number.isNaN(dt.getTime())) return isoDate
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt)
}

export function CustomerInvoicesPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const [searchParams] = useSearchParams()

  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreateEdit =
    canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')

  const [invoices, setInvoices] = useState<CustomerInvoiceDto[]>([])
  const [summary, setSummary] = useState<CustomerInvoiceSummaryDto | null>(null)
  const [bootstrap, setBootstrap] = useState<PosBootstrapDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [processingRecurring, setProcessingRecurring] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [noticeMsg, setNoticeMsg] = useState('')

  // Filter daftar riwayat
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | ''>('')
  const [modeFilter, setModeFilter] = useState<BillingMode | ''>('')
  const [searchQuery, setSearchQuery] = useState('')

  // Accordion hari & per tagihan (keduanya tertutup default)
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  const [openInvoiceIds, setOpenInvoiceIds] = useState<Record<string, boolean>>({})

  // Form Buat Tagihan
  const [formOpen, setFormOpen] = useState(() => searchParams.get('new') === '1')
  const [customerName, setCustomerName] = useState('')
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerWhatsapp, setCustomerWhatsapp] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [billingMode, setBillingMode] = useState<BillingMode>('one_time')
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('monthly')
  const [recurringIntervalDays, setRecurringIntervalDays] = useState('30')
  const [invoiceDate, setInvoiceDate] = useState(getTodayIso)
  const [dueDate, setDueDate] = useState('')
  const [draftItems, setDraftItems] = useState<InvoiceDraftItemRow[]>(() => [
    createEmptyItemRow(),
  ])
  const [initialPaidInput, setInitialPaidInput] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('transfer')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Print & Payment Modals
  const [printState, setPrintState] = useState<{
    invoice: CustomerInvoiceDto
    mode: InvoicePrintMode
  } | null>(null)
  const [payTarget, setPayTarget] = useState<CustomerInvoiceDto | null>(null)
  const [payAmountInput, setPayAmountInput] = useState('0')
  const [payMethod, setPayMethod] = useState<InvoicePaymentMethod>('transfer')
  const [payAccountId, setPayAccountId] = useState('')
  const [payNotes, setPayNotes] = useState('')
  const [paying, setPaying] = useState(false)

  const recurringTriggeredRef = useRef(false)
  const canViewCost = Boolean(bootstrap?.can_view_cost)
  const itemSuggestions = useMemo(() => {
    const names = new Set<string>()
    for (const c of bootstrap?.catalog_items || []) {
      if (c.name) names.add(c.name)
    }
    for (const inv of invoices) {
      for (const it of inv.items) {
        if (it.item_name) names.add(it.item_name)
      }
    }
    return Array.from(names)
  }, [bootstrap?.catalog_items, invoices])

  const loadData = useCallback(
    async (silent = false) => {
      if (!canView) {
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      try {
        const [listRes, sumRes, bootRes] = await Promise.all([
          getCustomerInvoices({
            status: statusFilter,
            billing_mode: modeFilter,
            q: searchQuery.trim() || undefined,
            limit: 200,
          }),
          getCustomerInvoiceSummary(),
          getPosBootstrap().catch(() => null),
        ])
        setInvoices(listRes.items)
        setSummary(sumRes)
        if (bootRes) {
          setBootstrap(bootRes)
          if (!paymentAccountId && bootRes.payment_accounts.length > 0) {
            setPaymentAccountId(bootRes.payment_accounts[0].public_id)
            setPayAccountId(bootRes.payment_accounts[0].public_id)
          }
        }
        setErrorMsg('')
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat data tagihan pelanggan.',
        )
      } finally {
        setLoading(false)
      }
    },
    [canView, modeFilter, paymentAccountId, searchQuery, statusFilter],
  )

  useEffect(() => {
    if (!canView) return
    if (!recurringTriggeredRef.current && canCreateEdit) {
      recurringTriggeredRef.current = true
      void (async () => {
        try {
          const proc = await processDueRecurringInvoices()
          if (proc.generated_count > 0) {
            setNoticeMsg(
              `${proc.generated_count} tagihan rutin jatuh tempo baru saja dibuat otomatis.`,
            )
          }
        } catch {
          // Abaikan bila offline / sementara gagal
        } finally {
          void loadData(false)
        }
      })()
    } else {
      void loadData(false)
    }
  }, [canCreateEdit, canView, loadData])

  async function handleTriggerRecurringNow() {
    setProcessingRecurring(true)
    setErrorMsg('')
    try {
      const res = await processDueRecurringInvoices()
      if (res.generated_count > 0) {
        setNoticeMsg(
          `Berhasil menerbitkan ${res.generated_count} tagihan rutin jatuh tempo ke daftar & laporan keuangan.`,
        )
      } else {
        setNoticeMsg('Semua tagihan rutin masih dalam jadwal. Belum ada siklus jatuh tempo baru.')
      }
      await loadData(true)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memproses tagihan rutin jatuh tempo.',
      )
    } finally {
      setProcessingRecurring(false)
    }
  }

  function updateDraftRow(rowKey: string, patch: Partial<InvoiceDraftItemRow>) {
    setDraftItems((prev) =>
      prev.map((row) => (row.rowKey === rowKey ? { ...row, ...patch } : row)),
    )
  }

  function handleCustomerPick(
    name: string,
    pubId: string | null,
    picked?: CustomerSuggestionDto,
  ) {
    setCustomerName(name)
    setCustomerPublicId(pubId)
    if (picked) {
      if (picked.whatsapp || picked.phone) {
        setCustomerWhatsapp(picked.whatsapp || picked.phone || '')
      }
      if (picked.address) {
        setCustomerAddress(picked.address)
      }
    }
  }

  function handleItemStockChoice(rowKey: string, choice: StockChoiceResult) {
    if (choice.action === 'use_stock' && choice.stockItem) {
      const stock = choice.stockItem
      updateDraftRow(rowKey, {
        itemName: choice.itemName,
        itemType: 'goods',
        koiItemPublicId: stock.koi_item_public_id,
        unit: stock.unit_label || 'unit',
        unitPriceInput: stock.sell_price ? String(Math.round(Number(stock.sell_price))) : '0',
        unitCostInput: stock.unit_cost ? String(Math.round(Number(stock.unit_cost))) : '0',
        stockBadge: `Ambil stok ${stock.source_badge} (sisa ${stock.available_qty} ${stock.unit_label})`,
      })
    } else {
      updateDraftRow(rowKey, {
        itemName: choice.itemName,
        koiItemPublicId: null,
        stockBadge: 'Belum ada di gudang -> otomatis dibuatkan aset gudang baru (jika Barang)',
      })
    }
  }

  const draftTotalAmount = useMemo(() => {
    return draftItems.reduce((acc, row) => {
      const qty = Math.max(0, Number(row.qtyInput) || 0)
      const price = Math.max(0, Number(row.unitPriceInput) || 0)
      return acc + qty * price
    }, 0)
  }, [draftItems])

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canCreateEdit) return
    setErrorMsg('')
    setNoticeMsg('')

    const validItems = draftItems.filter(
      (it) => it.itemName.trim().length >= 2 && Number(it.qtyInput) > 0,
    )
    if (validItems.length === 0) {
      setErrorMsg('Isi minimal 1 item barang atau jasa lengkap beserta jumlah dan harga.')
      return
    }
    if (draftTotalAmount <= 0) {
      setErrorMsg('Total nominal tagihan harus lebih besar dari Rp 0.')
      return
    }

    setSubmitting(true)
    try {
      const created = await createCustomerInvoice({
        customer_id: customerPublicId,
        customer_name: customerName.trim(),
        customer_whatsapp: customerWhatsapp.trim() || null,
        customer_address: customerAddress.trim() || null,
        invoice_date: invoiceDate || null,
        due_date: dueDate || null,
        billing_mode: billingMode,
        recurring_frequency: billingMode === 'recurring' ? recurringFrequency : null,
        recurring_interval_days:
          billingMode === 'recurring' && recurringFrequency === 'custom'
            ? Math.max(1, Number(recurringIntervalDays) || 30)
            : null,
        initial_paid_amount: String(Math.max(0, Number(initialPaidInput) || 0)),
        payment_method: paymentMethod,
        payment_account_id: paymentMethod === 'transfer' ? paymentAccountId || null : null,
        notes: notes.trim() || null,
        client_request_id: generateClientRequestId(),
        items: validItems.map((it) => ({
          koi_item_public_id: it.koiItemPublicId,
          item_name: it.itemName.trim(),
          item_type: it.itemType,
          qty: String(Math.max(0.01, Number(it.qtyInput) || 1)),
          unit: it.unit.trim() || 'unit',
          unit_price: String(Math.max(0, Number(it.unitPriceInput) || 0)),
          unit_cost: String(Math.max(0, Number(it.unitCostInput) || 0)),
        })),
      })

      const extraMemberMsg = created.auto_created_customer
        ? ` Pelanggan "${created.customer_name}" otomatis didaftarkan sebagai Member baru.`
        : ''
      setNoticeMsg(
        `Tagihan ${created.invoice_no} berhasil dibuat & tersambung ke laporan keuangan!${extraMemberMsg}`,
      )

      // Reset form & refresh daftar
      setCustomerName('')
      setCustomerPublicId(null)
      setCustomerWhatsapp('')
      setCustomerAddress('')
      setBillingMode('one_time')
      setDueDate('')
      setDraftItems([createEmptyItemRow()])
      setInitialPaidInput('0')
      setNotes('')
      setFormOpen(false)

      // Buka otomatis accordion hari ini agar tagihan baru langsung terlihat
      setOpenDays((prev) => ({ ...prev, [created.invoice_date]: true }))
      setOpenInvoiceIds((prev) => ({ ...prev, [created.public_id]: true }))

      if (created.auto_created_customer || readCachedCustomerSuggestions().length === 0) {
        void refreshCustomerSuggestionsCache()
      }
      await loadData(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan tagihan pelanggan.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleThermalButton(inv: CustomerInvoiceDto) {
    if (isAndroidHybridApp()) {
      const payload = buildInvoiceThermalReceiptPayload(
        inv,
        bootstrap?.settings ?? null,
        vendorName,
      )
      setNoticeMsg('Mengirim ping bangun & data kuitansi ke printer Bluetooth...')
      triggerReceiptPrint(payload, (res) => {
        if (res.success) {
          const printerLabel = res.printerName || 'Printer Thermal'
          const pingInfo = res.pingMs > 0 ? ` (Ping ${res.pingMs} ms)` : ''
          setNoticeMsg(`Kuitansi berhasil dicetak ke ${printerLabel}${pingInfo}.`)
        } else {
          setErrorMsg(res.message)
          setNoticeMsg('')
        }
      })
      return
    }
    setPrintState({ invoice: inv, mode: 'thermal' })
  }

  function openPayModal(inv: CustomerInvoiceDto) {
    setPayTarget(inv)
    setPayAmountInput(String(Math.round(Number(inv.remaining_amount) || 0)))
    setPayMethod('transfer')
    setPayNotes('')
  }

  async function handleConfirmPayment(e: FormEvent) {
    e.preventDefault()
    if (!payTarget) return
    setPaying(true)
    setErrorMsg('')
    try {
      const updated = await payCustomerInvoice(payTarget.public_id, {
        amount: String(Math.max(1, Number(payAmountInput) || 0)),
        payment_method: payMethod,
        payment_account_id: payMethod === 'transfer' ? payAccountId || null : null,
        notes: payNotes.trim() || null,
      })
      setNoticeMsg(
        updated.status === 'paid'
          ? `Tagihan ${updated.invoice_no} LUNAS (selesai) & kas/bank laporan keuangan diperbarui.`
          : `Pembayaran untuk ${updated.invoice_no} tercatat. Sisa tagihan: ${formatRupiah(updated.remaining_amount)}.`,
      )
      setPayTarget(null)
      await loadData(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran tagihan.')
    } finally {
      setPaying(false)
    }
  }

  const groupedByDay = useMemo(() => {
    const groups: Array<{
      dateKey: string
      label: string
      totalAmount: number
      items: CustomerInvoiceDto[]
    }> = []
    const byDate = new Map<string, CustomerInvoiceDto[]>()
    for (const inv of invoices) {
      const key = inv.invoice_date || inv.created_at.slice(0, 10)
      const list = byDate.get(key)
      if (list) list.push(inv)
      else byDate.set(key, [inv])
    }
    for (const [dateKey, list] of byDate.entries()) {
      groups.push({
        dateKey,
        label: formatDayHeading(dateKey),
        totalAmount: list.reduce((sum, r) => sum + (Number(r.total_amount) || 0), 0),
        items: list,
      })
    }
    groups.sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    return groups
  }, [invoices])

  const vendorName = bootstrap?.settings?.farm_name || user?.tenant?.name || 'Niatra Farm'
  const vendorWhatsapp = bootstrap?.settings?.store_whatsapp ?? null

  return (
    <AppShell title="Buat Kuitansi" subtitle="Kuitansi & Tagihan Pelanggan">
      {!canView ? (
        <AccessGuardNotice
          title="Akses Kuitansi Terbatas"
          message="Peran Anda belum memiliki izin melihat daftar kuitansi & tagihan pelanggan."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Buat Kuitansi & Tagihan"
            subtitle="Buat kuitansi & tagihan satu kali / rutin otomatis tanpa cron, terhubung ke member, gudang, cetak A4/thermal, WA, dan laporan keuangan."
            primaryAction={
              <div className="flex flex-wrap items-center gap-2">
                {canCreateEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleTriggerRecurringNow()}
                      disabled={processingRecurring}
                      data-testid="invoice-process-recurring-btn"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA] disabled:opacity-55"
                    >
                      {processingRecurring ? 'Memeriksa Rutin...' : 'Cek Tagihan Rutin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormOpen((prev) => !prev)}
                      data-testid="invoice-toggle-form-btn"
                      className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-[12.5px] font-extrabold"
                    >
                      {formOpen ? 'Tutup Form' : '+ Buat Kuitansi Baru'}
                    </button>
                  </>
                )}
                <Link
                  to="/app/customers"
                  className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3.5 text-[12px]"
                >
                  Data Member
                </Link>
              </div>
            }
          />

          {noticeMsg && (
            <div
              role="status"
              data-testid="invoice-notice-banner"
              className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 py-2.5 text-[12.5px] font-bold text-[#063A5E]"
            >
              {noticeMsg}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3.5 py-2.5 text-[12.5px] font-bold text-[#DC2626]"
            >
              {errorMsg}
            </div>
          )}

          {/* Ringkasan 5 Indikator Tagihan */}
          {loading && !summary ? (
            <div className="grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
              {[1, 2, 3, 4, 5].map((k) => (
                <CardLoadingSkeleton key={k} variant="metric" label="Menghitung tagihan..." />
              ))}
            </div>
          ) : (
            <section
              aria-label="Indikator Ringkasan Tagihan"
              className="grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3"
            >
              <div className="pond-card p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Tagihan Rutin Aktif</p>
                <p className="mt-1 text-[18px] font-extrabold text-[#0A6EBD] tabular-nums">
                  {summary?.active_recurring_count ?? 0} Jadwal
                </p>
                <p className="pond-meta text-[#5B7A8C]">Berjalan otomatis</p>
              </div>

              <div className="pond-card p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Jumlah Tagihan</p>
                <p className="mt-1 text-[18px] font-extrabold text-[#063A5E] tabular-nums">
                  {summary?.total_invoices_count ?? 0} Nota
                </p>
                <p className="pond-meta text-[#5B7A8C]">Semua periode</p>
              </div>

              <div className="pond-card p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Total Nominal</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary?.total_invoices_amount || '0')}
                </p>
                <p className="pond-meta text-[#5B7A8C]">Keseluruhan tagihan</p>
              </div>

              <div className="pond-card border-[#0A6EBD]/25 bg-[#EFF8FD] p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#0A6EBD]">Sudah Lunas (Selesai)</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary?.paid_invoices_amount || '0')}
                </p>
                <p className="pond-meta font-bold text-[#0A6EBD]">
                  {summary?.paid_invoices_count ?? 0} tagihan selesai
                </p>
              </div>

              <div className="pond-card col-span-2 border-[#F59E0B]/40 bg-[#FFFBEB] p-2.5 sm:col-span-1 lg:p-3.5">
                <p className="pond-meta font-bold text-[#B45309]">Belum Lunas</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#DC2626] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary?.unpaid_invoices_amount || '0')}
                </p>
                <p className="pond-meta font-bold text-[#B45309]">
                  {summary?.unpaid_invoices_count ?? 0} tagihan aktif
                </p>
              </div>
            </section>
          )}

          {/* Form Pembuatan Tagihan Pelanggan (Satu Kali & Rutin) */}
          {formOpen && canCreateEdit && (
            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              data-testid="invoice-create-form"
              className="pond-card space-y-3 border-[#0A6EBD]/30 p-3 lg:p-5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2">
                <div>
                  <h2 className="pond-h2 text-[#063A5E]">Buat Kuitansi Baru</h2>
                  <p className="pond-meta text-[#5B7A8C]">
                    Otomatis membuat member baru, memotong/membuat aset gudang, &amp; mencatat ke laporan keuangan SAK.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="inline-flex min-h-[38px] items-center rounded-[10px] border border-[var(--border)] px-3 text-[12px] font-bold text-[#063A5E]"
                >
                  Tutup
                </button>
              </div>

              {/* Langkah 1: Pelanggan & Jenis Penagihan */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Nama Pelanggan / Member *
                  </label>
                  <SmartCustomerNameInput
                    testId="invoice-customer-name"
                    value={customerName}
                    customerPublicId={customerPublicId}
                    onChange={handleCustomerPick}
                    placeholder="Pilih member atau ketik nama pelanggan baru"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                  {customerName.trim().length >= 2 && !customerPublicId && (
                    <p className="mt-1 text-[11px] font-bold text-[#0A6EBD]">
                      Pelanggan baru akan otomatis didaftarkan sebagai Member di outlet Anda.
                    </p>
                  )}
                </div>

                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    No. WhatsApp Pelanggan (Opsional, untuk Kirim WA)
                  </label>
                  <input
                    type="tel"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label className="pond-meta block font-bold text-[#0B2A3F]">
                    Alamat Pelanggan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Alamat pelanggan (jika member baru)"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                  <GpsAddressCaptureButton
                    value={customerAddress}
                    onChange={(nextAddr) => setCustomerAddress(nextAddr)}
                    label="Ambil Alamat GPS"
                  />
                </div>
              </div>

              {/* Pilihan Satu Kali vs Rutin */}
              <div className="rounded-[14px] border border-[var(--border)] bg-[#EFF8FD] p-3">
                <p className="pond-meta mb-2 font-bold text-[#063A5E]">Jenis Penagihan</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingMode('one_time')}
                    className={`min-h-[44px] rounded-[12px] border px-3 text-[13px] font-extrabold transition ${
                      billingMode === 'one_time'
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                    }`}
                  >
                    Satu Kali
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingMode('recurring')}
                    data-testid="invoice-mode-recurring-btn"
                    className={`min-h-[44px] rounded-[12px] border px-3 text-[13px] font-extrabold transition ${
                      billingMode === 'recurring'
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                    }`}
                  >
                    Rutin (Otomatis)
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                      Tanggal Tagihan
                    </label>
                    <input
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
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

                  {billingMode === 'recurring' && (
                    <div>
                      <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                        Jadwal Rutin
                      </label>
                      <select
                        value={recurringFrequency}
                        onChange={(e) =>
                          setRecurringFrequency(e.target.value as RecurringFrequency)
                        }
                        className="pond-input min-h-[44px] w-full px-3"
                      >
                        <option value="weekly">Mingguan (7 Hari)</option>
                        <option value="monthly">Bulanan</option>
                        <option value="quarterly">3 Bulanan</option>
                        <option value="semi_annual">6 Bulanan</option>
                        <option value="annual">Tahunan</option>
                        <option value="custom">Kustom (Setiap X Hari)</option>
                      </select>
                    </div>
                  )}
                </div>

                {billingMode === 'recurring' && recurringFrequency === 'custom' && (
                  <div className="mt-2 max-w-[220px]">
                    <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                      Ulangi Setiap Berapa Hari?
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={recurringIntervalDays}
                      onChange={(e) => setRecurringIntervalDays(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                )}
              </div>

              {/* Rincian Item Barang / Jasa */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="pond-h2 text-[#063A5E]">Rincian Barang &amp; Jasa</h3>
                  <button
                    type="button"
                    onClick={() => setDraftItems((prev) => [...prev, createEmptyItemRow()])}
                    className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
                  >
                    + Tambah Baris Item
                  </button>
                </div>

                {draftItems.map((row, idx) => (
                  <div
                    key={row.rowKey}
                    className="rounded-[14px] border border-[var(--border)] bg-[#EFF8FD]/60 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] font-extrabold text-[#063A5E]">
                        Item #{idx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['goods', 'service', 'other'] as InvoiceItemType[]).map((kind) => (
                          <button
                            key={kind}
                            type="button"
                            onClick={() =>
                              updateDraftRow(row.rowKey, {
                                itemType: kind,
                                koiItemPublicId: kind === 'goods' ? row.koiItemPublicId : null,
                                stockBadge:
                                  kind === 'goods'
                                    ? row.stockBadge
                                    : 'Tagihan jasa / layanan (tanpa potong stok fisik)',
                              })
                            }
                            className={`min-h-[34px] rounded-full border px-3 text-[11px] font-bold ${
                              row.itemType === kind
                                ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                                : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                            }`}
                          >
                            {kind === 'goods' ? 'Barang (Gudang)' : kind === 'service' ? 'Jasa' : 'Lainnya'}
                          </button>
                        ))}
                        {draftItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems((prev) =>
                                prev.filter((item) => item.rowKey !== row.rowKey),
                              )
                            }
                            className="min-h-[34px] rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-2.5 text-[11px] font-bold text-[#DC2626]"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                          Nama Item / Jasa * (ketik min. 2 huruf)
                        </label>
                        <SmartItemNameInput
                          value={row.itemName}
                          suggestions={itemSuggestions}
                          enableStockDetection={row.itemType === 'goods'}
                          stockContextLabel="tagihan"
                          activeStockBadge={row.stockBadge}
                          onClearStockLink={() =>
                            updateDraftRow(row.rowKey, {
                              koiItemPublicId: null,
                              stockBadge: null,
                            })
                          }
                          onSelectStockAction={(choice) =>
                            handleItemStockChoice(row.rowKey, choice)
                          }
                          onChange={(val) =>
                            updateDraftRow(row.rowKey, {
                              itemName: val,
                              koiItemPublicId: null,
                              stockBadge:
                                row.itemType !== 'goods'
                                  ? 'Tagihan jasa / layanan (tanpa potong stok fisik)'
                                  : val.trim().length >= 2
                                    ? 'Bila belum ada di gudang, otomatis jadi aset gudang baru'
                                    : null,
                            })
                          }
                          placeholder="Ketik nama pakan, koi, pompa, atau jasa"
                          className="pond-input min-h-[44px] w-full px-3"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:col-span-3">
                        <div>
                          <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                            Jumlah
                          </label>
                          <input
                            type="number"
                            min={1}
                            step="any"
                            value={row.qtyInput}
                            onChange={(e) => updateDraftRow(row.rowKey, { qtyInput: e.target.value })}
                            className="pond-input min-h-[44px] w-full px-2.5 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                            Satuan
                          </label>
                          <input
                            type="text"
                            value={row.unit}
                            onChange={(e) => updateDraftRow(row.rowKey, { unit: e.target.value })}
                            placeholder="unit / ekor / bulan"
                            className="pond-input min-h-[44px] w-full px-2.5"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                          Harga Satuan (Rp) *
                        </label>
                        <RupiahInput
                          value={row.unitPriceInput}
                          onChange={(val) =>
                            updateDraftRow(row.rowKey, { unitPriceInput: val })
                          }
                          className="pond-input min-h-[44px] w-full px-3 font-extrabold text-[#063A5E]"
                        />
                      </div>
                    </div>

                    {canViewCost && row.itemType === 'goods' && !row.koiItemPublicId && (
                      <div className="mt-2 max-w-[260px]">
                        <label className="pond-meta mb-0.5 block font-bold text-[#5B7A8C]">
                          Harga Modal / Nilai Aset Satuan (Opsional, Rp)
                        </label>
                        <RupiahInput
                          value={row.unitCostInput}
                          onChange={(val) =>
                            updateDraftRow(row.rowKey, { unitCostInput: val })
                          }
                          className="pond-input min-h-[40px] w-full px-2.5"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Pembayaran Awal / DP & Catatan Suara */}
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-soft)] pt-3 sm:grid-cols-3">
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Pembayaran Awal / DP (Rp, Opsional)
                  </label>
                  <RupiahInput
                    value={initialPaidInput}
                    onChange={setInitialPaidInput}
                    className="pond-input min-h-[44px] w-full px-3 font-bold"
                  />
                </div>

                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Metode Terima Pembayaran
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
                    className="pond-input min-h-[44px] w-full px-3"
                  >
                    <option value="transfer">Transfer Bank</option>
                    <option value="cash">Tunai / Kas</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>

                {paymentMethod === 'transfer' && (bootstrap?.payment_accounts.length || 0) > 0 && (
                  <div>
                    <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                      Rekening Tujuan
                    </label>
                    <select
                      value={paymentAccountId}
                      onChange={(e) => setPaymentAccountId(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3"
                    >
                      {bootstrap?.payment_accounts.map((acc) => (
                        <option key={acc.public_id} value={acc.public_id}>
                          {acc.bank_name} · {acc.account_number}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-col gap-1.5 sm:col-span-3">
                  <label className="pond-meta block font-bold text-[#0B2A3F]">
                    Catatan Tagihan (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Misal: Keterangan kirim, nomor rekening transfer, atau kesepakatan pelanggan"
                    className="pond-input w-full p-2.5"
                  />
                  <VoiceMicButton
                    value={notes}
                    onChange={setNotes}
                    label="Dikte Catatan Tagihan"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-4 py-3">
                <div>
                  <p className="pond-meta font-bold text-[#5B7A8C]">Total Tagihan</p>
                  <p className="text-[20px] font-extrabold text-[#063A5E] tabular-nums">
                    {formatRupiah(draftTotalAmount)}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="invoice-submit-btn"
                  className="pond-btn-primary min-h-[44px] px-6 text-[13.5px] font-extrabold disabled:opacity-55"
                >
                  {submitting ? 'Menyimpan Tagihan...' : 'Simpan & Terbitkan Tagihan'}
                </button>
              </div>
            </form>
          )}

          {/* Filter Daftar Riwayat Tagihan */}
          <section className="pond-card flex flex-col gap-2 p-3 lg:flex-row lg:items-center lg:justify-between">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pelanggan atau nomor tagihan..."
              className="pond-input min-h-[44px] flex-1 px-3"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { val: '', label: 'Semua Status' },
                  { val: 'unpaid', label: 'Belum Lunas' },
                  { val: 'partial', label: 'Cicilan/DP' },
                  { val: 'paid', label: 'Lunas' },
                ] as Array<{ val: InvoiceStatus | ''; label: string }>
              ).map((opt) => (
                <button
                  key={opt.val || 'all'}
                  type="button"
                  onClick={() => setStatusFilter(opt.val)}
                  className={`min-h-[40px] rounded-full border px-3 text-[11.5px] font-bold ${
                    statusFilter === opt.val
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value as BillingMode | '')}
                className="pond-input min-h-[40px] px-2.5 text-[11.5px] font-bold"
              >
                <option value="">Semua Jenis</option>
                <option value="one_time">Satu Kali</option>
                <option value="recurring">Rutin</option>
              </select>
            </div>
          </section>

          {/* Daftar Riwayat Tagihan: Accordion per Hari -> Accordion per Item Tagihan */}
          {loading ? (
            <CardLoadingSkeleton variant="list" rows={4} label="Memuat riwayat tagihan..." />
          ) : groupedByDay.length === 0 ? (
            <div className="pond-card p-6 text-center">
              <p className="text-[14px] font-bold text-[#063A5E]">
                Belum ada kuitansi / tagihan pelanggan yang cocok.
              </p>
              <p className="mt-1 text-[12px] text-[#5B7A8C]">
                Tekan tombol &ldquo;+ Buat Kuitansi Baru&rdquo; untuk membuat kuitansi pertama.
              </p>
            </div>
          ) : (
            <section aria-label="Riwayat Tagihan Per Hari" className="flex flex-col gap-2">
              {groupedByDay.map((dayGroup) => {
                const dayOpen = Boolean(openDays[dayGroup.dateKey])
                return (
                  <div
                    key={dayGroup.dateKey}
                    className="pond-card overflow-hidden border-[#D6EBF7]"
                  >
                    <button
                      type="button"
                      aria-expanded={dayOpen}
                      onClick={() =>
                        setOpenDays((prev) => ({
                          ...prev,
                          [dayGroup.dateKey]: !prev[dayGroup.dateKey],
                        }))
                      }
                      className="flex min-h-[48px] w-full items-center justify-between gap-2 bg-[#EFF8FD] px-3.5 py-2.5 text-left transition hover:bg-[#D9F0FB]/60"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-extrabold text-[#063A5E]">
                          {dayGroup.label}
                        </p>
                        <p className="text-[11px] font-semibold text-[#5B7A8C]">
                          {dayGroup.items.length} Tagihan &bull; Total {formatRupiah(dayGroup.totalAmount)}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
                        {dayOpen ? 'Tutup ▲' : 'Lihat ▼'}
                      </span>
                    </button>

                    {dayOpen && (
                      <div className="divide-y divide-[#EAF4FA] bg-white p-2">
                        {dayGroup.items.map((inv) => {
                          const invOpen = Boolean(openInvoiceIds[inv.public_id])
                          const badge = invoiceStatusMeta(inv.status)
                          const isPaid = inv.status === 'paid' || Number(inv.remaining_amount) <= 0

                          return (
                            <div
                              key={inv.public_id}
                              className="my-1.5 overflow-hidden rounded-[12px] border border-[#D6EBF7] bg-white"
                            >
                              {/* Accordion Item Tagihan: Judul/Ringkasan Singkat Saja Saat Tertutup */}
                              <button
                                type="button"
                                aria-expanded={invOpen}
                                onClick={() =>
                                  setOpenInvoiceIds((prev) => ({
                                    ...prev,
                                    [inv.public_id]: !prev[inv.public_id],
                                  }))
                                }
                                className="flex min-h-[46px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#EFF8FD]/60"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[12.5px] font-extrabold text-[#063A5E]">
                                    {inv.invoice_no} &bull; {inv.customer_name} &bull;{' '}
                                    {formatRupiah(inv.total_amount)}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </button>

                              {invOpen && (
                                <div className="space-y-2.5 border-t border-[#EAF4FA] bg-[#EFF8FD]/40 p-3 text-[12px]">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="space-y-0.5 text-[#355E78]">
                                      <p>
                                        Sudah Dibayar:{' '}
                                        <strong className="text-[#0A6EBD]">
                                          {formatRupiah(inv.paid_amount)}
                                        </strong>{' '}
                                        &bull; Sisa:{' '}
                                        <strong className={isPaid ? 'text-[#063A5E]' : 'text-[#DC2626]'}>
                                          {formatRupiah(inv.remaining_amount)}
                                        </strong>
                                      </p>
                                      <p>
                                        Jenis:{' '}
                                        <strong>
                                          {inv.billing_mode === 'recurring' && inv.recurring_frequency
                                            ? `Rutin (${RECURRING_FREQUENCY_LABELS[inv.recurring_frequency] || inv.recurring_frequency})`
                                            : 'Satu Kali'}
                                        </strong>
                                        {inv.next_run_date ? ` • Berikutnya: ${inv.next_run_date}` : ''}
                                        {inv.due_date ? ` • Jatuh Tempo: ${inv.due_date}` : ''}
                                      </p>
                                    </div>
                                  </div>

                                  <ul className="space-y-1 rounded-[10px] border border-[#D6EBF7] bg-white p-2">
                                    {inv.items.map((it) => (
                                      <li
                                        key={it.id}
                                        className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                                      >
                                        <span className="font-semibold text-[#0B2A3F]">
                                          {it.item_name} ({Number(it.qty)} {it.unit})
                                        </span>
                                        <span className="font-extrabold text-[#063A5E] tabular-nums">
                                          {formatRupiah(it.subtotal)}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>

                                  {inv.notes && (
                                    <p className="rounded-[10px] bg-white px-2.5 py-1.5 text-[11.5px] text-[#355E78]">
                                      Catatan: {inv.notes}
                                    </p>
                                  )}

                                  {/* Tombol Aksi Ramah Jempol (min-h-[44px]) */}
                                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <button
                                      type="button"
                                      onClick={() => setPrintState({ invoice: inv, mode: 'a4' })}
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#E6F4FB]"
                                    >
                                      Cetak A4
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleThermalButton(inv)}
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#E6F4FB]"
                                    >
                                      Printer Thermal
                                    </button>
                                    <a
                                      href={buildInvoiceWhatsappUrl(inv, vendorName, vendorWhatsapp)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#E6F4FB] px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
                                    >
                                      Kirim WA
                                    </a>
                                    {canCreateEdit && !isPaid ? (
                                      <button
                                        type="button"
                                        onClick={() => openPayModal(inv)}
                                        className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-3 text-[12px] font-extrabold"
                                      >
                                        Bayar / Lunasi
                                      </button>
                                    ) : (
                                      <span className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#D9F0FB] px-3 text-[12px] font-extrabold text-[#063A5E]">
                                        Selesai
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )}

          {/* Modal / Preview Cetak Invoice A4 & Thermal */}
          <InvoiceA4PrintModal
            open={Boolean(printState)}
            mode={printState?.mode || 'a4'}
            invoice={printState?.invoice || null}
            settings={bootstrap?.settings || null}
            fallbackFarmName={user?.tenant?.name || 'Niatra Farm'}
            onModeChange={(nextMode) =>
              setPrintState((prev) => (prev ? { ...prev, mode: nextMode } : null))
            }
            onThermalNotice={(msg) => setNoticeMsg(msg)}
            onClose={() => setPrintState(null)}
          />

          {/* BottomSheet Pembayaran / Pelunasan Tagihan */}
          <BottomSheetModal
            open={Boolean(payTarget)}
            onClose={() => setPayTarget(null)}
            title={payTarget ? `Bayar Tagihan ${payTarget.invoice_no}` : 'Bayar Tagihan'}
          >
            {payTarget && (
              <form onSubmit={(e) => void handleConfirmPayment(e)} className="space-y-3">
                <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3 text-[12px]">
                  <p className="font-extrabold text-[#063A5E]">{payTarget.customer_name}</p>
                  <p className="mt-0.5 text-[#355E78]">
                    Total: {formatRupiah(payTarget.total_amount)} &bull; Sisa Belum Lunas:{' '}
                    <strong className="text-[#DC2626]">
                      {formatRupiah(payTarget.remaining_amount)}
                    </strong>
                  </p>
                </div>

                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Nominal Dibayar (Rp) *
                  </label>
                  <RupiahInput
                    value={payAmountInput}
                    onChange={setPayAmountInput}
                    className="pond-input min-h-[44px] w-full px-3 text-[15px] font-extrabold text-[#063A5E]"
                  />
                </div>

                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    Metode Pembayaran
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as InvoicePaymentMethod)}
                    className="pond-input min-h-[44px] w-full px-3"
                  >
                    <option value="transfer">Transfer Bank</option>
                    <option value="cash">Tunai / Kas</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>

                {payMethod === 'transfer' && (bootstrap?.payment_accounts.length || 0) > 0 && (
                  <div>
                    <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                      Rekening Penerima
                    </label>
                    <select
                      value={payAccountId}
                      onChange={(e) => setPayAccountId(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3"
                    >
                      {bootstrap?.payment_accounts.map((acc) => (
                        <option key={acc.public_id} value={acc.public_id}>
                          {acc.bank_name} · {acc.account_number}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label className="pond-meta block font-bold text-[#0B2A3F]">
                    Catatan Pembayaran (Opsional)
                  </label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Contoh: Transfer pelunasan via BCA"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                  <VoiceMicButton
                    value={payNotes}
                    onChange={setPayNotes}
                    label="Dikte Catatan Bayar"
                  />
                </div>

                <button
                  type="submit"
                  disabled={paying}
                  data-testid="invoice-confirm-pay-btn"
                  className="pond-btn-primary min-h-[44px] w-full px-4 text-[13.5px] font-extrabold disabled:opacity-55"
                >
                  {paying ? 'Menyimpan Pembayaran...' : 'Konfirmasi Pembayaran'}
                </button>
              </form>
            )}
          </BottomSheetModal>
        </div>
      )}
    </AppShell>
  )
}
export default CustomerInvoicesPage
