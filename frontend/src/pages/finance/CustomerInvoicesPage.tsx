import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { BottomSheetModal } from '../../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import { PaymentChannelInfoBox } from '../../components/PaymentChannelInfoBox'
import { RupiahInput } from '../../components/RupiahInput'
import { SmartCustomerNameInput } from '../../components/SmartCustomerNameInput'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { GroupedInvoiceListSection } from '../../components/invoices/GroupedInvoiceListSection'
import {
  InvoiceA4PrintModal,
  type InvoicePrintMode,
} from '../../components/invoices/InvoiceA4PrintModal'
import {
  PriceEstimatePrintModal,
  type EstimatePrintMode,
} from '../../components/invoices/PriceEstimatePrintModal'
import {
  InvoiceItemsEditor,
  createEmptyInvoiceDraftRow,
  type InvoiceDraftItemRow,
} from '../../components/invoices/InvoiceItemsEditor'
import { InvoiceEditModal } from '../../components/invoices/InvoiceEditModal'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import {
  INVOICE_PAYMENT_METHOD_LABELS,
  RECURRING_FREQUENCY_LABELS,
  buildInvoiceThermalReceiptPayload,
  buildInvoiceWhatsappUrl,
  createCustomerInvoice,
  createPriceEstimate,
  deletePriceEstimate,
  formatInvoicePaymentMethodLabel,
  getCustomerInvoiceDetail,
  getCustomerInvoiceSummary,
  getCustomerInvoices,
  getPriceEstimates,
  importCustomerInvoicesFile,
  invoiceStatusMeta,
  isCustomerInvoiceEditable,
  markPriceEstimateConverted,
  payCustomerInvoice,
  processDueRecurringInvoices,
  type BillingMode,
  type CustomerInvoiceDto,
  type CustomerInvoiceImportResultDto,
  type CustomerInvoiceSummaryDto,
  type InvoicePaymentMethod,
  type InvoicePaymentShareInfo,
  type InvoiceStatus,
  type PriceEstimateDto,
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
import { formatTanggalId } from '../../utils/dateId'
import { formatCompactItemsSummary, formatRupiah } from '../../utils/formatters'
import {
  extractInvoiceDateParts,
  isRecurringCustomerInvoice,
  type InvoiceMainCategory,
  type InvoiceTimeViewMode,
} from '../../utils/invoiceGrouping'

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function CustomerInvoicesPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()

  const hasProposalAddon = hasAddon('proposal')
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
  const [modeFilter, setModeFilter] = useState<BillingMode | ''>(() => {
    const mode = searchParams.get('mode')
    return mode === 'recurring' || mode === 'one_time' ? mode : ''
  })
  const [searchQuery, setSearchQuery] = useState('')

  // Pengelompokan otomatis (Berulang vs Sekali Bayar), hierarki Tanggal/Bulan/Tahun, & paginasi 10/halaman
  const [timeViewMode, setTimeViewMode] = useState<InvoiceTimeViewMode>('date')
  const [openMainSections, setOpenMainSections] = useState<Record<InvoiceMainCategory, boolean>>({
    recurring: true,
    one_time: true,
  })
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const [groupPages, setGroupPages] = useState<Record<string, number>>({})
  const [openInvoiceIds, setOpenInvoiceIds] = useState<Record<string, boolean>>({})

  // Form Buat Tagihan vs Perkiraan Harga (Penawaran / Non-SAK)
  const [docMode, setDocMode] = useState<'invoice' | 'estimate'>(() =>
    searchParams.get('estimate') === '1' ? 'estimate' : 'invoice',
  )
  const [formOpen, setFormOpen] = useState(
    () => searchParams.get('new') === '1' || searchParams.get('estimate') === '1',
  )
  const [estimates, setEstimates] = useState<PriceEstimateDto[]>([])
  const [estimatesAccordionOpen, setEstimatesAccordionOpen] = useState(false)
  const [convertingEstimate, setConvertingEstimate] = useState<PriceEstimateDto | null>(null)
  const [estimatePrintState, setEstimatePrintState] = useState<{
    estimate: PriceEstimateDto
    mode: EstimatePrintMode
  } | null>(null)
  const [deletingEstimateId, setDeletingEstimateId] = useState<string | null>(null)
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
    createEmptyInvoiceDraftRow(),
  ])
  const [initialPaidInput, setInitialPaidInput] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('cash')
  const [paymentMethodLabel, setPaymentMethodLabel] = useState('')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [createProofUrl, setCreateProofUrl] = useState<string | null>(null)
  const [createProofBusy, setCreateProofBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Impor Tagihan langsung dari halaman web (CSV / XLSX / JSON)
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDryRun, setImportDryRun] = useState(false)
  const [importDefaultMode, setImportDefaultMode] = useState<BillingMode>('recurring')
  const [importDefaultDate, setImportDefaultDate] = useState(getTodayIso)
  const [importing, setImporting] = useState(false)
  const [importSummary, setImportSummary] = useState<CustomerInvoiceImportResultDto | null>(null)

  // Print & Payment Modals
  const [printState, setPrintState] = useState<{
    invoice: CustomerInvoiceDto
    mode: InvoicePrintMode
  } | null>(null)
  const [payTarget, setPayTarget] = useState<CustomerInvoiceDto | null>(null)
  const [editTarget, setEditTarget] = useState<CustomerInvoiceDto | null>(null)
  const [payAmountInput, setPayAmountInput] = useState('0')
  const [payMethod, setPayMethod] = useState<InvoicePaymentMethod>('cash')
  const [payMethodLabel, setPayMethodLabel] = useState('')
  const [payAccountId, setPayAccountId] = useState('')
  const [payNotes, setPayNotes] = useState('')
  const [payProofUrl, setPayProofUrl] = useState<string | null>(null)
  const [payProofBusy, setPayProofBusy] = useState(false)
  const [paying, setPaying] = useState(false)

  const recurringTriggeredRef = useRef(false)
  const handledPayIdRef = useRef<string | null>(null)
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
        const [listRes, sumRes, bootRes, estRes] = await Promise.all([
          getCustomerInvoices({
            status: statusFilter,
            billing_mode: modeFilter,
            q: searchQuery.trim() || undefined,
            limit: 500,
          }),
          getCustomerInvoiceSummary(),
          getPosBootstrap().catch(() => null),
          getPriceEstimates({
            q: searchQuery.trim() || undefined,
            limit: 100,
          }).catch(() => ({ items: [], total_count: 0 })),
        ])
        let allItems = [...listRes.items]
        while (listRes.total_count > allItems.length && allItems.length < 2000) {
          const nextPage = await getCustomerInvoices({
            status: statusFilter,
            billing_mode: modeFilter,
            q: searchQuery.trim() || undefined,
            limit: 500,
            offset: allItems.length,
          })
          if (!nextPage.items || nextPage.items.length === 0) break
          allItems = [...allItems, ...nextPage.items]
        }
        setInvoices(allItems)
        setGroupPages({})
        setSummary(sumRes)
        setEstimates(estRes.items || [])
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

  // Tangani deep-link ?pay=<public_id> dari tombol "Terima Bayar" cepat di Dashboard
  useEffect(() => {
    if (!canView) return
    const payId = (searchParams.get('pay') || '').trim()
    if (!payId || handledPayIdRef.current === payId) return

    const stateInv = (
      location.state as { quickPayInvoice?: CustomerInvoiceDto } | null
    )?.quickPayInvoice
    const matchedInList = invoices.find((it) => it.public_id === payId)
    const fastCandidate =
      stateInv && stateInv.public_id === payId ? stateInv : matchedInList || null

    if (!fastCandidate && loading) {
      return
    }

    let cancelled = false
    const applyDeepLinkTarget = (inv: CustomerInvoiceDto) => {
      if (cancelled) return
      handledPayIdRef.current = payId
      const cat: InvoiceMainCategory = isRecurringCustomerInvoice(inv) ? 'recurring' : 'one_time'
      const parts = extractInvoiceDateParts(inv)
      setOpenMainSections((prev) => ({ ...prev, [cat]: true }))
      setOpenGroups((prev) => ({
        ...prev,
        [`${cat}:by-date:date:${parts.dateKey}`]: true,
        [`${cat}:by-month:month:${parts.monthKey}`]: true,
        [`${cat}:by-year:year:${parts.yearKey}`]: true,
        [`${cat}:by-year:month:${parts.monthKey}`]: true,
        [`${cat}:ym-${parts.monthKey}:date:${parts.dateKey}`]: true,
      }))
      setOpenInvoiceIds((prev) => ({ ...prev, [inv.public_id]: true }))
      if (canCreateEdit && inv.status !== 'paid' && Number(inv.remaining_amount) > 0) {
        setPayTarget(inv)
        setPayAmountInput(String(Math.round(Number(inv.remaining_amount) || 0)))
        setPayMethod('cash')
        setPayMethodLabel('')
        setPayNotes('')
      } else if (inv.status === 'paid' || Number(inv.remaining_amount) <= 0) {
        setNoticeMsg(`Kuitansi ${inv.invoice_no} (${inv.customer_name}) sudah berstatus Lunas.`)
      }
      const next = new URLSearchParams(searchParams)
      next.delete('pay')
      setSearchParams(next, { replace: true })
    }

    if (fastCandidate) {
      applyDeepLinkTarget(fastCandidate)
      return () => {
        cancelled = true
      }
    }

    void getCustomerInvoiceDetail(payId)
      .then((inv) => {
        applyDeepLinkTarget(inv)
      })
      .catch((err) => {
        if (cancelled) return
        handledPayIdRef.current = payId
        setErrorMsg(
          err instanceof Error ? err.message : 'Kuitansi yang dipilih tidak ditemukan.',
        )
        const next = new URLSearchParams(searchParams)
        next.delete('pay')
        setSearchParams(next, { replace: true })
      })

    return () => {
      cancelled = true
    }
  }, [
    canCreateEdit,
    canView,
    invoices,
    loading,
    location.state,
    searchParams,
    setSearchParams,
  ])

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

  const draftTotalAmount = useMemo(() => {
    return draftItems.reduce((acc, row) => {
      const qty = Math.max(0, Number(row.qtyInput) || 0)
      const price = Math.max(0, Number(row.unitPriceInput) || 0)
      return acc + qty * price
    }, 0)
  }, [draftItems])

  async function submitInvoiceDraft(openReceivePaymentAfterCreate: boolean) {
    if (!canCreateEdit || submitting) return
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
      setErrorMsg(
        docMode === 'estimate'
          ? 'Total perkiraan harga harus lebih besar dari Rp 0.'
          : 'Total nominal tagihan harus lebih besar dari Rp 0.',
      )
      return
    }

    if (docMode === 'estimate') {
      setSubmitting(true)
      try {
        const createdEst = await createPriceEstimate({
          recipient_name: customerName.trim() || null,
          recipient_whatsapp: customerWhatsapp.trim() || null,
          estimate_date: invoiceDate || null,
          valid_until: dueDate || null,
          notes: notes.trim() || null,
          items: validItems.map((it) => ({
            item_name: it.itemName.trim(),
            item_notes: it.itemNotes.trim() || null,
            item_type: it.itemType,
            qty: String(Math.max(0.01, Number(it.qtyInput) || 1)),
            unit: it.unit.trim() || 'unit',
            unit_price: String(Math.max(0, Number(it.unitPriceInput) || 0)),
          })),
        })
        setNoticeMsg(
          `Perkiraan Harga ${createdEst.estimate_no} berhasil dibuat (bukan transaksi / tidak masuk laporan keuangan).`,
        )
        setCustomerName('')
        setCustomerPublicId(null)
        setCustomerWhatsapp('')
        setCustomerAddress('')
        setDueDate('')
        setDraftItems([createEmptyInvoiceDraftRow()])
        setNotes('')
        setFormOpen(false)
        setEstimatesAccordionOpen(true)
        setEstimatePrintState({ estimate: createdEst, mode: 'a4' })
        await loadData(true)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat dokumen Perkiraan Harga.')
      } finally {
        setSubmitting(false)
      }
      return
    }

    if (
      !customerPublicId &&
      customerName.trim().length < 2 &&
      customerWhatsapp.trim().length < 6
    ) {
      setErrorMsg('Isi nama pelanggan (minimal 2 huruf) atau nomor WhatsApp sebelum menyimpan tagihan.')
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
        payment_method_label:
          paymentMethod === 'other' || paymentMethod === 'payment_gateway'
            ? paymentMethodLabel.trim() || null
            : null,
        payment_account_id: paymentMethod === 'transfer' ? paymentAccountId || null : null,
        notes: notes.trim() || null,
        attachment_url:
          paymentMethod === 'qris' || paymentMethod === 'transfer' ? createProofUrl : null,
        client_request_id: generateClientRequestId(),
        items: validItems.map((it) => ({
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

      if (convertingEstimate) {
        await markPriceEstimateConverted(
          convertingEstimate.public_id,
          created.public_id,
          created.invoice_no,
        ).catch(() => null)
        setConvertingEstimate(null)
      }

      const extraMemberMsg = created.auto_created_customer
        ? ` Pelanggan "${created.customer_name}" otomatis didaftarkan sebagai Member baru.`
        : ''
      const willOpenPay =
        openReceivePaymentAfterCreate &&
        created.status !== 'paid' &&
        Number(created.remaining_amount) > 0

      if (openReceivePaymentAfterCreate && !willOpenPay) {
        setNoticeMsg(
          `Kuitansi ${created.invoice_no} berhasil dibuat & sudah berstatus Lunas!${extraMemberMsg}`,
        )
      } else if (willOpenPay) {
        setNoticeMsg(
          `Kuitansi ${created.invoice_no} disimpan. Silakan terima pembayaran di bawah.${extraMemberMsg}`,
        )
      } else {
        setNoticeMsg(
          `Kuitansi ${created.invoice_no} berhasil dibuat & tersambung ke laporan keuangan!${extraMemberMsg}`,
        )
      }

      // Reset form & refresh daftar
      setCustomerName('')
      setCustomerPublicId(null)
      setCustomerWhatsapp('')
      setCustomerAddress('')
      setBillingMode('one_time')
      setDueDate('')
      setDraftItems([createEmptyInvoiceDraftRow()])
      setInitialPaidInput('0')
      setPaymentMethod('cash')
      setPaymentMethodLabel('')
      setNotes('')
      setCreateProofUrl(null)
      setFormOpen(false)

      // Buka otomatis kelompok & accordion tanggal/bulan/tahun tagihan baru
      const createdCat: InvoiceMainCategory = isRecurringCustomerInvoice(created)
        ? 'recurring'
        : 'one_time'
      const createdParts = extractInvoiceDateParts(created)
      setOpenMainSections((prev) => ({ ...prev, [createdCat]: true }))
      setOpenGroups((prev) => ({
        ...prev,
        [`${createdCat}:by-date:date:${createdParts.dateKey}`]: true,
        [`${createdCat}:by-month:month:${createdParts.monthKey}`]: true,
        [`${createdCat}:by-year:year:${createdParts.yearKey}`]: true,
        [`${createdCat}:by-year:month:${createdParts.monthKey}`]: true,
        [`${createdCat}:ym-${createdParts.monthKey}:date:${createdParts.dateKey}`]: true,
      }))
      setOpenInvoiceIds((prev) => ({ ...prev, [created.public_id]: true }))

      if (created.auto_created_customer || readCachedCustomerSuggestions().length === 0) {
        void refreshCustomerSuggestionsCache()
      }
      await loadData(true)

      if (willOpenPay) {
        openPayModal(created)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan tagihan pelanggan.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleCreateSubmit(e: FormEvent) {
    e.preventDefault()
    void submitInvoiceDraft(false)
  }

  function handleConvertEstimateToInvoice(est: PriceEstimateDto) {
    setEstimatePrintState(null)
    setConvertingEstimate(est)
    setDocMode('invoice')
    setCustomerName((est.recipient_name || '').trim())
    setCustomerPublicId(null)
    setCustomerWhatsapp((est.recipient_whatsapp || '').trim())
    setBillingMode('one_time')
    setInvoiceDate(getTodayIso())
    setDueDate(est.valid_until || '')
    setNotes((est.notes || '').trim())
    setInitialPaidInput('0')
    setDraftItems(
      est.items.length > 0
        ? est.items.map((it) => ({
            ...createEmptyInvoiceDraftRow(),
            itemName: it.item_name,
            itemNotes: it.item_notes || '',
            itemType: it.item_type,
            qtyInput: String(Number(it.qty) || 1),
            unit: it.unit || 'unit',
            unitPriceInput: String(Number(it.unit_price) || 0),
          }))
        : [createEmptyInvoiceDraftRow()],
    )
    setFormOpen(true)
    setImportOpen(false)
    setNoticeMsg(
      `Melanjutkan Perkiraan Harga ${est.estimate_no} menjadi Kuitansi Resmi. Periksa nama pelanggan lalu simpan.`,
    )
  }

  async function handleDeleteEstimate(est: PriceEstimateDto) {
    if (deletingEstimateId) return
    setDeletingEstimateId(est.public_id)
    setErrorMsg('')
    try {
      await deletePriceEstimate(est.public_id)
      setNoticeMsg(`Perkiraan Harga ${est.estimate_no} telah dihapus.`)
      await loadData(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus Perkiraan Harga.')
    } finally {
      setDeletingEstimateId(null)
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
    setPayMethod('cash')
    setPayMethodLabel('')
    setPayNotes('')
    setPayProofUrl(null)
  }

  async function handleConfirmPayment(e: FormEvent) {
    e.preventDefault()
    if (!payTarget) return
    const enteredAmount = Math.max(0, Number(payAmountInput) || 0)
    if (enteredAmount <= 0) {
      setErrorMsg('Masukkan nominal pembayaran lebih besar dari Rp 0.')
      return
    }
    setPaying(true)
    setErrorMsg('')
    try {
      const prevOverpaid = Number(payTarget.overpaid_amount || 0)
      const updated = await payCustomerInvoice(payTarget.public_id, {
        amount: String(enteredAmount),
        payment_method: payMethod,
        payment_method_label:
          payMethod === 'other' || payMethod === 'payment_gateway'
            ? payMethodLabel.trim() || null
            : null,
        payment_account_id: payMethod === 'transfer' ? payAccountId || null : null,
        notes: payNotes.trim() || null,
        attachment_url: payMethod === 'qris' || payMethod === 'transfer' ? payProofUrl : null,
      })
      const addedOverpaid = Math.max(
        0,
        (Number(updated.overpaid_amount || 0) - prevOverpaid),
      )
      const methodLabel = formatInvoicePaymentMethodLabel(
        payMethod,
        payMethod === 'other' || payMethod === 'payment_gateway'
          ? payMethodLabel.trim() || null
          : null,
      )
      if (addedOverpaid > 0) {
        setNoticeMsg(
          `Tagihan ${updated.invoice_no} LUNAS via ${methodLabel} & kelebihan ${formatRupiah(addedOverpaid)} dicatat sebagai Titipan / Saldo Lebih Pelanggan di SAK.`,
        )
      } else if (updated.status === 'paid') {
        setNoticeMsg(
          `Tagihan ${updated.invoice_no} LUNAS via ${methodLabel} & kas/bank laporan keuangan diperbarui.`,
        )
      } else {
        setNoticeMsg(
          `Pembayaran sebagian via ${methodLabel} untuk ${updated.invoice_no} tercatat. Sisa belum lunas: ${formatRupiah(updated.remaining_amount)}.`,
        )
      }
      setPayTarget(null)
      await loadData(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran tagihan.')
    } finally {
      setPaying(false)
    }
  }

  function buildInvoiceTemplateCsvText(): string {
    return [
      'nama_anggota,paket_item,nominal,mode,tanggal,keterangan',
      `PAK MUHAROM,Tagihan Bulanan,150000,bulanan,${importDefaultDate || getTodayIso()},Tagihan bulanan rutin`,
      `AAN SEMUT,Wifi 5Mb,100000,bulanan,${importDefaultDate || getTodayIso()},Paket layanan Wifi 5Mb`,
    ].join('\r\n')
  }

  function handleDownloadImportTemplate() {
    const csvBody = `\ufeff${buildInvoiceTemplateCsvText()}\r\n`
    const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'template_impor_tagihan_niatra.csv'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    setNoticeMsg('File contoh template_impor_tagihan_niatra.csv siap diisi.')
  }

  async function handleCopyImportTemplate() {
    const sample = buildInvoiceTemplateCsvText()
    try {
      await navigator.clipboard.writeText(sample)
      setNoticeMsg('Contoh kolom CSV tagihan disalin. Tinggal tempel di Excel/Notepad.')
    } catch {
      setErrorMsg('Gagal menyalin contoh teks. Silakan gunakan tombol Unduh Contoh CSV.')
    }
  }

  async function handleImportInvoicesSubmit(e: FormEvent) {
    e.preventDefault()
    if (!importFile) {
      setErrorMsg('Pilih file .csv, .xlsx (Excel), atau .json terlebih dahulu.')
      return
    }
    setImporting(true)
    setErrorMsg('')
    setNoticeMsg('')
    setImportSummary(null)
    try {
      const res = await importCustomerInvoicesFile(importFile, {
        dryRun: importDryRun,
        defaultBillingMode: importDefaultMode,
        defaultRecurringFrequency: 'monthly',
        defaultInvoiceDate: importDefaultDate || undefined,
      })
      setImportSummary(res)
      setNoticeMsg(res.message)
      if (!res.dry_run && res.imported_count > 0) {
        await loadData(true)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor file tagihan.')
    } finally {
      setImporting(false)
    }
  }

  const { recurringInvoices, oneTimeInvoices } = useMemo(() => {
    const recurring: CustomerInvoiceDto[] = []
    const oneTime: CustomerInvoiceDto[] = []
    for (const inv of invoices) {
      if (isRecurringCustomerInvoice(inv)) {
        recurring.push(inv)
      } else {
        oneTime.push(inv)
      }
    }
    return { recurringInvoices: recurring, oneTimeInvoices: oneTime }
  }, [invoices])

  const vendorName = bootstrap?.settings?.farm_name || user?.tenant?.name || 'Niatra Farm'
  const vendorWhatsapp = bootstrap?.settings?.store_whatsapp ?? null
  const invoicePaymentShareInfo = useMemo<InvoicePaymentShareInfo>(
    () => ({
      bankName: bootstrap?.settings.bank_name || user?.tenant?.bank_name || null,
      bankAccountNumber:
        bootstrap?.settings.bank_account_number || user?.tenant?.bank_account_number || null,
      bankAccountHolder:
        bootstrap?.settings.bank_account_holder || user?.tenant?.bank_account_holder || null,
      paymentAccounts: bootstrap?.payment_accounts || null,
      hasQris: Boolean(bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url),
      qrisImageUrl: bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null,
      paymentGateways:
        bootstrap?.active_payment_gateways || user?.tenant?.active_payment_gateways || null,
    }),
    [bootstrap, user],
  )

  return (
    <AppShell title="Buat Kuitansi" subtitle="Kuitansi & Tagihan Pelanggan">
      {!canView ? (
        <AccessGuardNotice
          title="Akses Kuitansi Terbatas"
          message="Peran Anda belum memiliki izin melihat daftar kuitansi & tagihan pelanggan."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-[8px] pb-[calc(28px+env(safe-area-inset-bottom,0px))] lg:gap-4 lg:pb-6">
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
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA] disabled:opacity-55"
                    >
                      {processingRecurring ? 'Memeriksa Rutin...' : 'Cek Tagihan Rutin'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDocMode('invoice')
                        setConvertingEstimate(null)
                        setFormOpen((prev) => !(prev && docMode === 'invoice'))
                        setImportOpen(false)
                      }}
                      data-testid="invoice-toggle-form-btn"
                      className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-4 text-[12.5px] font-extrabold"
                    >
                      {formOpen && docMode === 'invoice' ? 'Tutup Form' : '+ Buat Kuitansi Baru'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDocMode('estimate')
                        setConvertingEstimate(null)
                        setFormOpen((prev) => !(prev && docMode === 'estimate'))
                        setImportOpen(false)
                      }}
                      data-testid="invoice-toggle-estimate-btn"
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#E6F4FB] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
                    >
                      {formOpen && docMode === 'estimate'
                        ? 'Tutup Perkiraan'
                        : '+ Perkiraan Harga'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportOpen((prev) => !prev)
                        setFormOpen(false)
                      }}
                      data-testid="invoice-toggle-import-btn"
                      className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-3.5 text-[12px] font-extrabold"
                    >
                      {importOpen ? 'Tutup Impor' : 'Impor Tagihan (CSV/Excel)'}
                    </button>
                  </>
                )}
                {hasProposalAddon && (
                  <Link
                    to="/app/proposals"
                    data-testid="invoice-goto-proposals-link"
                    className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3.5 text-[12px] font-extrabold text-[#063A5E]"
                  >
                    Proposal / Penawaran
                  </Link>
                )}
                <Link
                  to="/app/customers"
                  className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3.5 text-[12px]"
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
              className="anim-panel-enter rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 py-2.5 text-[12.5px] font-bold text-[#063A5E]"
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
              className="anim-stagger-group grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3"
            >
              <div className="pond-card anim-stagger-item p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Tagihan Rutin Aktif</p>
                <p className="mt-1 text-[18px] font-extrabold text-[#0A6EBD] tabular-nums">
                  {summary?.active_recurring_count ?? 0} Jadwal
                </p>
                <p className="pond-meta text-[#5B7A8C]">Berjalan otomatis</p>
              </div>

              <div className="pond-card anim-stagger-item p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Jumlah Tagihan</p>
                <p className="mt-1 text-[18px] font-extrabold text-[#063A5E] tabular-nums">
                  {summary?.total_invoices_count ?? 0} Nota
                </p>
                <p className="pond-meta text-[#5B7A8C]">Semua periode</p>
              </div>

              <div className="pond-card anim-stagger-item p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Total Nominal</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary?.total_invoices_amount || '0')}
                </p>
                <p className="pond-meta text-[#5B7A8C]">Keseluruhan tagihan</p>
              </div>

              <div className="pond-card anim-stagger-item border-[#0A6EBD]/25 bg-[#EFF8FD] p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#0A6EBD]">Sudah Lunas (Selesai)</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary?.paid_invoices_amount || '0')}
                </p>
                <p className="pond-meta font-bold text-[#0A6EBD]">
                  {summary?.paid_invoices_count ?? 0} tagihan selesai
                </p>
              </div>

              <div className="pond-card anim-stagger-item col-span-2 border-[#F59E0B]/40 bg-[#FFFBEB] p-2.5 sm:col-span-1 lg:p-3.5">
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

          {/* Indikator Tagihan Khusus Bulan Ini (TASK_23A) */}
          {!loading && summary && (
            <section
              aria-label="Indikator Tagihan Bulan Ini"
              data-testid="invoice-monthly-indicators"
              className="anim-stagger-group grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3"
            >
              <div className="pond-card anim-stagger-item border-[#2EC5E6]/45 bg-[#EFF8FD] p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#063A5E]">Belum Tertagih Bulan Ini</p>
                <p className="mt-1 text-[16px] font-extrabold text-[#0A6EBD] tabular-nums lg:text-[18px]">
                  {summary.unbilled_month_count ?? 0} Jadwal
                </p>
                <p className="pond-meta font-bold text-[#5B7A8C] tabular-nums">
                  {formatRupiah(summary.unbilled_month_amount || '0')}
                </p>
              </div>

              <div className="pond-card anim-stagger-item border-[#0A6EBD]/25 bg-white p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#5B7A8C]">Sudah Membayar Bulan Ini</p>
                <p className="mt-1 text-[16px] font-extrabold text-[#063A5E] tabular-nums lg:text-[18px]">
                  {summary.paid_customers_this_month_count ?? 0} Orang
                </p>
                <p className="pond-meta text-[#5B7A8C]">Pelanggan bayar bulan ini</p>
              </div>

              <div className="pond-card anim-stagger-item border-[#0A6EBD]/30 bg-[#E6F4FB] p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#0A6EBD]">Nilai Sudah Dibayar Bulan Ini</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary.paid_amount_this_month || '0')}
                </p>
                <p className="pond-meta font-semibold text-[#0A6EBD]">Uang masuk bulan ini</p>
              </div>

              <div className="pond-card anim-stagger-item border-[#F59E0B]/45 bg-[#FFFBEB] p-2.5 lg:p-3.5">
                <p className="pond-meta font-bold text-[#B45309]">Total Nilai Belum Membayar</p>
                <p className="mt-1 text-[15px] font-extrabold text-[#DC2626] tabular-nums lg:text-[17px]">
                  {formatRupiah(summary.unpaid_invoices_amount || '0')}
                </p>
                <p className="pond-meta font-bold text-[#B45309]">
                  {summary.unpaid_invoices_count ?? 0} kuitansi belum lunas
                </p>
              </div>
            </section>
          )}

          {/* Panel Impor Massal Tagihan CSV / Excel / JSON dari Halaman Web */}
          {importOpen && canCreateEdit && (
            <form
              onSubmit={(e) => void handleImportInvoicesSubmit(e)}
              data-testid="invoice-import-panel"
              className="pond-card space-y-3 border-[#2EC5E6] bg-white p-3 lg:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-2">
                <div className="min-w-0">
                  <h2 className="pond-h2 text-[#063A5E]">
                    Impor Tagihan / Invoice dari CSV, Excel (.xlsx), atau JSON
                  </h2>
                  <p className="pond-meta text-[#5B7A8C]">
                    Otomatis mendaftarkan anggota, membuat tagihan + jurnal SAK, dan melewati data ganda agar tidak dobel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="inline-flex min-h-[40px] shrink-0 items-center rounded-[10px] border border-[var(--border)] px-3 text-[12px] font-bold text-[#063A5E]"
                >
                  Tutup
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold text-[#063A5E]">Belum punya format kolomnya?</p>
                  <p className="pond-meta text-[#5B7A8C]">
                    Kolom minimal: <code className="font-mono font-bold">nama_anggota, paket_item, nominal</code> (opsional: <code className="font-mono">mode, tanggal, keterangan</code>).
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="invoice-import-download-template-btn"
                    onClick={handleDownloadImportTemplate}
                    className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/35 bg-white px-3 text-[12px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                  >
                    Unduh Contoh CSV
                  </button>
                  <button
                    type="button"
                    data-testid="invoice-import-copy-template-btn"
                    onClick={() => void handleCopyImportTemplate()}
                    className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                  >
                    Salin Contoh
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="invoice-import-mode" className="pond-meta font-bold text-[#0B2A3F]">
                    Jenis Tagihan Bawaan
                  </label>
                  <select
                    id="invoice-import-mode"
                    value={importDefaultMode}
                    onChange={(e) => setImportDefaultMode(e.target.value as BillingMode)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-3 text-[12.5px]"
                  >
                    <option value="recurring">Bulanan Rutin (Otomatis tiap bulan)</option>
                    <option value="one_time">Tagihan Sekali Pakai</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="invoice-import-date" className="pond-meta font-bold text-[#0B2A3F]">
                    Tanggal Tagihan Bawaan (bila di file kosong)
                  </label>
                  <input
                    id="invoice-import-date"
                    type="date"
                    value={importDefaultDate}
                    onChange={(e) => setImportDefaultDate(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-3 text-[12.5px]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="invoice-import-file-input" className="pond-meta font-bold text-[#0B2A3F]">
                  Pilih File (.csv, .xlsx, atau .json — Maks 5 MB)
                </label>
                <input
                  id="invoice-import-file-input"
                  data-testid="invoice-import-file-input"
                  type="file"
                  accept=".csv,.xlsx,.json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/json"
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] ?? null)
                    setImportSummary(null)
                  }}
                  className="mt-1 block min-h-[44px] w-full cursor-pointer rounded-[12px] border border-dashed border-[#0A6EBD]/45 bg-[#EFF8FD] px-3 py-2 text-[12.5px] font-semibold text-[#063A5E]"
                />
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-semibold text-[#063A5E]">
                <input
                  type="checkbox"
                  checked={importDryRun}
                  onChange={(e) => setImportDryRun(e.target.checked)}
                  className="h-4 w-4 accent-[#0A6EBD]"
                />
                <span>Simulasi dulu tanpa menyimpan ke database (Dry Run)</span>
              </label>

              <button
                type="submit"
                disabled={importing || !importFile}
                data-testid="invoice-import-submit-btn"
                className="pond-btn-primary min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55 sm:w-auto"
              >
                {importing
                  ? 'Memproses Impor Tagihan...'
                  : importDryRun
                    ? 'Cek File Tagihan (Simulasi)'
                    : 'Mulai Impor Tagihan'}
              </button>

              {importSummary && (
                <div
                  data-testid="invoice-import-result"
                  className="space-y-2 rounded-[14px] border border-[#0A6EBD]/30 bg-[#EFF8FD] p-3"
                >
                  <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                    {importSummary.message}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-[10px] bg-white p-2">
                      <p className="pond-meta text-[#5B7A8C]">Berhasil Masuk</p>
                      <p className="text-[16px] font-extrabold text-[#0A6EBD] tabular-nums">
                        {importSummary.imported_count}
                      </p>
                    </div>
                    <div className="rounded-[10px] bg-white p-2">
                      <p className="pond-meta text-[#5B7A8C]">Lewat Duplikat</p>
                      <p className="text-[16px] font-extrabold text-[#063A5E] tabular-nums">
                        {importSummary.skipped_duplicate_count}
                      </p>
                    </div>
                    <div className="rounded-[10px] bg-white p-2">
                      <p className="pond-meta text-[#5B7A8C]">Baris Error</p>
                      <p className="text-[16px] font-extrabold text-[#DC2626] tabular-nums">
                        {importSummary.error_count}
                      </p>
                    </div>
                    <div className="rounded-[10px] bg-white p-2">
                      <p className="pond-meta text-[#5B7A8C]">Total Nilai Masuk</p>
                      <p className="text-[13.5px] font-extrabold text-[#0A6EBD] tabular-nums">
                        {formatRupiah(importSummary.total_amount)}
                      </p>
                    </div>
                  </div>
                  {importSummary.sample_invoices.length > 0 && (
                    <p className="pond-meta text-[#063A5E]">
                      Contoh: {importSummary.sample_invoices.join(' · ')}
                    </p>
                  )}
                  {importSummary.errors.length > 0 && (
                    <div className="rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] p-2 text-[11.5px] text-[#991B1B]">
                      <p className="font-extrabold">Baris tidak valid:</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {importSummary.errors.map((errItem) => (
                          <li key={`${errItem.row_number}-${errItem.message}`}>
                            Baris {errItem.row_number}
                            {errItem.customer_name ? ` (${errItem.customer_name})` : ''}:{' '}
                            {errItem.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          {/* Form Pembuatan Tagihan Pelanggan (Kuitansi Resmi vs Perkiraan Harga Non-SAK) */}
          {formOpen && canCreateEdit && (
            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              data-testid="invoice-create-form"
              className="pond-card space-y-3 border-[#0A6EBD]/30 p-3 lg:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2">
                <div>
                  <h2 className="pond-h2 text-[#063A5E]">
                    {docMode === 'estimate'
                      ? 'Buat Perkiraan Harga (Penawaran)'
                      : 'Buat Kuitansi Baru'}
                  </h2>
                  <p className="pond-meta text-[#5B7A8C]">
                    {docMode === 'estimate'
                      ? 'Estimasi/penawaran harga untuk klien — tidak dicatat sebagai transaksi atau pendapatan masuk.'
                      : 'Otomatis membuat member baru, memotong/membuat aset gudang, & mencatat ke laporan keuangan SAK.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false)
                    setConvertingEstimate(null)
                  }}
                  className="inline-flex min-h-[40px] items-center rounded-[10px] border border-[var(--border)] px-3 text-[12px] font-bold text-[#063A5E]"
                >
                  Tutup
                </button>
              </div>

              {/* Pemilih Mode Sederhana: Kuitansi Resmi vs Perkiraan Harga */}
              <div className="grid grid-cols-2 gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-1.5">
                <button
                  type="button"
                  data-testid="invoice-docmode-invoice-btn"
                  onClick={() => setDocMode('invoice')}
                  className={`min-h-[44px] rounded-[10px] px-3 text-[12.5px] font-extrabold transition ${
                    docMode === 'invoice'
                      ? 'bg-[#0A6EBD] text-white shadow-sm'
                      : 'bg-white text-[#063A5E] hover:bg-[#E6F4FB]'
                  }`}
                >
                  Kuitansi Resmi
                </button>
                <button
                  type="button"
                  data-testid="invoice-docmode-estimate-btn"
                  onClick={() => {
                    setDocMode('estimate')
                    setConvertingEstimate(null)
                  }}
                  className={`min-h-[44px] rounded-[10px] px-3 text-[12.5px] font-extrabold transition ${
                    docMode === 'estimate'
                      ? 'bg-[#063A5E] text-white shadow-sm'
                      : 'bg-white text-[#063A5E] hover:bg-[#E6F4FB]'
                  }`}
                >
                  Perkiraan Harga (Non-Transaksi)
                </button>
              </div>

              {docMode === 'estimate' ? (
                <div
                  data-testid="estimate-non-sak-banner"
                  className="rounded-[12px] border border-[#2EC5E6] bg-[#E6F4FB] px-3.5 py-2.5 text-[12px] font-semibold text-[#063A5E]"
                >
                  <strong>Aman Pembukuan SAK:</strong> Dokumen{' '}
                  <strong>Perkiraan Harga (Bukan Bukti Bayar)</strong> hanya untuk estimasi/penawaran ke klien dan{' '}
                  <strong>tidak masuk</strong> ke Laba Rugi, Arus Kas, Buku Besar, Pajak, maupun stok gudang.
                </div>
              ) : convertingEstimate ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3.5 py-2 text-[12px] font-bold text-[#063A5E]">
                  <span>
                    Melanjutkan Perkiraan Harga <code>{convertingEstimate.estimate_no}</code> ke Kuitansi Resmi
                  </span>
                  <button
                    type="button"
                    onClick={() => setConvertingEstimate(null)}
                    className="min-h-[34px] rounded-[8px] border border-[#0A6EBD]/35 bg-white px-2.5 text-[11px] font-bold text-[#0A6EBD]"
                  >
                    Batalkan Tautan
                  </button>
                </div>
              ) : null}

              {/* Langkah 1: Pelanggan / Calon Klien */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    {docMode === 'estimate'
                      ? 'Nama Klien / Penerima (Opsional)'
                      : 'Nama Pelanggan / Member *'}
                  </label>
                  <SmartCustomerNameInput
                    testId="invoice-customer-name"
                    value={customerName}
                    customerPublicId={customerPublicId}
                    onChange={handleCustomerPick}
                    placeholder={
                      docMode === 'estimate'
                        ? 'Contoh: Pak Budi (boleh dikosongkan)'
                        : 'Pilih member atau ketik nama pelanggan baru'
                    }
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                  {docMode === 'invoice' && customerName.trim().length >= 2 && !customerPublicId && (
                    <p className="mt-1 text-[11px] font-bold text-[#0A6EBD]">
                      Pelanggan baru akan otomatis didaftarkan sebagai Member di outlet Anda.
                    </p>
                  )}
                </div>

                <div>
                  <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                    No. WhatsApp (Opsional, untuk Kirim WA)
                  </label>
                  <input
                    type="tel"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>

                {docMode === 'invoice' ? (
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
                ) : (
                  <>
                    <div>
                      <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                        Tanggal Perkiraan Harga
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
                        Berlaku Sampai (Opsional)
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="pond-input min-h-[44px] w-full px-3"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Pilihan Satu Kali vs Rutin (khusus Kuitansi Resmi) */}
              {docMode === 'invoice' && (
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
              )}

              {/* Rincian Multiple Item Barang Gudang / Jasa / Lainnya + Keterangan Opsional */}
              <InvoiceItemsEditor
                rows={draftItems}
                itemSuggestions={itemSuggestions}
                canViewCost={docMode === 'invoice' && canViewCost}
                isEstimateMode={docMode === 'estimate'}
                onChangeRows={setDraftItems}
              />

              {docMode === 'estimate' ? (
                <div className="flex flex-col gap-1.5 border-t border-[var(--border-soft)] pt-3">
                  <label className="pond-meta block font-bold text-[#0B2A3F]">
                    Catatan Singkat Penawaran (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Misal: Harga perkiraan termasuk packing oksigen, berlaku 7 hari"
                    className="pond-input w-full p-2.5"
                  />
                  <VoiceMicButton
                    value={notes}
                    onChange={setNotes}
                    label="Dikte Catatan Perkiraan"
                  />
                </div>
              ) : (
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
                    <option value="cash">Tunai</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                    <option value="payment_gateway">Payment Gateway</option>
                    <option value="other">Lainnya</option>
                  </select>
                </div>

                {(paymentMethod === 'other' || paymentMethod === 'payment_gateway') && (
                  <div>
                    <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                      {paymentMethod === 'payment_gateway'
                        ? 'Keterangan Gateway (Opsional)'
                        : 'Keterangan Metode Lainnya (Opsional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={paymentMethodLabel}
                      onChange={(e) => setPaymentMethodLabel(e.target.value)}
                      placeholder={
                        paymentMethod === 'payment_gateway'
                          ? 'Misal: Midtrans / Xendit / Tripay'
                          : 'Misal: OVO / Dana / Potong Saldo'
                      }
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                )}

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

                {(paymentMethod === 'qris' ||
                  paymentMethod === 'transfer' ||
                  paymentMethod === 'payment_gateway') && (() => {
                  const selectedAcc =
                    bootstrap?.payment_accounts.find((a) => a.public_id === paymentAccountId) ??
                    bootstrap?.payment_accounts[0] ??
                    null
                  return (
                    <div className="sm:col-span-3">
                      <PaymentChannelInfoBox
                        method={paymentMethod}
                        qrisImageUrl={
                          bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null
                        }
                        bankName={
                          selectedAcc?.bank_name ||
                          bootstrap?.settings.bank_name ||
                          user?.tenant?.bank_name ||
                          null
                        }
                        bankAccountNumber={
                          selectedAcc?.account_number ||
                          bootstrap?.settings.bank_account_number ||
                          user?.tenant?.bank_account_number ||
                          null
                        }
                        bankAccountHolder={
                          selectedAcc?.account_holder ||
                          bootstrap?.settings.bank_account_holder ||
                          user?.tenant?.bank_account_holder ||
                          null
                        }
                        amount={Number(initialPaidInput) > 0 ? Number(initialPaidInput) : draftTotalAmount}
                        paymentGateways={
                          bootstrap?.active_payment_gateways ||
                          user?.tenant?.active_payment_gateways ||
                          null
                        }
                        farmName={bootstrap?.settings.farm_name || user?.tenant?.name}
                        customerName={customerName}
                        customerWhatsapp={customerWhatsapp}
                        compact
                        proofAttachmentUrl={createProofUrl}
                        onProofAttachmentChange={
                          paymentMethod === 'qris' || paymentMethod === 'transfer'
                            ? setCreateProofUrl
                            : undefined
                        }
                        onProofProcessingChange={setCreateProofBusy}
                        proofTestId="invoice-create-proof-picker"
                      />
                    </div>
                  )
                })()}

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
              )}

              <div className="flex flex-col gap-3 rounded-[14px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="pond-meta font-bold text-[#5B7A8C]">
                    {docMode === 'estimate' ? 'Total Perkiraan Harga' : 'Total Tagihan'}
                  </p>
                  <p className="text-[20px] font-extrabold text-[#063A5E] tabular-nums">
                    {formatRupiah(draftTotalAmount)}
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  {docMode === 'invoice' && (
                    <button
                      type="button"
                      disabled={submitting || createProofBusy}
                      data-testid="invoice-submit-receive-payment-btn"
                      onClick={() => void submitInvoiceDraft(true)}
                      className="anim-bounce-btn inline-flex min-h-[48px] items-center justify-center rounded-[12px] border-2 border-[#0A6EBD] bg-white px-5 text-[13.5px] font-extrabold text-[#063A5E] shadow-xs hover:bg-[#D9F0FB] disabled:opacity-55"
                    >
                      {submitting ? 'Memproses...' : 'Simpan & Terima Bayar'}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={submitting || createProofBusy}
                    data-testid="invoice-submit-btn"
                    className="pond-btn-primary anim-bounce-btn min-h-[48px] px-6 text-[13.5px] font-extrabold disabled:opacity-55"
                  >
                    {submitting
                      ? 'Menyimpan...'
                      : docMode === 'estimate'
                        ? 'Terbitkan & Cetak Perkiraan Harga'
                        : 'Simpan & Terbitkan Tagihan'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Accordion Daftar Perkiraan Harga (Non-Transaksi, Tertutup Default) */}
          {estimates.length > 0 && (
            <section
              aria-label="Riwayat Perkiraan Harga"
              data-testid="price-estimates-section"
              className="pond-card overflow-hidden border-[#2EC5E6]/60"
            >
              <button
                type="button"
                aria-expanded={estimatesAccordionOpen}
                onClick={() => setEstimatesAccordionOpen((prev) => !prev)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 bg-[#EFF8FD] px-3.5 py-2.5 text-left transition hover:bg-[#D9F0FB]/70"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-[13px] font-extrabold text-[#063A5E]">
                      Riwayat Perkiraan Harga ({estimates.length})
                    </p>
                    <span className="pond-chip bg-white px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                      Bukan Transaksi SAK
                    </span>
                  </div>
                  <p className="pond-meta text-[#5B7A8C]">
                    Penawaran / estimasi sementara (ketuk untuk cetak, kirim WA, atau ubah jadi kuitansi).
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
                  {estimatesAccordionOpen ? 'Tutup ▲' : 'Lihat ▼'}
                </span>
              </button>

              {estimatesAccordionOpen && (
                <div className="divide-y divide-[#EAF4FA] bg-white p-2.5">
                  {estimates.map((est) => {
                    const estItems = formatCompactItemsSummary(
                      est.items.map((it) => it.item_name),
                      44,
                    )
                    const isConverted = est.status === 'converted'
                    return (
                      <div
                        key={est.public_id}
                        data-testid={`estimate-row-${est.public_id}`}
                        className="my-1.5 flex flex-col gap-2 rounded-[12px] border border-[#D6EBF7] bg-white p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12.5px] font-extrabold text-[#063A5E]">
                                {est.recipient_name || 'Calon Pembeli / Umum'}
                              </span>
                              <span
                                className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                  isConverted
                                    ? 'bg-[#D9F0FB] text-[#063A5E]'
                                    : 'bg-[#EFF8FD] text-[#0A6EBD]'
                                }`}
                              >
                                {isConverted
                                  ? `Jadi Kuitansi ${est.converted_invoice_no || ''}`
                                  : 'Perkiraan Harga'}
                              </span>
                            </div>
                            <p className="pond-meta text-[#5B7A8C]">
                              {est.estimate_no} &bull; {formatTanggalId(est.estimate_date)}
                              {est.valid_until ? ` · Berlaku s/d ${formatTanggalId(est.valid_until)}` : ''}
                            </p>
                            {estItems && (
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]">
                                Item: {estItems}
                              </p>
                            )}
                          </div>
                          <p className="shrink-0 text-[14px] font-extrabold text-[#063A5E] tabular-nums">
                            {formatRupiah(est.total_amount)}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEstimatePrintState({ estimate: est, mode: 'a4' })}
                            className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#EFF8FD] px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                          >
                            Lihat / Cetak / WA
                          </button>
                          {canCreateEdit && !isConverted && (
                            <button
                              type="button"
                              onClick={() => handleConvertEstimateToInvoice(est)}
                              data-testid={`estimate-convert-btn-${est.public_id}`}
                              className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white hover:bg-[#063A5E]"
                            >
                              Lanjut Jadi Kuitansi
                            </button>
                          )}
                          {canCreateEdit && !isConverted && (
                            <button
                              type="button"
                              disabled={deletingEstimateId === est.public_id}
                              onClick={() => void handleDeleteEstimate(est)}
                              className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2]/55 px-3 text-[12px] font-bold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-50"
                            >
                              {deletingEstimateId === est.public_id ? 'Menghapus...' : 'Hapus'}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {/* Filter Daftar Riwayat Tagihan & Pemilih Tampilan Tanggal / Bulan / Tahun */}
          <section className="pond-card flex flex-col gap-2.5 p-3">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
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
                    className={`anim-bounce-btn min-h-[40px] rounded-full border px-3 text-[11.5px] font-bold ${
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
                  aria-label="Filter Jenis Tagihan"
                  className="pond-input min-h-[40px] px-2.5 text-[11.5px] font-bold"
                >
                  <option value="">Semua Jenis</option>
                  <option value="recurring">Tagihan Berulang</option>
                  <option value="one_time">Tagihan Sekali Bayar</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAF4FA] pt-2">
              <span className="text-[11.5px] font-extrabold text-[#063A5E]">
                Kelompokkan Waktu:
              </span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Mode Pengelompokan Waktu">
                {(
                  [
                    { mode: 'date', label: 'Per Tanggal' },
                    { mode: 'month', label: 'Per Bulan' },
                    { mode: 'year', label: 'Per Tahun' },
                  ] as Array<{ mode: InvoiceTimeViewMode; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.mode}
                    type="button"
                    data-testid={`invoice-time-mode-${tab.mode}`}
                    aria-pressed={timeViewMode === tab.mode}
                    onClick={() => setTimeViewMode(tab.mode)}
                    className={`anim-bounce-btn min-h-[44px] rounded-[12px] border px-3.5 text-[12px] font-extrabold ${
                      timeViewMode === tab.mode
                        ? 'border-[#063A5E] bg-[#063A5E] text-white shadow-xs'
                        : 'border-[#CBE7F6] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Daftar Riwayat Tagihan Otomatis Terpisah: Tagihan Berulang & Sekali Bayar (Bertingkat Tahun/Bulan/Tanggal, 10/halaman) */}
          {loading ? (
            <CardLoadingSkeleton variant="list" rows={4} label="Memuat riwayat tagihan..." />
          ) : invoices.length === 0 ? (
            <div className="pond-card p-6 text-center">
              <p className="text-[14px] font-bold text-[#063A5E]">
                Belum ada kuitansi / tagihan pelanggan yang cocok.
              </p>
              <p className="mt-1 text-[12px] text-[#5B7A8C]">
                Tekan tombol &ldquo;+ Buat Kuitansi Baru&rdquo; untuk membuat kuitansi pertama.
              </p>
            </div>
          ) : (
            <div
              aria-label="Riwayat Tagihan Terkelompok Otomatis"
              className="flex flex-col gap-3 pb-4 scroll-pb-[calc(112px+env(safe-area-inset-bottom,0px))] lg:pb-0"
            >
              {(() => {
                const renderInvoiceRowCard = (
                  inv: CustomerInvoiceDto,
                  showDateCaption = false,
                ) => {
                  const invOpen = Boolean(openInvoiceIds[inv.public_id])
                  const badge = invoiceStatusMeta(inv.status)
                  const isPaid = inv.status === 'paid' || Number(inv.remaining_amount) <= 0
                  const { canEdit: canEditInv, blockedReason: editLockedReason } =
                    isCustomerInvoiceEditable(inv)
                  const statusDotClass =
                    inv.status === 'paid'
                      ? 'bg-[#0A6EBD]'
                      : inv.status === 'partial'
                        ? 'bg-[#F59E0B]'
                        : 'bg-[#EF4444]'

                  return (
                    <div
                      key={inv.public_id}
                      className="anim-stagger-item my-1.5 overflow-hidden rounded-[12px] border border-[#D6EBF7] bg-white scroll-mb-[calc(112px+env(safe-area-inset-bottom,0px))]"
                    >
                      {/* Accordion Item Tagihan: Nama & Total + Aksi Cepat WA Tanpa Menumpuk */}
                      <div className="flex items-center gap-1 pr-1.5">
                        <button
                          type="button"
                          aria-expanded={invOpen}
                          aria-label={`${inv.customer_name} — ${formatRupiah(inv.total_amount)} (${badge.label})`}
                          data-testid={`invoice-row-toggle-${inv.public_id}`}
                          onClick={() =>
                            setOpenInvoiceIds((prev) => ({
                              ...prev,
                              [inv.public_id]: !prev[inv.public_id],
                            }))
                          }
                          className="flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-2.5 px-3 py-2.5 text-left hover:bg-[#EFF8FD]/60"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span
                              aria-hidden="true"
                              title={badge.label}
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass}`}
                            />
                            <div className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-extrabold text-[#0B2A3F]">
                                {inv.customer_name}
                              </span>
                              {showDateCaption && (
                                <span className="block truncate text-[10.5px] font-semibold text-[#5B7A8C]">
                                  {formatTanggalId(inv.invoice_date)} &bull; {inv.invoice_no}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[13px] font-extrabold text-[#063A5E] tabular-nums">
                              {formatRupiah(inv.total_amount)}
                            </span>
                            <span
                              aria-hidden="true"
                              className="text-[10.5px] font-bold text-[#5B7A8C]"
                            >
                              {invOpen ? '▲' : '▼'}
                            </span>
                          </div>
                        </button>
                        <a
                          href={buildInvoiceWhatsappUrl(
                            inv,
                            vendorName,
                            vendorWhatsapp,
                            invoicePaymentShareInfo,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Kirim ringkasan ${inv.invoice_no} ke WhatsApp`}
                          data-testid={`invoice-quick-wa-${inv.public_id}`}
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-2.5 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D5ECFA]"
                        >
                          Kirim WA
                        </a>
                      </div>

                      {invOpen && (
                        <div className="space-y-2.5 border-t border-[#EAF4FA] bg-[#EFF8FD]/40 p-3 pb-3.5 text-[12px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[12px] font-extrabold text-[#063A5E]">
                              No. {inv.invoice_no}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>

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
                              {inv.next_run_date
                                ? ` • Berikutnya: ${formatTanggalId(inv.next_run_date)}`
                                : ''}
                              {inv.due_date
                                ? ` • Jatuh Tempo: ${formatTanggalId(inv.due_date)}`
                                : ''}
                            </p>
                          </div>

                          {canCreateEdit && !isPaid && (
                            <button
                              type="button"
                              onClick={() => openPayModal(inv)}
                              data-testid={`invoice-pay-btn-${inv.public_id}`}
                              className="pond-btn-primary inline-flex min-h-[46px] w-full items-center justify-center px-4 text-[13px] font-extrabold"
                            >
                              Bayar / Lunasi ({formatRupiah(inv.remaining_amount)})
                            </button>
                          )}

                          {canCreateEdit && (
                            canEditInv ? (
                              <button
                                type="button"
                                onClick={() => setEditTarget(inv)}
                                data-testid={`invoice-edit-btn-${inv.public_id}`}
                                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-[#0A6EBD]/40 bg-white px-3 text-[12.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                              >
                                Edit Invoice (Belum Ada Pembayaran)
                              </button>
                            ) : (
                              <div
                                data-testid={`invoice-edit-locked-${inv.public_id}`}
                                className="rounded-[12px] border border-[#D6EBF7] bg-[#F4FAFE] p-2.5"
                              >
                                <button
                                  type="button"
                                  disabled
                                  aria-disabled="true"
                                  className="inline-flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-[10px] border border-[#D6EBF7] bg-white/80 px-3 text-[12px] font-bold text-[#5B7A8C] opacity-70"
                                >
                                  Edit Terkunci (Sesuai SAK)
                                </button>
                                <p className="mt-1.5 text-center text-[11px] font-semibold text-[#5B7A8C]">
                                  {editLockedReason ||
                                    'Terkunci sesuai SAK: sudah ada DP/pembayaran atau sudah lunas.'}
                                </p>
                              </div>
                            )
                          )}

                          <ul className="space-y-1.5 rounded-[10px] border border-[#D6EBF7] bg-white p-2.5">
                            {inv.items.map((it) => (
                              <li
                                key={it.id}
                                className="flex flex-wrap items-start justify-between gap-2 text-[11.5px]"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-[#0B2A3F]">
                                    {it.item_name} ({Number(it.qty)} {it.unit})
                                  </p>
                                  {it.item_notes && (
                                    <p className="text-[11px] text-[#5B7A8C]">
                                      Ket: {it.item_notes}
                                    </p>
                                  )}
                                </div>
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

                          {Number(inv.overpaid_amount || 0) > 0 && (
                            <div className="rounded-[10px] border border-[#2EC5E6]/60 bg-[#EFF8FD] px-2.5 py-2 text-[11.5px] text-[#063A5E]">
                              <p className="font-extrabold">
                                Titipan / Kelebihan Bayar: {formatRupiah(inv.overpaid_amount || '0')}
                              </p>
                              {Number(inv.customer_deposit_balance || 0) > 0 && (
                                <p className="mt-0.5 text-[11px] text-[#355E78]">
                                  Total saldo titipan pelanggan ini:{' '}
                                  <strong className="text-[#0A6EBD]">
                                    {formatRupiah(inv.customer_deposit_balance || '0')}
                                  </strong>
                                </p>
                              )}
                            </div>
                          )}

                          {inv.payments && inv.payments.length > 0 && (
                            <div className="rounded-[10px] border border-[#D6EBF7] bg-white p-2.5">
                              <p className="text-[11px] font-extrabold text-[#063A5E]">
                                Riwayat Pembayaran
                              </p>
                              <ul className="mt-1 space-y-1">
                                {inv.payments.map((pay) => (
                                  <li
                                    key={pay.public_id}
                                    className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#EAF4FA] pt-1 text-[11px] text-[#355E78] first:border-t-0 first:pt-0"
                                  >
                                    <span>
                                      {formatTanggalId(pay.payment_date)} &bull;{' '}
                                      <strong className="text-[#063A5E]">
                                        {formatInvoicePaymentMethodLabel(
                                          pay.payment_method,
                                          pay.payment_method_label,
                                        )}
                                      </strong>
                                      {Number(pay.overpaid_amount) > 0
                                        ? ` (Titipan +${formatRupiah(pay.overpaid_amount)})`
                                        : ''}
                                    </span>
                                    <span className="font-extrabold text-[#0A6EBD] tabular-nums">
                                      {formatRupiah(pay.amount_received)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Tombol Aksi Dokumen & WA Ramah Jempol (min-h-[44px]) */}
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
                              href={buildInvoiceWhatsappUrl(
                                inv,
                                vendorName,
                                vendorWhatsapp,
                                invoicePaymentShareInfo,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`invoice-expanded-wa-${inv.public_id}`}
                              className="col-span-2 inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white hover:bg-[#063A5E] sm:col-span-1"
                            >
                              Kirim WhatsApp
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                }

                return (
                  <>
                    {modeFilter !== 'one_time' && (
                      <GroupedInvoiceListSection
                        category="recurring"
                        title="Tagihan Berulang (Rutin)"
                        subtitle="Langganan bulanan / mingguan / berkala otomatis"
                        items={recurringInvoices}
                        timeViewMode={timeViewMode}
                        sectionOpen={openMainSections.recurring}
                        onToggleSection={() =>
                          setOpenMainSections((prev) => ({
                            ...prev,
                            recurring: !prev.recurring,
                          }))
                        }
                        openGroups={openGroups}
                        onToggleGroup={(key) =>
                          setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        groupPages={groupPages}
                        onChangeGroupPage={(key, nextPage) =>
                          setGroupPages((prev) => ({ ...prev, [key]: nextPage }))
                        }
                        renderInvoiceRow={renderInvoiceRowCard}
                      />
                    )}

                    {modeFilter !== 'recurring' && (
                      <GroupedInvoiceListSection
                        category="one_time"
                        title="Tagihan Sekali Bayar"
                        subtitle="Kuitansi penjualan atau tagihan insidental satu kali"
                        items={oneTimeInvoices}
                        timeViewMode={timeViewMode}
                        sectionOpen={openMainSections.one_time}
                        onToggleSection={() =>
                          setOpenMainSections((prev) => ({
                            ...prev,
                            one_time: !prev.one_time,
                          }))
                        }
                        openGroups={openGroups}
                        onToggleGroup={(key) =>
                          setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        groupPages={groupPages}
                        onChangeGroupPage={(key, nextPage) =>
                          setGroupPages((prev) => ({ ...prev, [key]: nextPage }))
                        }
                        renderInvoiceRow={renderInvoiceRowCard}
                      />
                    )}
                  </>
                )
              })()}
            </div>
          )}

          {/* Modal / Preview Cetak Invoice A4 & Thermal */}
          <InvoiceA4PrintModal
            open={Boolean(printState)}
            mode={printState?.mode || 'a4'}
            invoice={printState?.invoice || null}
            settings={bootstrap?.settings || null}
            fallbackFarmName={user?.tenant?.name || 'Niatra Farm'}
            paymentAccounts={bootstrap?.payment_accounts}
            paymentGateways={
              bootstrap?.active_payment_gateways || user?.tenant?.active_payment_gateways
            }
            tenantFallback={user?.tenant || null}
            onModeChange={(nextMode) =>
              setPrintState((prev) => (prev ? { ...prev, mode: nextMode } : null))
            }
            onThermalNotice={(msg) => setNoticeMsg(msg)}
            onClose={() => setPrintState(null)}
          />

          <PriceEstimatePrintModal
            open={Boolean(estimatePrintState)}
            mode={estimatePrintState?.mode || 'a4'}
            estimate={estimatePrintState?.estimate ?? null}
            settings={bootstrap?.settings ?? null}
            fallbackFarmName={vendorName}
            canConvert={canCreateEdit}
            onModeChange={(nextMode) =>
              setEstimatePrintState((prev) => (prev ? { ...prev, mode: nextMode } : null))
            }
            onConvertToInvoice={handleConvertEstimateToInvoice}
            onThermalNotice={(msg) => setNoticeMsg(msg)}
            onClose={() => setEstimatePrintState(null)}
          />

          {/* BottomSheet Pembayaran / Pelunasan Tagihan */}
          <BottomSheetModal
            open={Boolean(payTarget)}
            onClose={() => setPayTarget(null)}
            title={payTarget ? `Bayar Tagihan ${payTarget.invoice_no}` : 'Bayar Tagihan'}
          >
            {payTarget && (() => {
              const remainingNum = Math.max(0, Number(payTarget.remaining_amount) || 0)
              const enteredNum = Math.max(0, Number(payAmountInput) || 0)
              const diffAfterPay = remainingNum - enteredNum
              const overpaidPreview = enteredNum > remainingNum ? enteredNum - remainingNum : 0

              return (
                <form onSubmit={(e) => void handleConfirmPayment(e)} className="space-y-3 pb-2">
                  <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3 text-[12px]">
                    <p className="font-extrabold text-[#063A5E]">{payTarget.customer_name}</p>
                    <p className="mt-0.5 text-[#355E78]">
                      Total: {formatRupiah(payTarget.total_amount)} &bull; Sisa Belum Lunas:{' '}
                      <strong className="text-[#DC2626]">
                        {formatRupiah(payTarget.remaining_amount)}
                      </strong>
                    </p>
                    {Number(payTarget.customer_deposit_balance || 0) > 0 && (
                      <p className="mt-0.5 text-[11px] font-bold text-[#0A6EBD]">
                        Saldo Titipan Pelanggan Saat Ini:{' '}
                        {formatRupiah(payTarget.customer_deposit_balance || '0')}
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="pond-meta font-bold text-[#0B2A3F]">
                        Nominal Dibayar (Rp) *
                      </label>
                      <button
                        type="button"
                        onClick={() => setPayAmountInput(String(Math.round(remainingNum)))}
                        className="inline-flex min-h-[32px] items-center rounded-full border border-[#0A6EBD]/35 bg-[#E6F4FB] px-2.5 text-[11px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
                      >
                        Bayar Pas ({formatRupiah(remainingNum)})
                      </button>
                    </div>
                    <RupiahInput
                      value={payAmountInput}
                      onChange={setPayAmountInput}
                      className="pond-input min-h-[44px] w-full px-3 text-[15px] font-extrabold text-[#063A5E]"
                    />
                  </div>

                  {enteredNum > 0 && diffAfterPay > 0 && (
                    <div
                      data-testid="invoice-pay-partial-info"
                      className="rounded-[12px] border border-[#F59E0B]/60 bg-[#FEF3C7] px-3 py-2 text-[11.5px] font-bold text-[#92400E]"
                    >
                      Pembayaran sebagian (belum lunas). Sisa tagihan setelah bayar ini:{' '}
                      <span className="font-extrabold">{formatRupiah(diffAfterPay)}</span>
                    </div>
                  )}

                  {enteredNum > 0 && diffAfterPay === 0 && (
                    <div
                      data-testid="invoice-pay-exact-info"
                      className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 py-2 text-[11.5px] font-bold text-[#063A5E]"
                    >
                      Pembayaran pas. Tagihan ini langsung berstatus <strong>Lunas</strong>.
                    </div>
                  )}

                  {overpaidPreview > 0 && (
                    <div
                      data-testid="invoice-pay-overpaid-info"
                      className="rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2 text-[11.5px] font-bold text-[#063A5E]"
                    >
                      Ada kelebihan bayar{' '}
                      <span className="font-extrabold text-[#0A6EBD]">
                        {formatRupiah(overpaidPreview)}
                      </span>
                      . Tagihan langsung <strong>Lunas</strong> dan kelebihannya otomatis dicatat sebagai{' '}
                      <strong>Titipan / Saldo Lebih Pelanggan</strong> di SAK.
                    </div>
                  )}

                  <div>
                    <label className="pond-meta mb-1.5 block font-bold text-[#0B2A3F]">
                      Pilih Cara Bayar *
                    </label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {(['cash', 'transfer', 'qris', 'payment_gateway', 'other'] as InvoicePaymentMethod[]).map(
                        (method) => {
                          const active = payMethod === method
                          return (
                            <button
                              key={method}
                              type="button"
                              data-testid={`invoice-pay-method-${method}`}
                              onClick={() => setPayMethod(method)}
                              className={`anim-bounce-btn min-h-[44px] rounded-[12px] border px-3 text-[12.5px] font-extrabold ${
                                active
                                  ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                                  : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#EFF8FD]'
                              }`}
                            >
                              {INVOICE_PAYMENT_METHOD_LABELS[method]}
                            </button>
                          )
                        },
                      )}
                    </div>
                  </div>

                  {(payMethod === 'other' || payMethod === 'payment_gateway') && (
                    <div>
                      <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                        {payMethod === 'payment_gateway'
                          ? 'Keterangan Gateway (Opsional)'
                          : 'Keterangan Cara Bayar Lainnya (Opsional)'}
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={payMethodLabel}
                        onChange={(e) => setPayMethodLabel(e.target.value)}
                        data-testid="invoice-pay-method-other-label"
                        placeholder={
                          payMethod === 'payment_gateway'
                            ? 'Misal: Midtrans / Xendit / Duitku'
                            : 'Misal: E-Wallet OVO / Dana / Potong Saldo'
                        }
                        className="pond-input min-h-[44px] w-full px-3"
                      />
                    </div>
                  )}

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

                  {(payMethod === 'qris' ||
                    payMethod === 'transfer' ||
                    payMethod === 'payment_gateway') && (() => {
                    const selectedPayAcc =
                      bootstrap?.payment_accounts.find((a) => a.public_id === payAccountId) ??
                      bootstrap?.payment_accounts[0] ??
                      null
                    return (
                      <PaymentChannelInfoBox
                        method={payMethod}
                        qrisImageUrl={
                          bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null
                        }
                        bankName={
                          selectedPayAcc?.bank_name ||
                          bootstrap?.settings.bank_name ||
                          user?.tenant?.bank_name ||
                          null
                        }
                        bankAccountNumber={
                          selectedPayAcc?.account_number ||
                          bootstrap?.settings.bank_account_number ||
                          user?.tenant?.bank_account_number ||
                          null
                        }
                        bankAccountHolder={
                          selectedPayAcc?.account_holder ||
                          bootstrap?.settings.bank_account_holder ||
                          user?.tenant?.bank_account_holder ||
                          null
                        }
                        amount={enteredNum > 0 ? enteredNum : remainingNum}
                        paymentGateways={
                          bootstrap?.active_payment_gateways ||
                          user?.tenant?.active_payment_gateways ||
                          null
                        }
                        farmName={bootstrap?.settings.farm_name || user?.tenant?.name}
                        customerName={payTarget.customer_name}
                        customerWhatsapp={payTarget.customer_whatsapp}
                        referenceLabel={payTarget.invoice_no}
                        compact
                        proofAttachmentUrl={payProofUrl}
                        onProofAttachmentChange={
                          payMethod === 'qris' || payMethod === 'transfer'
                            ? setPayProofUrl
                            : undefined
                        }
                        onProofProcessingChange={setPayProofBusy}
                        proofTestId="invoice-pay-proof-picker"
                      />
                    )
                  })()}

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
                    disabled={paying || payProofBusy || enteredNum <= 0}
                    data-testid="invoice-confirm-pay-btn"
                    className="pond-btn-primary anim-bounce-btn min-h-[48px] w-full px-4 text-[13.5px] font-extrabold disabled:opacity-55"
                  >
                    {paying ? 'Menyimpan Pembayaran...' : 'Konfirmasi Pembayaran'}
                  </button>
                </form>
              )
            })()}
          </BottomSheetModal>

          <InvoiceEditModal
            invoice={editTarget}
            itemSuggestions={itemSuggestions}
            canViewCost={canViewCost}
            onClose={() => setEditTarget(null)}
            onSaved={async (updated) => {
              setEditTarget(null)
              setOpenInvoiceIds((prev) => ({ ...prev, [updated.public_id]: true }))
              setErrorMsg('')
              setNoticeMsg(
                `Invoice ${updated.invoice_no} berhasil diperbarui (${formatRupiah(updated.total_amount)}) — jurnal SAK, stok, piutang & laporan keuangan telah disinkronkan.`,
              )
              void refreshCustomerSuggestionsCache()
              await loadData(true)
            }}
          />
        </div>
      )}
    </AppShell>
  )
}
export default CustomerInvoicesPage
