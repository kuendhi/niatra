import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { BarcodeCameraScannerModal } from '../components/BarcodeCameraScannerModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { CustomerCreditBanner } from '../components/CustomerCreditBanner'
import { GpsAddressCaptureButton } from '../components/GpsAddressCaptureButton'
import { PaymentChannelInfoBox } from '../components/PaymentChannelInfoBox'
import { AttachmentThumbnail, ImagePreviewLightbox } from '../components/ImagePreviewLightbox'
import { RupiahInput } from '../components/RupiahInput'
import { VoiceMicButton } from '../components/VoiceMicButton'
import {
  SaleShippingSection,
  getTodayLocalIsoDate,
  isArrivalDateBeforeShipping,
} from '../components/SaleShippingSection'
import { ShippingLabelA5Print } from '../components/ShippingLabelA5Print'
import { SmartCustomerNameInput } from '../components/SmartCustomerNameInput'
import { SmartItemNameInput, type StockChoiceResult } from '../components/SmartItemNameInput'
import { TransactionImagePicker } from '../components/TransactionImagePicker'
import { type CustomerSuggestionDto } from '../services/customerService'
import {
  QrisDisplayModal,
  ReceiptPreviewModal,
  paymentMethodLabel,
  paymentStatusMeta,
} from '../components/pos/ReceiptPreviewModal'
import {
  buildThermalReceiptPayloadFromSale,
  centsToDecimalString,
  createPosSale,
  deletePosSale,
  generateClientRequestId,
  getPosBootstrap,
  getPosSaleDetail,
  getPosSales,
  lookupPosBarcode,
  toMoneyCents,
  triggerDirectThermalPrintNoPreview,
  updatePosSale,
  type BarcodeLookupMatchDto,
  type PosBootstrapCatalogItem,
  type PosBootstrapDto,
  type PosSaleDto,
  type SaleDpChannel,
  type SalePaymentMethod,
  type SaleSourceMode,
  type ShippingPayer,
} from '../services/posService'
import { type MasterItemLookupDto } from '../services/masterItemService'
import { useAccess } from '../utils/access'
import { formatBarcodeLabel, isLikelyBarcodeQuery, normalizeBarcodeInput } from '../utils/barcodeFormat'
import { showNiatraToast, type SyncStatusEventDetail } from '../utils/androidBridge'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import {
  buildItemAntiLossMessage,
  buildSaleAntiLossMessage,
  checkItemAntiLoss,
  checkSaleAntiLoss,
  formatRupiahDot,
} from '../utils/antiLoss'
import { formatTanggalId, formatTanggalJamId } from '../utils/dateId'
import { formatCompactItemsSummary, formatRupiah } from '../utils/formatters'
import { getBusinessModeConfig } from '../utils/businessModeConfig'
import { resolveMediaUrl } from '../utils/media'
import { getStaggerStyle } from '../utils/staggerAnimation'

interface CartLineItem {
  localKey: string
  sourceMode: SaleSourceMode
  koiItemPublicId: string | null
  maxStock: number | null
  warehousePublicId: string | null
  sourceModule?: string | null
  sourceRefId?: string | null
  useExistingStock?: boolean
  itemName: string
  qty: number
  unitLabel?: string | null
  unitHppCents: number
  unitPriceCents: number
  attachmentUrl?: string | null
  itemCode?: string | null
  barcode?: string | null
  isListedOnline?: boolean
}

interface DirectStockLinkState {
  sourceMode: SaleSourceMode
  koiItemPublicId: string | null
  warehousePublicId: string | null
  sourceModule: string
  sourceRefId: string | null
  useExistingStock: boolean
  maxStock: number | null
  badge: string
}

interface EditableSaleLineRow {
  rowKey: string
  sourceMode: SaleSourceMode
  koiItemId: number | null
  warehouseId: number | null
  itemName: string
  qtyInput: string
  unitPriceInput: string
  unitHppInput: string
  sourceModule?: string | null
  sourceRefId?: string | null
}

function defaultDueDate(): string {
  const dt = new Date(Date.now() + 7 * 86400 * 1000)
  return dt.toISOString().slice(0, 10)
}

export function PosCashierPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const modeLabels = getBusinessModeConfig(user?.tenant?.business_mode).menuLabels
  const canViewPos = canAccess('pos', 'view')
  const canCreateSale = canAccess('pos', 'create_edit')

  const [searchParams, setSearchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState<'cashier' | 'history'>(() =>
    searchParams.get('tab') === 'history' ? 'history' : 'cashier',
  )
  const [bootstrap, setBootstrap] = useState<PosBootstrapDto | null>(null)
  const [loadingBoot, setLoadingBoot] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Mode input item cepat
  const [inputMode, setInputMode] = useState<SaleSourceMode>('direct')
  const [scanDirectNoWarehouse, setScanDirectNoWarehouse] = useState(true)
  const [directName, setDirectName] = useState('')
  const [directQty, setDirectQty] = useState('1')
  const [directUnit, setDirectUnit] = useState('pcs')
  const [directHpp, setDirectHpp] = useState('')
  const [directPrice, setDirectPrice] = useState('')
  const [directBarcode, setDirectBarcode] = useState<string | null>(null)
  const [directItemCode, setDirectItemCode] = useState<string | null>(null)
  const [directAttachmentUrl, setDirectAttachmentUrl] = useState<string | null>(null)
  const [directListedOnline, setDirectListedOnline] = useState(true)
  const [directImageBusy, setDirectImageBusy] = useState(false)
  const [directStockLink, setDirectStockLink] = useState<DirectStockLinkState | null>(null)
  const [unregisteredBarcodeNotice, setUnregisteredBarcodeNotice] = useState<{
    code: string
  } | null>(null)
  const [catalogSearch, setCatalogSearch] = useState('')

  // Keranjang & rincian transaksi
  const [cart, setCart] = useState<CartLineItem[]>([])
  const [cartQtyDrafts, setCartQtyDrafts] = useState<Record<string, string>>({})
  const [activeCartLineKey, setActiveCartLineKey] = useState<string | null>(null)
  const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null)
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false)
  const [barcodeLookupBusy, setBarcodeLookupBusy] = useState(false)
  const [duplicateScanState, setDuplicateScanState] = useState<{
    code: string
    detectedFormat: string
    matches: BarcodeLookupMatchDto[]
  } | null>(null)
  const smartSearchInputRef = useRef<HTMLInputElement | null>(null)
  const cartQtyRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const didInitialFocusRef = useRef(false)
  const [clientRequestId, setClientRequestId] = useState(() => generateClientRequestId())
  const [showBuyerEditor, setShowBuyerEditor] = useState(false)
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState('Pelanggan Umum')
  const [matchedCustomerCredit, setMatchedCustomerCredit] =
    useState<CustomerSuggestionDto | null>(null)
  const [customerWhatsapp, setCustomerWhatsapp] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')

  const [hasShipping, setHasShipping] = useState(false)
  const [shippingProvider, setShippingProvider] = useState('')
  const [shippingFeeInput, setShippingFeeInput] = useState('0')
  const [shippingPayer, setShippingPayer] = useState<ShippingPayer>('buyer')
  const [packingName, setPackingName] = useState('')
  const [packingFeeInput, setPackingFeeInput] = useState('0')
  const [packingPayer, setPackingPayer] = useState<ShippingPayer>('buyer')
  const [estimatedShippingDays, setEstimatedShippingDays] = useState('')
  const [shippingDate, setShippingDate] = useState(() => getTodayLocalIsoDate())
  const [estimatedArrivalDate, setEstimatedArrivalDate] = useState('')
  const [shippingReceiptUrl, setShippingReceiptUrl] = useState<string | null>(null)
  const [shippingImageBusy, setShippingImageBusy] = useState(false)
  const [discountInput, setDiscountInput] = useState('0')
  const [showShippingAccordion, setShowShippingAccordion] = useState(false)

  // Pembayaran & modal
  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>('cash')
  const [dpChannel, setDpChannel] = useState<SaleDpChannel>('cash')
  const [selectedAccountPublicId, setSelectedAccountPublicId] = useState('')
  const [paidAmountInput, setPaidAmountInput] = useState('0')
  const [dueDate, setDueDate] = useState(defaultDueDate)
  const [notes, setNotes] = useState('')
  const [paymentProofUrl, setPaymentProofUrl] = useState<string | null>(null)
  const [paymentProofBusy, setPaymentProofBusy] = useState(false)
  const [submittingSale, setSubmittingSale] = useState(false)

  const [mobilePaySheetOpen, setMobilePaySheetOpen] = useState(false)
  const [qrisModalOpen, setQrisModalOpen] = useState(false)
  const [activeReceiptSale, setActiveReceiptSale] = useState<PosSaleDto | null>(null)
  const [shippingLabelSale, setShippingLabelSale] = useState<PosSaleDto | null>(null)
  const [receiptPrimaryAction, setReceiptPrimaryAction] = useState<'new' | 'close'>('new')
  const [previewImg, setPreviewImg] = useState<{ url: string; title: string } | null>(null)

  // Riwayat nota
  const [historyItems, setHistoryItems] = useState<PosSaleDto[]>([])
  const [historyTotal, setHistoryTotal] = useState(0)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [printingHistorySaleId, setPrintingHistorySaleId] = useState<string | null>(null)
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatus, setHistoryStatus] = useState('')
  const [historyStartDate, setHistoryStartDate] = useState('')
  const [historyEndDate, setHistoryEndDate] = useState('')
  const [expandedHistorySaleId, setExpandedHistorySaleId] = useState<string | null>(null)
  const [loadingEditSaleId, setLoadingEditSaleId] = useState<string | null>(null)
  const [editingSale, setEditingSale] = useState<PosSaleDto | null>(null)
  const [editSaleCustomerName, setEditSaleCustomerName] = useState('')
  const [editSaleWhatsapp, setEditSaleWhatsapp] = useState('')
  const [editSaleMethod, setEditSaleMethod] = useState<SalePaymentMethod>('cash')
  const [editSaleDiscount, setEditSaleDiscount] = useState('')
  const [editSalePaid, setEditSalePaid] = useState('')
  const [editSaleDueDate, setEditSaleDueDate] = useState('')
  const [editSaleNotes, setEditSaleNotes] = useState('')
  const [editSaleRows, setEditSaleRows] = useState<EditableSaleLineRow[]>([])
  const [savingEditSale, setSavingEditSale] = useState(false)
  const [deletingSale, setDeletingSale] = useState<PosSaleDto | null>(null)
  const [confirmDeletingSale, setConfirmDeletingSale] = useState(false)

  const loadBootstrap = useCallback(async () => {
    if (!canViewPos) return
    setLoadingBoot(true)
    setErrorMsg('')
    try {
      const data = await getPosBootstrap()
      setBootstrap(data)
      if (data.active_payment_methods.length > 0) {
        setPaymentMethod(
          data.active_payment_methods.includes('cash')
            ? 'cash'
            : data.active_payment_methods[0],
        )
      }
      if (data.payment_accounts.length > 0) {
        setSelectedAccountPublicId(data.payment_accounts[0].public_id)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data kasir POS.')
    } finally {
      setLoadingBoot(false)
    }
  }, [canViewPos])

  const loadHistory = useCallback(async () => {
    if (!canViewPos) return
    setLoadingHistory(true)
    try {
      const res = await getPosSales({
        search: historySearch.trim() || undefined,
        payment_status: historyStatus || undefined,
        start_date: historyStartDate || undefined,
        end_date: historyEndDate || undefined,
        page: 1,
        page_size: 40,
      })
      setHistoryItems(res.items)
      setHistoryTotal(res.total)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat nota.')
    } finally {
      setLoadingHistory(false)
    }
  }, [canViewPos, historyEndDate, historySearch, historyStartDate, historyStatus])

  const editSaleTotals = useMemo(() => {
    let subtotalCents = 0
    let totalHppCents = 0
    for (const r of editSaleRows) {
      const q = Math.max(0, Math.floor(Number(r.qtyInput || 0)))
      const pCents = toMoneyCents(r.unitPriceInput)
      const hCents = toMoneyCents(r.unitHppInput)
      subtotalCents += q * pCents
      totalHppCents += q * hCents
    }
    const discountCents = Math.min(subtotalCents, toMoneyCents(editSaleDiscount))
    const packingCents = editingSale?.has_shipping && editingSale.packing_payer !== 'vendor'
      ? toMoneyCents(editingSale.packing_fee)
      : 0
    const shippingCents = editingSale?.has_shipping && editingSale.shipping_payer !== 'vendor'
      ? toMoneyCents(editingSale.shipping_fee)
      : 0
    const dppCents = Math.max(0, subtotalCents - discountCents + packingCents)
    const isPkp = Boolean(editingSale?.is_pkp_applied)
    const taxRate = isPkp ? Number(editingSale?.tax_percent || 0) : 0
    const taxCents = isPkp ? Math.round((dppCents * taxRate) / 100) : 0
    const grandTotalCents = dppCents + taxCents + shippingCents
    const antiLoss = checkSaleAntiLoss(
      totalHppCents / 100,
      subtotalCents / 100,
      discountCents / 100,
    )
    return {
      subtotalCents,
      discountCents,
      taxCents,
      shippingCents,
      packingCents,
      grandTotalCents,
      antiLoss,
    }
  }, [editSaleDiscount, editSaleRows, editingSale])

  async function handleOpenEditSaleModal(sale: PosSaleDto) {
    if (loadingEditSaleId) return
    setLoadingEditSaleId(sale.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const detail = await getPosSaleDetail(sale.public_id)
      setEditingSale(detail)
      setEditSaleCustomerName(detail.customer_name || 'Walk-in Customer')
      setEditSaleWhatsapp(detail.customer_whatsapp || '')
      setEditSaleMethod(detail.payment_method)
      setEditSaleDiscount(
        Number(detail.discount_amount || 0) > 0
          ? String(detail.discount_amount).replace(/\.00$/, '')
          : '',
      )
      setEditSalePaid(
        Number(detail.paid_amount || 0) > 0
          ? String(detail.paid_amount).replace(/\.00$/, '')
          : '0',
      )
      setEditSaleDueDate(detail.due_date || defaultDueDate())
      setEditSaleNotes(detail.notes || '')
      setEditSaleRows(
        (detail.items || []).map((it) => ({
          rowKey: `${it.id}-${generateClientRequestId().slice(0, 6)}`,
          sourceMode: it.source_mode,
          koiItemId: it.koi_item_id ?? null,
          warehouseId: it.warehouse_id ?? null,
          itemName: it.item_name,
          qtyInput: String(it.qty || 1),
          unitPriceInput: String(it.unit_price || '').replace(/\.00$/, ''),
          unitHppInput: it.unit_hpp ? String(it.unit_hpp).replace(/\.00$/, '') : '0',
          sourceModule: it.source_module ?? null,
          sourceRefId: it.source_ref_id ?? null,
        })),
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka form edit nota.')
    } finally {
      setLoadingEditSaleId(null)
    }
  }

  async function handleSaveEditSale(e: FormEvent) {
    e.preventDefault()
    if (!editingSale || savingEditSale) return
    if (editSaleRows.length === 0) {
      setErrorMsg('Minimal harus ada 1 item pada nota penjualan.')
      return
    }
    const itemsPayload = editSaleRows.map((r) => {
      const qtyNum = Math.max(1, Math.floor(Number(r.qtyInput || 1)))
      const priceCents = toMoneyCents(r.unitPriceInput)
      const hppCents = toMoneyCents(r.unitHppInput)
      return {
        source_mode: r.sourceMode,
        koi_item_id: r.koiItemId,
        warehouse_id: r.warehouseId,
        item_name: r.itemName.trim(),
        qty: qtyNum,
        unit_price: centsToDecimalString(priceCents),
        unit_hpp:
          bootstrap?.can_view_cost || hppCents > 0 ? centsToDecimalString(hppCents) : undefined,
        use_existing_stock: r.sourceMode === 'direct' && r.sourceModule === 'warehouse',
        source_module: r.sourceModule ?? undefined,
        source_ref_id: r.sourceRefId ?? undefined,
      }
    })
    if (itemsPayload.some((it) => !it.item_name)) {
      setErrorMsg('Semua nama barang wajib diisi.')
      return
    }
    if (editSaleTotals.grandTotalCents <= 0) {
      setErrorMsg('Total penjualan wajib lebih besar dari Rp 0.')
      return
    }
    if (bootstrap?.can_view_cost && editSaleTotals.antiLoss.isLoss) {
      setErrorMsg(buildSaleAntiLossMessage(editSaleTotals.antiLoss.minTotalSales, true))
      return
    }
    const paidValCents =
      editSaleMethod === 'tempo' ? Math.max(0, toMoneyCents(editSalePaid)) : editSaleTotals.grandTotalCents
    if (editSaleMethod === 'tempo' && paidValCents >= editSaleTotals.grandTotalCents) {
      setErrorMsg('Untuk Tempo/Cicilan, DP wajib lebih kecil dari total nota.')
      return
    }

    setSavingEditSale(true)
    setErrorMsg('')
    try {
      const updated = await updatePosSale(editingSale.public_id, {
        customer_name: editSaleCustomerName.trim() || 'Walk-in Customer',
        customer_whatsapp: editSaleWhatsapp.trim() || null,
        shipping_fee: editingSale.shipping_fee || '0.00',
        packing_fee: editingSale.packing_fee || '0.00',
        has_shipping: Boolean(editingSale.has_shipping),
        shipping_payer: editingSale.shipping_payer || 'buyer',
        packing_payer: editingSale.packing_payer || 'buyer',
        shipping_provider: editingSale.shipping_provider ?? null,
        packing_name: editingSale.packing_name ?? null,
        discount_amount: centsToDecimalString(editSaleTotals.discountCents),
        payment_method: editSaleMethod,
        paid_amount:
          editSaleMethod === 'tempo'
            ? centsToDecimalString(paidValCents)
            : centsToDecimalString(editSaleTotals.grandTotalCents),
        due_date: editSaleMethod === 'tempo' ? editSaleDueDate || null : null,
        notes: editSaleNotes.trim() || null,
        items: itemsPayload,
      })
      setEditingSale(null)
      setExpandedHistorySaleId(null)
      setSuccessMsg(
        `Nota ${updated.invoice_number} berhasil diperbarui & stok/pembukuan sudah disesuaikan.`,
      )
      showNiatraToast(`Nota ${updated.invoice_number} diperbarui.`, 'info')
      await Promise.all([loadHistory(), loadBootstrap()])
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui nota penjualan.')
    } finally {
      setSavingEditSale(false)
    }
  }

  async function handleConfirmDeleteSale() {
    if (!deletingSale || confirmDeletingSale) return
    setConfirmDeletingSale(true)
    setErrorMsg('')
    try {
      const res = await deletePosSale(deletingSale.public_id)
      setDeletingSale(null)
      setExpandedHistorySaleId(null)
      setSuccessMsg(res.message)
      showNiatraToast(`Nota ${res.invoice_number} dihapus.`, 'info')
      await Promise.all([loadHistory(), loadBootstrap()])
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus nota penjualan.')
    } finally {
      setConfirmDeletingSale(false)
    }
  }

  useEffect(() => {
    const requestedTab = searchParams.get('tab')
    if (requestedTab === 'history' && activeTab !== 'history') {
      setActiveTab('history')
    } else if (requestedTab === 'cashier' && activeTab !== 'cashier') {
      setActiveTab('cashier')
    }
    const requestedItem = (searchParams.get('item') || '').trim()
    if (requestedItem && !directName) {
      setInputMode('direct')
      setDirectName(requestedItem)
    }
    const requestedCustomer = (searchParams.get('customer') || '').trim()
    if (requestedCustomer && customerName === 'Pelanggan Umum') {
      setCustomerName(requestedCustomer)
      setShowBuyerEditor(true)
    }
  }, [activeTab, customerName, directName, searchParams])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  useEffect(() => {
    if (!canViewPos || loadingBoot || activeTab !== 'cashier' || inputMode !== 'direct') return
    if (didInitialFocusRef.current) return
    didInitialFocusRef.current = true
    window.requestAnimationFrame(() => {
      smartSearchInputRef.current?.focus({ preventScroll: true })
    })
  }, [activeTab, canViewPos, inputMode, loadingBoot])

  useEffect(() => {
    if (!canViewPos || activeTab !== 'cashier') return
    const handleShortcutKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (
        barcodeScannerOpen ||
        duplicateScanState !== null ||
        qrisModalOpen ||
        activeReceiptSale !== null
      ) {
        return
      }
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        const keyLower = ev.key.toLowerCase()
        if (keyLower === 's') {
          ev.preventDefault()
          setInputMode('direct')
          window.requestAnimationFrame(() => {
            smartSearchInputRef.current?.focus({ preventScroll: true })
            smartSearchInputRef.current?.select()
          })
        } else if (keyLower === 'b') {
          ev.preventDefault()
          setBarcodeScannerOpen(true)
        }
      }
    }
    window.addEventListener('keydown', handleShortcutKeyDown)
    return () => window.removeEventListener('keydown', handleShortcutKeyDown)
  }, [
    activeReceiptSale,
    activeTab,
    barcodeScannerOpen,
    canViewPos,
    duplicateScanState,
    qrisModalOpen,
  ])

  useEffect(() => {
    if (activeTab === 'history') {
      void loadHistory()
    }
  }, [activeTab, loadHistory])

  useEffect(() => {
    if (!canViewPos) return
    const handleOnline = () => {
      void loadBootstrap()
      if (activeTab === 'history') {
        void loadHistory()
      }
    }
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) {
        handleOnline()
      }
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) {
        handleOnline()
      }
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [activeTab, canViewPos, loadBootstrap, loadHistory])

  const canViewCost = Boolean(bootstrap?.can_view_cost)

  const directHppNum = canViewCost ? Math.max(0, toMoneyCents(directHpp)) / 100 : 0
  const directPriceNum = Math.max(0, toMoneyCents(directPrice)) / 100
  const directAntiLoss = useMemo(
    () => checkItemAntiLoss(directHppNum, directPriceNum),
    [directHppNum, directPriceNum],
  )
  const hasDirectAntiLoss = directHppNum > 0 && directAntiLoss.isLoss
  const showDirectAntiLossAlert = hasDirectAntiLoss && directPrice.trim() !== ''

  const filteredCatalog = useMemo(() => {
    const list = bootstrap?.catalog_items ?? []
    const kw = catalogSearch.trim().toLowerCase()
    if (!kw) return list
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(kw) ||
        item.sku.toLowerCase().includes(kw) ||
        item.variety.toLowerCase().includes(kw),
    )
  }, [bootstrap, catalogSearch])

  const hasInvalidShippingDate = isArrivalDateBeforeShipping(
    hasShipping,
    shippingDate,
    estimatedArrivalDate,
  )

  const cartTotals = useMemo(() => {
    const subtotalCents = cart.reduce((acc, item) => acc + item.unitPriceCents * item.qty, 0)
    const rawDiscount = Math.max(0, toMoneyCents(discountInput))
    const discountCents = Math.min(rawDiscount, subtotalCents)
    const dppSalesCents = subtotalCents - discountCents
    const rawPackingCents = hasShipping ? Math.max(0, toMoneyCents(packingFeeInput)) : 0
    const rawShippingCents = hasShipping ? Math.max(0, toMoneyCents(shippingFeeInput)) : 0
    const packingCents = packingPayer === 'buyer' ? rawPackingCents : 0
    const shippingCents = shippingPayer === 'buyer' ? rawShippingCents : 0
    const vendorPackingCents = packingPayer === 'vendor' ? rawPackingCents : 0
    const vendorShippingCents = shippingPayer === 'vendor' ? rawShippingCents : 0
    const dppCents = dppSalesCents + packingCents

    const pkpEnabled = Boolean(
      bootstrap?.settings.is_pkp &&
        bootstrap?.settings.tax_enabled &&
        toMoneyCents(bootstrap?.settings.tax_percent) > 0,
    )
    const taxPercentNum = pkpEnabled ? Number(bootstrap?.settings.tax_percent || 0) : 0
    const taxCents = pkpEnabled ? Math.round((dppCents * taxPercentNum) / 100) : 0
    const grandTotalCents = dppCents + taxCents + shippingCents
    const paidCents =
      paymentMethod === 'tempo'
        ? Math.max(0, toMoneyCents(paidAmountInput))
        : grandTotalCents
    const remainingDebtCents =
      paymentMethod === 'tempo' ? Math.max(0, grandTotalCents - paidCents) : 0
    const totalQty = cart.reduce((acc, item) => acc + item.qty, 0)
    const totalHppCents = cart.reduce((acc, item) => acc + item.unitHppCents * item.qty, 0)

    return {
      subtotalCents,
      discountCents,
      rawPackingCents,
      rawShippingCents,
      packingCents,
      shippingCents,
      vendorPackingCents,
      vendorShippingCents,
      dppCents,
      pkpEnabled,
      taxPercentLabel: bootstrap?.settings.tax_percent || '0',
      taxCents,
      grandTotalCents,
      paidCents,
      remainingDebtCents,
      totalQty,
      totalHppCents,
    }
  }, [
    bootstrap,
    cart,
    discountInput,
    hasShipping,
    packingFeeInput,
    packingPayer,
    paidAmountInput,
    paymentMethod,
    shippingFeeInput,
    shippingPayer,
  ])

  const cartAntiLoss = useMemo(() => {
    const violatingLine = cart.find(
      (line) =>
        line.unitHppCents > 0 &&
        checkItemAntiLoss(line.unitHppCents / 100, line.unitPriceCents / 100).isLoss,
    )
    const saleCheck = checkSaleAntiLoss(
      cartTotals.totalHppCents / 100,
      cartTotals.subtotalCents / 100,
      cartTotals.discountCents / 100,
    )
    const isLoss = Boolean(violatingLine) || saleCheck.isLoss
    let message = ''
    if (violatingLine) {
      const lineRes = checkItemAntiLoss(
        violatingLine.unitHppCents / 100,
        violatingLine.unitPriceCents / 100,
      )
      message = canViewCost
        ? `Anti-Rugi: Harga '${violatingLine.itemName}' minimal Rp ${formatRupiahDot(lineRes.minPrice)} (untung >= 2%).`
        : buildItemAntiLossMessage(lineRes.minPrice, false)
    } else if (saleCheck.isLoss) {
      message = buildSaleAntiLossMessage(saleCheck.minTotalSales, canViewCost)
    }
    return {
      isLoss,
      message,
      marginPercent: saleCheck.marginPercent,
      minTotalSales: saleCheck.minTotalSales,
    }
  }, [canViewCost, cart, cartTotals.discountCents, cartTotals.subtotalCents, cartTotals.totalHppCents])

  function focusSmartSearch() {
    setActiveTab('cashier')
    setInputMode('direct')
    window.requestAnimationFrame(() => {
      const el = smartSearchInputRef.current
      if (el) {
        el.focus({ preventScroll: true })
        el.select()
      }
    })
  }

  function focusCartQtyInput(localKey: string) {
    setActiveCartLineKey(localKey)
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const deskEl = cartQtyRefs.current[`desk:${localKey}`]
        const mobEl = cartQtyRefs.current[`mob:${localKey}`]
        const targetEl =
          deskEl && deskEl.offsetParent !== null
            ? deskEl
            : mobEl && mobEl.offsetParent !== null
              ? mobEl
              : deskEl || mobEl
        if (targetEl) {
          targetEl.focus({ preventScroll: true })
          targetEl.select()
        }
      }, 16)
    })
  }

  function applyScannedOrMasterMatchToCart(
    match: BarcodeLookupMatchDto,
    scannedCode?: string | null,
  ) {
    setErrorMsg('')
    setUnregisteredBarcodeNotice(null)
    const priceCents = toMoneyCents(match.sell_price)
    const hppCents = canViewCost && match.unit_cost ? toMoneyCents(match.unit_cost) : 0
    const linkWarehouse = !scanDirectNoWarehouse && match.use_existing_stock

    if (priceCents <= 0) {
      setDirectName(match.item_name)
      setDirectQty('1')
      setDirectHpp(hppCents > 0 ? String(Math.round(hppCents / 100)) : '')
      setDirectPrice('')
      setDirectStockLink(
        linkWarehouse
          ? {
              sourceMode: match.match_source === 'koi_catalog' ? 'catalog' : 'direct',
              koiItemPublicId: match.koi_item_public_id,
              warehousePublicId: match.warehouse_public_id,
              sourceModule: match.source_module,
              sourceRefId: match.source_ref_id,
              useExistingStock: match.match_source !== 'koi_catalog',
              maxStock: match.available_qty,
              badge: `Hasil Scan (${match.warehouse_name || 'Gudang'}) · Sisa ${match.available_qty} ${match.unit_label}`,
            }
          : null,
      )
      setSuccessMsg(`Item "${match.item_name}" ditemukan. Isi HET / Harga Jual lalu tambah ke nota.`)
      window.requestAnimationFrame(() => {
        const priceEl = document.querySelector<HTMLInputElement>(
          '[data-testid="pos-direct-price-input"]',
        )
        priceEl?.focus()
        priceEl?.select()
      })
      return
    }

    let resolvedKey = ''
    const existingMatch = cart.find(
      (c) =>
        (linkWarehouse && match.koi_item_public_id && c.koiItemPublicId === match.koi_item_public_id) ||
        (scannedCode && c.barcode && c.barcode.toLowerCase() === scannedCode.toLowerCase() &&
          c.itemName.trim().toLowerCase() === match.item_name.trim().toLowerCase()) ||
        (c.itemName.trim().toLowerCase() === match.item_name.trim().toLowerCase() &&
          c.unitPriceCents === priceCents),
    )

    if (existingMatch) {
      if (
        linkWarehouse &&
        match.available_qty > 0 &&
        existingMatch.qty >= match.available_qty
      ) {
        setErrorMsg(`Stok '${match.item_name}' maksimal ${match.available_qty} ${match.unit_label}.`)
        focusCartQtyInput(existingMatch.localKey)
        return
      }
      resolvedKey = existingMatch.localKey
      setCart((prev) =>
        prev.map((c) => (c.localKey === existingMatch.localKey ? { ...c, qty: c.qty + 1 } : c)),
      )
      setCartQtyDrafts((prev) => {
        const next = { ...prev }
        delete next[existingMatch.localKey]
        return next
      })
    } else {
      resolvedKey =
        linkWarehouse && match.koi_item_public_id
          ? `cat-${match.koi_item_public_id}`
          : `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setCart((prev) => [
        ...prev,
        {
          localKey: resolvedKey,
          sourceMode: linkWarehouse && match.koi_item_public_id ? 'catalog' : 'direct',
          koiItemPublicId: linkWarehouse ? match.koi_item_public_id : null,
          maxStock: linkWarehouse && match.available_qty > 0 ? match.available_qty : null,
          warehousePublicId: linkWarehouse ? match.warehouse_public_id : null,
          sourceModule: linkWarehouse ? match.source_module : 'core',
          sourceRefId: linkWarehouse ? match.source_ref_id : null,
          useExistingStock: Boolean(linkWarehouse && !match.koi_item_public_id),
          itemName: match.item_name,
          qty: 1,
          unitLabel: match.unit_label || 'pcs',
          unitHppCents: hppCents,
          unitPriceCents: priceCents,
          itemCode: match.match_source === 'master_item' ? match.sku_or_code || null : null,
          barcode: scannedCode || match.barcode || null,
        },
      ])
    }

    setClientRequestId(generateClientRequestId())
    setDirectName('')
    setDirectQty('1')
    setDirectUnit('pcs')
    setDirectHpp('')
    setDirectPrice('')
    setDirectBarcode(null)
    setDirectItemCode(null)
    setDirectStockLink(null)
    setSuccessMsg(
      scannedCode
        ? `${match.item_name} (${linkWarehouse ? 'Potong Gudang' : 'Penjualan Langsung'}). Ketik Qty atau klik Ubah harga, lalu Enter untuk cari/scan lagi.`
        : `${match.item_name} ditambahkan ke nota.`,
    )
    focusCartQtyInput(resolvedKey)
  }

  async function handleBarcodeScanLookup(rawCode: string, _detectedFmt?: string) {
    const clean = normalizeBarcodeInput(rawCode)
    if (!clean || barcodeLookupBusy) return
    setBarcodeLookupBusy(true)
    setErrorMsg('')
    setUnregisteredBarcodeNotice(null)
    try {
      const res = await lookupPosBarcode(clean)
      if (res.matches.length === 0) {
        setUnregisteredBarcodeNotice({ code: clean })
        focusSmartSearch()
        return
      }
      if (res.duplicate_barcode || res.matches.length > 1) {
        setDuplicateScanState({
          code: res.code || clean,
          detectedFormat: res.detected_format,
          matches: res.matches,
        })
        return
      }
      applyScannedOrMasterMatchToCart(res.matches[0], res.code || clean)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencari barcode barang.')
    } finally {
      setBarcodeLookupBusy(false)
    }
  }

  function handleSmartMasterItemSelect(item: MasterItemLookupDto) {
    const sellCents = toMoneyCents(item.default_sell_price)
    const hppCents = canViewCost && item.default_cost_price ? toMoneyCents(item.default_cost_price) : 0
    if (sellCents > 0) {
      applyScannedOrMasterMatchToCart(
        {
          match_source: 'master_item',
          public_id: item.public_id,
          koi_item_public_id: null,
          warehouse_public_id: null,
          warehouse_name: 'Master Barang',
          item_name: item.name,
          sku_or_code: item.item_code,
          barcode: item.barcode ?? item.item_code ?? null,
          barcode_format: item.barcode_format ?? null,
          unit_label: item.unit_label || 'pcs',
          available_qty: item.default_stock_qty,
          sell_price: item.default_sell_price,
          unit_cost: item.default_cost_price,
          source_module: 'core',
          source_ref_id: null,
          use_existing_stock: false,
        },
        item.barcode ?? item.item_code ?? null,
      )
      return
    }
    setDirectName(item.name)
    setDirectUnit(item.unit_label || 'pcs')
    setDirectBarcode(item.barcode || null)
    setDirectItemCode(item.item_code || null)
    if (hppCents > 0) setDirectHpp(String(Math.round(hppCents / 100)))
    window.requestAnimationFrame(() => {
      const priceEl = document.querySelector<HTMLInputElement>(
        '[data-testid="pos-direct-price-input"]',
      )
      priceEl?.focus()
      priceEl?.select()
    })
  }

  function handleAddDirectItem(event: React.FormEvent) {
    event.preventDefault()
    setErrorMsg('')
    const trimmedName = directName.trim()
    const qtyNum = Math.max(1, parseInt(directQty, 10) || 1)
    const priceCents = toMoneyCents(directPrice)
    const hppCents = canViewCost ? Math.max(0, toMoneyCents(directHpp)) : 0

    if (!trimmedName) {
      setErrorMsg('Nama barang / jasa wajib diisi.')
      return
    }
    if (priceCents <= 0) {
      setErrorMsg('HET / harga jual wajib lebih besar dari Rp 0.')
      return
    }
    if (hasDirectAntiLoss) {
      setErrorMsg(buildItemAntiLossMessage(directAntiLoss.minPrice, canViewCost))
      return
    }
    if (directStockLink?.maxStock !== null && directStockLink && qtyNum > directStockLink.maxStock) {
      setErrorMsg(`Stok '${trimmedName}' di gudang/panen tersisa ${directStockLink.maxStock}.`)
      return
    }

    const newLocalKey = `direct-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setCart((prev) => [
      ...prev,
      {
        localKey: newLocalKey,
        sourceMode: directStockLink ? directStockLink.sourceMode : 'direct',
        koiItemPublicId: directStockLink ? directStockLink.koiItemPublicId : null,
        maxStock: directStockLink ? directStockLink.maxStock : null,
        warehousePublicId: directStockLink ? directStockLink.warehousePublicId : null,
        sourceModule: directStockLink ? directStockLink.sourceModule : 'core',
        sourceRefId: directStockLink ? directStockLink.sourceRefId : null,
        useExistingStock: directStockLink ? directStockLink.useExistingStock : false,
        itemName: trimmedName,
        qty: qtyNum,
        unitLabel: directUnit.trim() || 'pcs',
        unitHppCents: hppCents,
        unitPriceCents: priceCents,
        attachmentUrl: directAttachmentUrl,
        itemCode: directItemCode || null,
        barcode: directBarcode || null,
        isListedOnline: directListedOnline,
      },
    ])
    setClientRequestId(generateClientRequestId())
    setDirectName('')
    setDirectQty('1')
    setDirectUnit('pcs')
    setDirectHpp('')
    setDirectPrice('')
    setDirectBarcode(null)
    setDirectItemCode(null)
    setDirectAttachmentUrl(null)
    setDirectListedOnline(true)
    setDirectStockLink(null)
    focusCartQtyInput(newLocalKey)
  }

  function handleDirectStockAction(choice: StockChoiceResult) {
    if (choice.action === 'new_item' || !choice.stockItem) {
      setDirectStockLink(null)
      return
    }
    const st = choice.stockItem
    setDirectName(st.item_name)
    setDirectUnit(st.unit_label || 'pcs')
    if (st.unit_cost && canViewCost) {
      setDirectHpp(String(Math.round(Number(st.unit_cost))))
    }
    if (st.sell_price && Number(st.sell_price) > 0) {
      setDirectPrice(String(Math.round(Number(st.sell_price))))
    }
    setDirectStockLink({
      sourceMode: st.stock_source === 'koi_catalog' ? 'catalog' : 'direct',
      koiItemPublicId: st.koi_item_public_id,
      warehousePublicId: st.warehouse_public_id,
      sourceModule: st.source_module,
      sourceRefId: st.source_ref_id,
      useExistingStock: st.stock_source === 'warehouse_stock',
      maxStock: st.available_qty,
      badge: `Terhubung: ${st.source_badge} (${st.warehouse_name || 'Gudang'}) · Sisa ${st.available_qty} ${st.unit_label}`,
    })
  }

  function handleAddCatalogItem(item: PosBootstrapCatalogItem) {
    setErrorMsg('')
    const priceCents = toMoneyCents(item.promo_price ?? item.sell_price)
    const hppCents = canViewCost && item.cost_price ? toMoneyCents(item.cost_price) : 0
    const targetLocalKey = `cat-${item.public_id}`

    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.sourceMode === 'catalog' && c.koiItemPublicId === item.public_id,
      )
      if (idx >= 0) {
        const existing = prev[idx]
        if (existing.qty >= item.stock_qty) {
          setErrorMsg(`Stok '${item.name}' maksimal ${item.stock_qty} ekor.`)
          return prev
        }
        const updated = [...prev]
        updated[idx] = { ...existing, qty: existing.qty + 1 }
        return updated
      }
      return [
        ...prev,
        {
          localKey: targetLocalKey,
          sourceMode: 'catalog',
          koiItemPublicId: item.public_id,
          maxStock: item.stock_qty,
          warehousePublicId: null,
          itemName: item.name,
          qty: 1,
          unitHppCents: hppCents,
          unitPriceCents: priceCents,
        },
      ]
    })
    setCartQtyDrafts((prev) => {
      const next = { ...prev }
      delete next[targetLocalKey]
      return next
    })
    setClientRequestId(generateClientRequestId())
    focusCartQtyInput(targetLocalKey)
  }

  function handleCartQtyChange(localKey: string, delta: number) {
    setErrorMsg('')
    setCartQtyDrafts((prev) => {
      const next = { ...prev }
      delete next[localKey]
      return next
    })
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.localKey !== localKey) return line
          const nextQty = line.qty + delta
          if (nextQty <= 0) return null
          if (line.maxStock !== null && nextQty > line.maxStock) {
            setErrorMsg(`Stok '${line.itemName}' tersisa ${line.maxStock}.`)
            return line
          }
          return { ...line, qty: nextQty }
        })
        .filter((x): x is CartLineItem => x !== null),
    )
    setClientRequestId(generateClientRequestId())
  }

  function handleCartQtyDirectInput(localKey: string, rawInput: string) {
    const digitsOnly = rawInput.replace(/[^\d]/g, '')
    setCartQtyDrafts((prev) => ({ ...prev, [localKey]: digitsOnly }))
    if (digitsOnly === '') return
    const parsed = parseInt(digitsOnly, 10)
    if (!Number.isFinite(parsed) || parsed <= 0) return

    setErrorMsg('')
    setCart((prev) =>
      prev.map((line) => {
        if (line.localKey !== localKey) return line
        if (line.maxStock !== null && parsed > line.maxStock) {
          setErrorMsg(`Stok '${line.itemName}' tersisa ${line.maxStock}.`)
          return { ...line, qty: line.maxStock }
        }
        return { ...line, qty: parsed }
      }),
    )
    setClientRequestId(generateClientRequestId())
  }

  function handleCartQtyBlur(localKey: string) {
    const raw = cartQtyDrafts[localKey]
    if (raw === undefined) return
    const parsed = parseInt(raw, 10)
    setCartQtyDrafts((prev) => {
      const next = { ...prev }
      delete next[localKey]
      return next
    })
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setCart((prev) =>
        prev.map((line) => (line.localKey === localKey ? { ...line, qty: 1 } : line)),
      )
    }
  }

  function handleCartPriceChange(localKey: string, rawDigits: string) {
    setErrorMsg('')
    const nextPriceCents = Math.max(0, toMoneyCents(rawDigits))
    setCart((prev) =>
      prev.map((line) =>
        line.localKey === localKey ? { ...line, unitPriceCents: nextPriceCents } : line,
      ),
    )
    setClientRequestId(generateClientRequestId())
  }

  function resetTransactionForm() {
    setCart([])
    setClientRequestId(generateClientRequestId())
    setDirectBarcode(null)
    setDirectItemCode(null)
    setDirectUnit('pcs')
    setCustomerPublicId(null)
    setCustomerName('Pelanggan Umum')
    setMatchedCustomerCredit(null)
    setCustomerWhatsapp('')
    setShippingAddress('')
    setShowBuyerEditor(false)
    setShowShippingAccordion(false)
    setHasShipping(false)
    setShippingProvider('')
    setShippingFeeInput('0')
    setShippingPayer('buyer')
    setPackingName('')
    setPackingFeeInput('0')
    setPackingPayer('buyer')
    setEstimatedShippingDays('')
    setShippingDate(getTodayLocalIsoDate())
    setEstimatedArrivalDate('')
    setShippingReceiptUrl(null)
    setDiscountInput('0')
    setPaidAmountInput('0')
    setNotes('')
    setPaymentProofUrl(null)
    setDueDate(defaultDueDate())
    if (bootstrap?.active_payment_methods.length) {
      setPaymentMethod(
        bootstrap.active_payment_methods.includes('cash')
          ? 'cash'
          : bootstrap.active_payment_methods[0],
      )
    }
  }

  async function handleSubmitSale() {
    if (!canCreateSale || submittingSale) return
    setErrorMsg('')
    setSuccessMsg('')

    if (cart.length === 0) {
      setErrorMsg('Tambahkan minimal 1 item ke nota terlebih dahulu.')
      return
    }
    if (cartAntiLoss.isLoss) {
      setErrorMsg(cartAntiLoss.message || buildSaleAntiLossMessage(cartAntiLoss.minTotalSales, canViewCost))
      return
    }
    if (hasInvalidShippingDate) {
      setErrorMsg('Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman.')
      return
    }
    if (shippingImageBusy || paymentProofBusy) {
      setErrorMsg('Tunggu proses kompresi gambar selesai terlebih dahulu.')
      return
    }
    if (cartTotals.grandTotalCents <= 0) {
      setErrorMsg('Total transaksi wajib lebih besar dari Rp 0.')
      return
    }
    if (paymentMethod === 'tempo' && cartTotals.paidCents >= cartTotals.grandTotalCents) {
      setErrorMsg('Pada metode Tempo/DP, nominal DP harus lebih kecil dari Grand Total.')
      return
    }

    setSubmittingSale(true)
    try {
      const created = await createPosSale({
        client_request_id: clientRequestId,
        customer_public_id: customerPublicId,
        customer_name: customerName.trim() || 'Pelanggan Umum',
        customer_whatsapp: customerWhatsapp.trim() || null,
        shipping_recipient_name: hasShipping
          ? customerName.trim() || 'Pelanggan Umum'
          : null,
        shipping_recipient_phone: hasShipping
          ? customerWhatsapp.trim() || null
          : null,
        shipping_address: hasShipping ? shippingAddress.trim() || null : null,
        has_shipping: hasShipping,
        shipping_provider: hasShipping ? shippingProvider.trim() || null : null,
        shipping_fee: centsToDecimalString(cartTotals.rawShippingCents),
        shipping_payer: shippingPayer,
        packing_name: hasShipping ? packingName.trim() || null : null,
        packing_fee: centsToDecimalString(cartTotals.rawPackingCents),
        packing_payer: packingPayer,
        estimated_shipping_days:
          hasShipping && estimatedShippingDays.trim() !== ''
            ? Number(estimatedShippingDays)
            : null,
        shipping_date: hasShipping && shippingDate ? shippingDate : null,
        estimated_arrival_date:
          hasShipping && estimatedArrivalDate ? estimatedArrivalDate : null,
        shipping_receipt_url: hasShipping ? shippingReceiptUrl : null,
        discount_amount: centsToDecimalString(cartTotals.discountCents),
        payment_method: paymentMethod,
        dp_payment_channel: paymentMethod === 'tempo' ? dpChannel : null,
        payment_account_public_id:
          paymentMethod === 'transfer' || (paymentMethod === 'tempo' && dpChannel === 'transfer')
            ? selectedAccountPublicId || null
            : null,
        paid_amount:
          paymentMethod === 'tempo'
            ? centsToDecimalString(cartTotals.paidCents)
            : centsToDecimalString(cartTotals.grandTotalCents),
        due_date: paymentMethod === 'tempo' ? dueDate || null : null,
        notes: notes.trim() || null,
        attachment_url:
          (paymentMethod === 'qris' ||
          paymentMethod === 'transfer' ||
          (paymentMethod === 'tempo' &&
            (dpChannel === 'qris' || dpChannel === 'transfer') &&
            cartTotals.paidCents > 0)
            ? paymentProofUrl
            : null) ||
          cart.find((line) => Boolean(line.attachmentUrl))?.attachmentUrl ||
          null,
        items: cart.map((line) => ({
          source_mode: line.sourceMode,
          koi_item_public_id: line.koiItemPublicId,
          warehouse_public_id: line.warehousePublicId,
          item_code: line.itemCode ?? null,
          barcode: line.barcode ?? null,
          unit_label: line.unitLabel ?? null,
          item_name: line.itemName,
          qty: line.qty,
          unit_hpp:
            line.sourceMode === 'direct' && canViewCost
              ? centsToDecimalString(line.unitHppCents)
              : line.sourceMode === 'direct'
                ? '0.00'
                : null,
          unit_price: centsToDecimalString(line.unitPriceCents),
          attachment_url: line.attachmentUrl ?? null,
          source_module: line.sourceModule ?? null,
          source_ref_id: line.sourceRefId ?? null,
          use_existing_stock: Boolean(line.useExistingStock),
          is_listed_online: line.isListedOnline ?? true,
        })),
      })

      setMobilePaySheetOpen(false)
      setReceiptPrimaryAction('new')
      setActiveReceiptSale(created)
      if (created.offline_queued) {
        resetTransactionForm()
        setSuccessMsg(
          `Nota ${created.invoice_number} tersimpan offline di HP & siap dicetak thermal. Akan disinkronkan saat online.`,
        )
      } else {
        setSuccessMsg(`Nota ${created.invoice_number} tersimpan dan dijurnal otomatis ke SAK.`)
        await loadBootstrap()
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan transaksi. Anda dapat mencoba tekan Simpan lagi.',
      )
    } finally {
      setSubmittingSale(false)
    }
  }

  async function openHistoryReceipt(publicId: string) {
    setErrorMsg('')
    try {
      const detail = await getPosSaleDetail(publicId)
      setReceiptPrimaryAction('close')
      setActiveReceiptSale(detail)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka detail nota.')
    }
  }

  async function openHistoryShippingLabel(publicId: string) {
    setErrorMsg('')
    try {
      const detail = await getPosSaleDetail(publicId)
      setShippingLabelSale(detail)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat resi pengiriman A5.',
      )
    }
  }

  async function handleDirectThermalPrintFromHistory(sale: PosSaleDto) {
    if (printingHistorySaleId) return
    setErrorMsg('')
    setSuccessMsg('')
    setPrintingHistorySaleId(sale.public_id)
    try {
      let fullSale = sale
      if (!sale.items || sale.items.length === 0) {
        try {
          fullSale = await getPosSaleDetail(sale.public_id)
        } catch {
          fullSale = sale
        }
      }
      const payload = buildThermalReceiptPayloadFromSale(
        fullSale,
        bootstrap?.settings ?? null,
        user?.tenant?.public_id || user?.tenant_id || null,
      )
      const mode = triggerDirectThermalPrintNoPreview(payload, (res) => {
        setPrintingHistorySaleId(null)
        if (res.success) {
          const printerLabel = res.printerName || 'Printer Thermal'
          const pingInfo = res.pingMs > 0 ? ` (Ping ${res.pingMs} ms)` : ''
          setSuccessMsg(
            `Struk ${fullSale.invoice_number} berhasil dicetak ke ${printerLabel}${pingInfo}.`,
          )
        } else {
          setErrorMsg(res.message)
        }
      })
      if (mode === 'android') {
        setSuccessMsg(
          `Mengirim struk ${fullSale.invoice_number} langsung ke printer thermal...`,
        )
      }
    } catch (err) {
      setPrintingHistorySaleId(null)
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mencetak struk thermal langsung.',
      )
    }
  }

  function renderCartAndPaymentPanel(inSheet: boolean) {
    const activeMethods = bootstrap?.active_payment_methods ?? ['cash']
    const payAccounts = bootstrap?.payment_accounts ?? []
    const activeQrisUrl =
      bootstrap?.settings.qris_image_url || user?.tenant?.qris_image_url || null
    const selectedPayAcc =
      payAccounts.find((acc) => acc.public_id === selectedAccountPublicId) ?? payAccounts[0] ?? null
    const effectiveChannel = paymentMethod === 'tempo' ? dpChannel : paymentMethod
    const activeBankName =
      selectedPayAcc?.bank_name ||
      bootstrap?.settings.bank_name ||
      user?.tenant?.bank_name ||
      null
    const activeBankNumber =
      selectedPayAcc?.account_number ||
      bootstrap?.settings.bank_account_number ||
      user?.tenant?.bank_account_number ||
      null
    const activeBankHolder =
      selectedPayAcc?.account_holder ||
      bootstrap?.settings.bank_account_holder ||
      user?.tenant?.bank_account_holder ||
      null

    return (
      <div className="flex flex-col gap-2.5">
        {/* Daftar Item Keranjang */}
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="pond-meta font-bold uppercase text-[var(--blue-deep)]">
              Keranjang Nota ({cartTotals.totalQty} item)
            </span>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([])
                  setClientRequestId(generateClientRequestId())
                }}
                className="pond-meta font-bold text-[var(--danger)]"
              >
                Kosongkan
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <p className="pond-body py-2 text-center text-[var(--text-muted)]">
              Belum ada item. Tambah dari Input Langsung atau Katalog.
            </p>
          ) : (
            <div className="flex max-h-[210px] flex-col gap-1.5 overflow-y-auto overscroll-contain">
              {cart.map((line) => {
                const lineLoss =
                  line.unitHppCents > 0
                    ? checkItemAntiLoss(line.unitHppCents / 100, line.unitPriceCents / 100)
                    : null
                const isEditingLine = editingPriceKey === line.localKey
                const isActiveLine = activeCartLineKey === line.localKey
                const qtyVal = cartQtyDrafts[line.localKey] ?? String(line.qty)
                return (
                  <div
                    key={line.localKey}
                    className={`rounded-[10px] border px-2 py-1.5 transition ${
                      lineLoss?.isLoss
                        ? 'border-[#EF4444]/60 bg-[#FEE2E2]/35'
                        : isActiveLine
                          ? 'border-[#0A6EBD] bg-[#EFF8FD] shadow-[0_0_0_2px_rgba(46,197,230,0.22)]'
                          : 'border-[var(--border)] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-bold text-[var(--blue-navy-text)]">
                          {line.itemName}
                        </p>
                        <p className="pond-meta text-[var(--text-muted)]">
                          {formatRupiah(line.unitPriceCents / 100)} x {line.qty}
                          {line.unitLabel ? ` ${line.unitLabel}` : ''} ={' '}
                          <strong className="text-[var(--blue-deep)]">
                            {formatRupiah((line.unitPriceCents * line.qty) / 100)}
                          </strong>
                          {canCreateSale && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingPriceKey((prev) =>
                                  prev === line.localKey ? null : line.localKey,
                                )
                              }
                              className="ml-1.5 font-bold text-[#0A6EBD] underline"
                            >
                              {isEditingLine ? 'Tutup' : 'Ubah harga'}
                            </button>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCartQtyChange(line.localKey, -1)}
                          aria-label={`Kurangi ${line.itemName}`}
                          className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[14px] font-bold"
                        >
                          -
                        </button>
                        <input
                          ref={(el) => {
                            cartQtyRefs.current[`${inSheet ? 'mob' : 'desk'}:${line.localKey}`] = el
                          }}
                          type="number"
                          min={1}
                          inputMode="numeric"
                          aria-label={`Jumlah Qty ${line.itemName}`}
                          data-testid={`pos-cart-qty-input-${line.localKey}`}
                          value={qtyVal}
                          onFocus={(e) => {
                            setActiveCartLineKey(line.localKey)
                            e.currentTarget.select()
                          }}
                          onChange={(e) => handleCartQtyDirectInput(line.localKey, e.target.value)}
                          onBlur={() => handleCartQtyBlur(line.localKey)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              handleCartQtyBlur(line.localKey)
                              focusSmartSearch()
                            }
                          }}
                          className={`h-[32px] w-[52px] rounded-[8px] border text-center text-[12.5px] font-extrabold outline-none focus:border-[#0A6EBD] focus:ring-2 focus:ring-[#2EC5E6]/40 ${
                            isActiveLine
                              ? 'border-[#0A6EBD] bg-white text-[#063A5E]'
                              : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => handleCartQtyChange(line.localKey, 1)}
                          aria-label={`Tambah ${line.itemName}`}
                          className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--aqua-soft)] text-[14px] font-bold text-[var(--blue-deep)]"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {isEditingLine && (
                      <div className="mt-1.5 border-t border-[var(--border-soft)] pt-1.5">
                        <RupiahInput
                          autoFocus
                          testId={`pos-cart-price-input-${line.localKey}`}
                          value={String(Math.round(line.unitPriceCents / 100))}
                          onChange={(raw) => handleCartPriceChange(line.localKey, raw)}
                          placeholder="Harga jual"
                          className="min-h-[34px]"
                        />
                      </div>
                    )}
                    {lineLoss?.isLoss && (
                      <p className="mt-1 rounded-[6px] bg-[#FEE2E2] px-2 py-0.5 text-[10.5px] font-bold text-[#EF4444]">
                        {buildItemAntiLossMessage(lineLoss.minPrice, canViewCost)}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Ringkasan Total Real-time */}
        <div className="rounded-[12px] border border-[var(--border)] bg-white p-2.5 text-[12px]">
          <div className="flex justify-between py-0.5 text-[var(--text-muted)]">
            <span>Subtotal Item</span>
            <span>{formatRupiah(cartTotals.subtotalCents / 100)}</span>
          </div>
          {cartTotals.discountCents > 0 && (
            <div className="flex justify-between py-0.5 text-[var(--danger)]">
              <span>Diskon</span>
              <span>-{formatRupiah(cartTotals.discountCents / 100)}</span>
            </div>
          )}
          {cartTotals.packingCents > 0 && (
            <div className="flex justify-between py-0.5 text-[var(--text-muted)]">
              <span>Biaya Packing</span>
              <span>{formatRupiah(cartTotals.packingCents / 100)}</span>
            </div>
          )}
          <div className="flex justify-between py-0.5 text-[var(--text-muted)]">
            <span>DPP Penjualan (Non-Ongkir)</span>
            <span className="font-semibold text-[var(--blue-navy-text)]">
              {formatRupiah(cartTotals.dppCents / 100)}
            </span>
          </div>
          {cartTotals.pkpEnabled && (
            <div className="flex justify-between py-0.5 text-[var(--blue-pond)]">
              <span>PPN ({cartTotals.taxPercentLabel}%)</span>
              <span className="font-bold">{formatRupiah(cartTotals.taxCents / 100)}</span>
            </div>
          )}
          {cartTotals.shippingCents > 0 && (
            <div className="flex justify-between py-0.5 text-[var(--text-muted)]">
              <span>Titipan Ongkir (Pembeli)</span>
              <span>{formatRupiah(cartTotals.shippingCents / 100)}</span>
            </div>
          )}
          {(cartTotals.vendorShippingCents > 0 || cartTotals.vendorPackingCents > 0) && (
            <div className="flex justify-between py-0.5 text-[11px] font-semibold text-[#0A6EBD]">
              <span>Ditanggung Vendor (Non-Tagihan)</span>
              <span>
                {formatRupiah(
                  (cartTotals.vendorShippingCents + cartTotals.vendorPackingCents) / 100,
                )}
              </span>
            </div>
          )}
          <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border)] pt-1.5">
            <span className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
              Grand Total
            </span>
            <span className="text-[18px] font-extrabold text-[var(--blue-deep)]">
              {formatRupiah(cartTotals.grandTotalCents / 100)}
            </span>
          </div>
        </div>

        {/* Metode Pembayaran */}
        <div className="flex flex-col gap-2">
          <p className="pond-meta font-bold uppercase text-[var(--text-muted)]">
            Metode Pembayaran
          </p>
          <div className="grid grid-cols-2 gap-[6px] sm:grid-cols-4 lg:grid-cols-2">
            {activeMethods.map((method) => {
              const selected = paymentMethod === method
              return (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`anim-bounce-btn min-h-[38px] rounded-[10px] border px-2 text-[12px] font-bold ${
                    selected
                      ? 'border-[var(--blue-pond)] bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                      : 'border-[var(--border)] bg-white text-[var(--text-muted)]'
                  }`}
                >
                  {paymentMethodLabel(method)}
                </button>
              )
            })}
          </div>

          {(paymentMethod === 'transfer' ||
            (paymentMethod === 'tempo' && dpChannel === 'transfer')) &&
            payAccounts.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">
                  Pilih Rekening Bank Tujuan:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {payAccounts.map((acc) => {
                    const active = selectedAccountPublicId === acc.public_id
                    return (
                      <button
                        key={acc.public_id}
                        type="button"
                        onClick={() => setSelectedAccountPublicId(acc.public_id)}
                        className={`pond-chip border px-2.5 py-1 text-[11px] font-bold ${
                          active
                            ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                            : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                        }`}
                      >
                        {acc.bank_name} · {acc.account_number}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

          {(effectiveChannel === 'transfer' ||
            effectiveChannel === 'qris' ||
            effectiveChannel === 'payment_gateway') && (
            <PaymentChannelInfoBox
              method={effectiveChannel}
              qrisImageUrl={activeQrisUrl}
              bankName={activeBankName}
              bankAccountNumber={activeBankNumber}
              bankAccountHolder={activeBankHolder}
              paymentGateways={
                bootstrap?.active_payment_gateways ||
                user?.tenant?.active_payment_gateways ||
                null
              }
              amount={
                paymentMethod === 'tempo'
                  ? Number(paidAmountInput) || cartTotals.grandTotalCents / 100
                  : cartTotals.grandTotalCents / 100
              }
              farmName={bootstrap?.settings.farm_name || user?.tenant?.name}
              customerName={customerName}
              customerWhatsapp={customerWhatsapp}
              onZoomQris={() => setQrisModalOpen(true)}
              compact
              proofAttachmentUrl={paymentProofUrl}
              onProofAttachmentChange={
                paymentMethod === 'qris' ||
                paymentMethod === 'transfer' ||
                (paymentMethod === 'tempo' &&
                  (dpChannel === 'qris' || dpChannel === 'transfer') &&
                  Number(paidAmountInput) > 0)
                  ? setPaymentProofUrl
                  : undefined
              }
              onProofProcessingChange={setPaymentProofBusy}
              proofTestId="pos-payment-proof-picker"
            />
          )}

          {paymentMethod === 'tempo' && (
            <div className="grid grid-cols-1 gap-2 rounded-[12px] border border-[var(--warning)]/40 bg-[var(--warning-bg)]/50 p-2.5">
              <div>
                <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nominal DP / Dibayar Sekarang
                </label>
                <RupiahInput
                  value={paidAmountInput}
                  onChange={setPaidAmountInput}
                  placeholder="0"
                  className="mt-0.5 min-h-[40px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Kanal DP
                  </label>
                  <select
                    value={dpChannel}
                    onChange={(e) => setDpChannel(e.target.value as SaleDpChannel)}
                    className="pond-input mt-0.5 w-full px-2"
                  >
                    <option value="cash">Tunai</option>
                    <option value="transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                    <option value="payment_gateway">Payment Gateway</option>
                  </select>
                </div>
                <div>
                  <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Jatuh Tempo
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="pond-input mt-0.5 w-full px-2"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--warning)]/30 pt-1 text-[12px]">
                <span className="font-semibold text-[#B45309]">Sisa Piutang / Kasbon</span>
                <span className="font-extrabold text-[var(--danger)]">
                  {formatRupiah(cartTotals.remainingDebtCents / 100)}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan nota (opsional, misal catatan kirim / garansi)"
              className="pond-input w-full px-2.5"
            />
            <VoiceMicButton
              value={notes}
              onChange={setNotes}
              label="Dikte Catatan Nota"
            />
          </div>

          {cart.length > 0 && cartAntiLoss.isLoss && (
            <div
              role="alert"
              data-testid="pos-checkout-antiloss-alert"
              className="rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-2 text-[11.5px] font-bold text-[#EF4444]"
            >
              {cartAntiLoss.message}
            </div>
          )}

          <button
            type="button"
            data-testid="pos-submit-sale-btn"
            disabled={
              submittingSale ||
              cart.length === 0 ||
              !canCreateSale ||
              cartAntiLoss.isLoss ||
              hasInvalidShippingDate ||
              shippingImageBusy ||
              paymentProofBusy
            }
            onClick={() => void handleSubmitSale()}
            className="pond-btn-primary anim-bounce-btn w-full min-h-[44px] px-4 text-[13.5px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {submittingSale
              ? 'Menyimpan & Menjurnal SAK...'
              : canCreateSale
                ? `Simpan & Selesaikan (${formatRupiah(cartTotals.grandTotalCents / 100)})`
                : 'Hanya Mode Lihat (Tidak Ada Izin Kasir)'}
          </button>

          {inSheet && (
            <button
              type="button"
              onClick={() => setMobilePaySheetOpen(false)}
              className="pond-btn-secondary anim-bounce-btn w-full min-h-[40px] text-[12px]"
            >
              Kembali Edit Nota
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <AppShell title={modeLabels.posMenu} subtitle="Sales-First & Struk WA">
      {!canViewPos ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title={`Menu ${modeLabels.posMenu} Tidak Dibuka`}
          message={`Peran akun Anda belum memiliki izin melihat ${modeLabels.posMenu}. Hubungi Owner usaha untuk membuka akses.`}
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header & Tab Switcher */}
          {(bootstrap?.isCachedOffline || !isOnline || pendingCount > 0 || syncing) && (
            <div
              data-testid="pos-sync-status-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/50 bg-[#063A5E] px-3 py-2 text-[11.5px] font-semibold text-white"
            >
              <span>
                {syncing
                  ? 'Sedang menyinkronkan nota offline ke server...'
                  : !isOnline || bootstrap?.isCachedOffline
                    ? 'Mode Offline — katalog & pengaturan memakai data lokal HP. Nota baru masuk antrean kirim otomatis.'
                    : `${pendingCount} nota offline sedang menunggu sinkronisasi otomatis.`}
              </span>
              <button
                type="button"
                onClick={() => {
                  void loadBootstrap()
                  if (activeTab === 'history') void loadHistory()
                }}
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-[10px] bg-white/15 px-3 text-[11px] font-bold text-white hover:bg-white/25"
              >
                Segarkan
              </button>
            </div>
          )}

          <div className="pond-card anim-panel-enter p-2.5 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="pond-h1 text-[var(--blue-navy-text)]">Kasir POS Penjualan</h1>
                <p className="pond-meta text-[var(--text-muted)]">
                  Jual cepat &amp; katalog, stok &amp; catatan otomatis.
                </p>
              </div>
              <div className="flex shrink-0 gap-1 rounded-[12px] bg-[var(--blue-water-bg)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('cashier')
                    setSearchParams({}, { replace: true })
                  }}
                  className={`anim-bounce-btn min-h-[40px] rounded-[10px] px-3 text-[12px] font-bold ${
                    activeTab === 'cashier'
                      ? 'bg-[var(--blue-pond)] text-white shadow-sm'
                      : 'text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                  }`}
                >
                  Kasir
                </button>
                <button
                  type="button"
                  data-testid="pos-tab-history-btn"
                  onClick={() => {
                    setActiveTab('history')
                    setSearchParams({ tab: 'history' }, { replace: true })
                  }}
                  className={`anim-bounce-btn min-h-[40px] rounded-[10px] px-3 text-[12px] font-bold ${
                    activeTab === 'history'
                      ? 'bg-[var(--blue-pond)] text-white shadow-sm'
                      : 'text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                  }`}
                >
                  Log Struk / Riwayat
                </button>
              </div>
            </div>

            {activeTab === 'cashier' && !(loadingBoot && !bootstrap) && (
              <div className="mt-2 border-t border-[var(--border-soft)] pt-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="pond-meta font-bold uppercase text-[var(--text-muted)]">
                      Pembeli &amp; Tujuan
                    </p>
                    <p
                      data-testid="pos-buyer-summary"
                      className="truncate text-[13px] font-bold text-[var(--blue-navy-text)]"
                    >
                      {customerName === 'Pelanggan Umum' && !customerWhatsapp
                        ? 'Pelanggan Umum'
                        : `${customerName}${customerWhatsapp ? ` · ${customerWhatsapp}` : ''}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="pos-toggle-buyer-btn"
                    onClick={() => setShowBuyerEditor((prev) => !prev)}
                    className="pond-btn-secondary anim-bounce-btn min-h-[44px] shrink-0 px-3.5 text-[12px]"
                  >
                    {showBuyerEditor ? 'Selesai' : 'Ubah'}
                  </button>
                </div>

                {showBuyerEditor && (
                  <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-[var(--border-soft)] pt-2.5 sm:grid-cols-2">
                    <div>
                      <label className="pond-meta font-bold">Nama Pembeli</label>
                      <SmartCustomerNameInput
                        testId="pos-customer-name-input"
                        value={customerName}
                        customerPublicId={customerPublicId}
                        onCreditMatchChange={setMatchedCustomerCredit}
                        onChange={(nextName, pickedId, pickedItem) => {
                          setCustomerName(nextName)
                          setCustomerPublicId(pickedId)
                          if (pickedItem) {
                            const pickedWa = pickedItem.phone || pickedItem.whatsapp || ''
                            if (pickedWa && !customerWhatsapp.trim()) {
                              setCustomerWhatsapp(pickedWa)
                            }
                            if (pickedItem.address && !shippingAddress.trim()) {
                              setShippingAddress(pickedItem.address)
                            }
                          }
                        }}
                        className="pond-input mt-0.5 w-full px-2.5"
                      />
                    </div>
                    <div>
                      <label className="pond-meta font-bold">No. WhatsApp</label>
                      <input
                        type="tel"
                        value={customerWhatsapp}
                        onChange={(e) => setCustomerWhatsapp(e.target.value)}
                        placeholder="0812..."
                        className="pond-input mt-0.5 w-full px-2.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="pond-meta font-bold">Alamat / Stasiun Tujuan Kirim</label>
                      <div className="mt-0.5 flex flex-col gap-1.5">
                        <input
                          type="text"
                          value={shippingAddress}
                          onChange={(e) => setShippingAddress(e.target.value)}
                          placeholder="Contoh: Jl. Merdeka No. 10 / Stasiun Gambir"
                          className="pond-input w-full px-2.5"
                        />
                        <GpsAddressCaptureButton
                          value={shippingAddress}
                          onChange={(nextAddress) => setShippingAddress(nextAddress)}
                          label="Ambil Alamat GPS"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <CustomerCreditBanner
                  credit={matchedCustomerCredit}
                  customerName={matchedCustomerCredit?.name || customerName}
                  testId="pos-customer-credit-banner"
                />
              </div>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {successMsg}
            </div>
          )}

          {loadingBoot && !bootstrap ? (
            <div className="grid grid-cols-1 gap-[8px] pb-[64px] lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start lg:gap-4 lg:pb-0">
              <div className="flex flex-col gap-[8px] lg:gap-3">
                <CardLoadingSkeleton variant="detail" label="Menyiapkan kasir & katalog item..." />
                <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan keranjang transaksi..." />
              </div>
              <CardLoadingSkeleton variant="detail" label="Menyiapkan ringkasan bayar & pajak..." />
            </div>
          ) : activeTab === 'cashier' ? (
            <div className="grid grid-cols-1 gap-[8px] pb-[64px] lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start lg:gap-4 lg:pb-0">
              {/* KOLOM KIRI: Mode Input + Keranjang Pembeli/Ongkir/Packing */}
              <div className="flex min-w-0 flex-col gap-[8px] lg:gap-3">
                {/* Toggle Mode Input + Form Cepat / Katalog */}
                <section className="pond-card anim-panel-enter p-2.5 lg:p-4">
                  <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-[12px] bg-[var(--blue-water-bg)] p-1">
                    <button
                      type="button"
                      onClick={() => setInputMode('direct')}
                      className={`anim-bounce-btn min-h-[38px] rounded-[10px] px-2 text-[12px] font-bold ${
                        inputMode === 'direct'
                          ? 'bg-white text-[var(--blue-pond)] shadow-sm'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Input Langsung
                    </button>
                    <button
                      type="button"
                      onClick={() => setInputMode('catalog')}
                      className={`anim-bounce-btn min-h-[38px] rounded-[10px] px-2 text-[12px] font-bold ${
                        inputMode === 'catalog'
                          ? 'bg-white text-[var(--blue-pond)] shadow-sm'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Dari Katalog ({bootstrap?.catalog_items.length ?? 0})
                    </button>
                  </div>

                  {inputMode === 'direct' ? (
                    <form onSubmit={handleAddDirectItem} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="sm:col-span-2 grid grid-cols-2 gap-1.5 pb-0.5">
                        <button
                          type="button"
                          data-testid="pos-scan-mode-direct-btn"
                          title="Penjualan langsung tanpa potong stok gudang"
                          onClick={() => setScanDirectNoWarehouse(true)}
                          className={`min-h-[44px] rounded-[12px] border px-2.5 text-[12px] font-bold transition ${
                            scanDirectNoWarehouse
                              ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                              : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                          }`}
                        >
                          Jual Langsung
                        </button>
                        <button
                          type="button"
                          data-testid="pos-scan-mode-warehouse-btn"
                          title="Scan barcode & potong stok gudang"
                          onClick={() => setScanDirectNoWarehouse(false)}
                          className={`min-h-[44px] rounded-[12px] border px-2.5 text-[12px] font-bold transition ${
                            !scanDirectNoWarehouse
                              ? 'border-[#0A6EBD] bg-[#D9F0FB] text-[#063A5E]'
                              : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                          }`}
                        >
                          Scan Stok Gudang
                        </button>
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="pos-smart-search-input"
                          className="pond-meta font-bold text-[var(--blue-navy-text)]"
                        >
                          Cari Barang / Scan Kode
                        </label>
                        <SmartItemNameInput
                          id="pos-smart-search-input"
                          testId="pos-direct-name-input"
                          inputRef={smartSearchInputRef}
                          value={directName}
                          onChange={(nextVal) => {
                            setDirectName(nextVal)
                            if (
                              unregisteredBarcodeNotice &&
                              nextVal.trim() !== unregisteredBarcodeNotice.code
                            ) {
                              setUnregisteredBarcodeNotice(null)
                            }
                            if (directStockLink && nextVal.trim() !== directName.trim()) {
                              setDirectStockLink(null)
                            }
                            if (directItemCode && nextVal.trim() !== directName.trim()) {
                              setDirectItemCode(null)
                            }
                          }}
                          onSelectMasterItem={handleSmartMasterItemSelect}
                          showAutoSaveNewHint={!directStockLink}
                          autoSaveHintText="Barang baru — otomatis tersimpan ke Master Barang & Gudang outlet saat nota diproses."
                          onEnterWithoutSelection={(raw) => {
                            const clean = normalizeBarcodeInput(raw)
                            if (!clean) return
                            if (isLikelyBarcodeQuery(clean) || !directPrice.trim()) {
                              void handleBarcodeScanLookup(clean)
                            }
                          }}
                          placeholder="Ketik nama barang / scan barcode (mis. Pelet 5kg atau 899...)"
                          className="pond-input mt-0.5 min-h-[44px] w-full flex-1 px-2.5"
                          activeStockBadge={directStockLink?.badge || null}
                          onClearStockLink={() => setDirectStockLink(null)}
                          onSelectStockAction={handleDirectStockAction}
                          rightAccessory={
                            <button
                              type="button"
                              data-testid="pos-open-camera-btn"
                              onClick={() => setBarcodeScannerOpen(true)}
                              aria-label="Scan QR atau barcode"
                              title="Scan QR / Barcode"
                              className="mt-0.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-2.5 text-[#063A5E] hover:bg-[#D9F0FB]"
                            >
                              <svg
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <rect x="3" y="3" width="7" height="7" rx="1" />
                                <rect x="14" y="3" width="7" height="7" rx="1" />
                                <rect x="3" y="14" width="7" height="7" rx="1" />
                                <path d="M6.5 6.5h.01M17.5 6.5h.01M6.5 17.5h.01" strokeWidth="2.4" />
                                <path d="M14 14h3v3h-3zM17 17h4M17 14h4M14 20h4M20 17v4" />
                              </svg>
                            </button>
                          }
                        />
                        {directBarcode && (
                          <div
                            data-testid="pos-direct-barcode-pill"
                            className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#0A6EBD]/30 bg-[#D9F0FB] px-2.5 py-1.5"
                          >
                            <span className="text-[11.5px] font-bold text-[#063A5E]">
                              Barcode disiapkan untuk barang baru: <strong>{directBarcode}</strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setDirectBarcode(null)}
                              className="min-h-[32px] rounded-[8px] bg-white px-2.5 text-[11px] font-bold text-[#0A6EBD]"
                            >
                              Lepas Kode
                            </button>
                          </div>
                        )}
                        {unregisteredBarcodeNotice && (
                          <div
                            role="alert"
                            data-testid="pos-barcode-unregistered-alert"
                            className="mt-1.5 flex flex-col gap-1.5 rounded-[12px] border border-[#F59E0B] bg-[#FEF3C7] p-2.5 text-[#0B2A3F]"
                          >
                            <p className="text-[12px] font-extrabold text-[#92400E]">
                              Kode "{unregisteredBarcodeNotice.code}" belum ada di Master Barang / Gudang.
                            </p>
                            <p className="text-[11.5px] font-medium text-[#0B2A3F]">
                              Pakai kode ini untuk <strong>catat barang baru</strong> (otomatis disimpan ke Master Barang &amp; Gudang saat nota diproses), atau cari nama item yang sudah ada.
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                data-testid="pos-barcode-register-new-btn"
                                onClick={() => {
                                  const scanned = unregisteredBarcodeNotice.code
                                  setUnregisteredBarcodeNotice(null)
                                  setDirectBarcode(scanned)
                                  setDirectItemCode(null)
                                  setDirectName('')
                                  focusSmartSearch()
                                }}
                                className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-bold text-white"
                              >
                                Pakai Kode untuk Barang Baru
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setUnregisteredBarcodeNotice(null)
                                  setDirectBarcode(null)
                                  setDirectName('')
                                  focusSmartSearch()
                                }}
                                className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/40 bg-white px-3 text-[12px] font-bold text-[#063A5E]"
                              >
                                Cari Nama Lain
                              </button>
                              <button
                                type="button"
                                onClick={() => setUnregisteredBarcodeNotice(null)}
                                className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#F59E0B]/60 bg-white px-3 text-[12px] font-bold text-[#92400E]"
                              >
                                Tutup
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                            Qty (Jumlah)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={directQty}
                            onChange={(e) => setDirectQty(e.target.value)}
                            className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                          />
                        </div>
                        <div>
                          <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                            Satuan
                          </label>
                          <input
                            type="text"
                            maxLength={24}
                            list="pos-direct-unit-options"
                            data-testid="pos-direct-unit-input"
                            value={directUnit}
                            onChange={(e) => setDirectUnit(e.target.value)}
                            placeholder="pcs / ekor / kg"
                            className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                          />
                          <datalist id="pos-direct-unit-options">
                            <option value="pcs" />
                            <option value="ekor" />
                            <option value="kg" />
                            <option value="sak" />
                            <option value="botol" />
                            <option value="pack" />
                            <option value="unit" />
                          </datalist>
                        </div>
                      </div>

                      {canViewCost && (
                        <div>
                          <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                            HPP / Modal per Unit
                          </label>
                          <RupiahInput
                            testId="pos-direct-hpp-input"
                            value={directHpp}
                            onChange={setDirectHpp}
                            placeholder="0"
                            className="mt-0.5 min-h-[40px]"
                          />
                        </div>
                      )}

                      <div className={canViewCost ? 'sm:col-span-2' : ''}>
                        <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                          HET / Harga Jual per Unit
                        </label>
                        <RupiahInput
                          testId="pos-direct-price-input"
                          value={directPrice}
                          onChange={setDirectPrice}
                          placeholder="450.000"
                          className="mt-0.5 min-h-[40px]"
                          inputClassName="font-bold text-[#0A6EBD]"
                        />
                        {showDirectAntiLossAlert && (
                          <div
                            role="alert"
                            data-testid="pos-direct-antiloss-alert"
                            className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-1.5 text-[11.5px] font-bold text-[#EF4444]"
                          >
                            {buildItemAntiLossMessage(directAntiLoss.minPrice, canViewCost)}
                          </div>
                        )}
                        {canViewCost && directHppNum > 0 && !showDirectAntiLossAlert && directPriceNum === 0 && (
                          <p className="mt-1 text-[11px] font-semibold text-[#5B7A8C]">
                            Harga jual minimal untung +2%: Rp {formatRupiahDot(directAntiLoss.minPrice)}
                          </p>
                        )}
                        {canViewCost &&
                          directHppNum > 0 &&
                          directPriceNum > 0 &&
                          !directAntiLoss.isLoss && (
                            <p
                              data-testid="pos-direct-margin-ok"
                              className="mt-1 text-[11px] font-bold text-[#0A6EBD]"
                            >
                              Estimasi untung: +{directAntiLoss.marginPercent}% (Aman)
                            </p>
                          )}
                      </div>

                      <div className="sm:col-span-2">
                        <TransactionImagePicker
                          compact
                          attachmentUrl={directAttachmentUrl}
                          onChange={setDirectAttachmentUrl}
                          onProcessingChange={setDirectImageBusy}
                          label="Tambah Foto Barang / Bukti (Opsional)"
                          testId="pos-direct-image"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-1.5 text-[12px] font-bold text-[#063A5E]">
                          <input
                            type="checkbox"
                            checked={directListedOnline}
                            onChange={(e) => setDirectListedOnline(e.target.checked)}
                            className="h-4 w-4 accent-[#0A6EBD]"
                          />
                          <span>Tampilkan item di Marketplace (jika toko aktif)</span>
                        </label>
                      </div>

                      <div className="sm:col-span-2">
                        <button
                          type="submit"
                          data-testid="pos-add-direct-btn"
                          disabled={!canCreateSale || directImageBusy || hasDirectAntiLoss}
                          className="pond-btn-primary anim-bounce-btn w-full min-h-[42px] px-4 text-[13px] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {directImageBusy ? 'Memproses Gambar...' : '+ Tambah ke Nota'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <input
                        type="search"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder={modeLabels.saleItemPlaceholder}
                        className="pond-input w-full px-2.5"
                      />
                      {filteredCatalog.length === 0 ? (
                        <p className="pond-body py-4 text-center text-[var(--text-muted)]">
                          Tidak ada item katalog dengan stok tersedia. Gunakan tab Input Langsung.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-[6px] md:grid-cols-3 lg:gap-2.5">
                          {filteredCatalog.map((item, idx) => {
                            const photoSrc = resolveMediaUrl(item.primary_photo_url)
                            const effectivePrice = item.promo_price ?? item.sell_price
                            const inCartQty =
                              cart.find(
                                (c) => c.sourceMode === 'catalog' && c.koiItemPublicId === item.public_id,
                              )?.qty ?? 0

                            return (
                              <button
                                key={item.public_id}
                                type="button"
                                onClick={() => handleAddCatalogItem(item)}
                                style={getStaggerStyle(idx)}
                                className="anim-bounce-card anim-stagger-card flex flex-col justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-[6px] text-left transition hover:border-[var(--blue-pond)] hover:bg-white"
                              >
                                <div>
                                  <div className="relative aspect-square max-h-[118px] w-full overflow-hidden rounded-[8px] bg-white">
                                    {photoSrc ? (
                                      <img
                                        src={photoSrc}
                                        alt={item.name}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-full items-center justify-center text-[10.5px] font-bold text-[var(--text-muted)]">
                                        {item.variety}
                                      </div>
                                    )}
                                    <span className="pond-chip absolute top-1 left-1 bg-[#063A5E]/80 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                                      Stok {item.stock_qty}
                                    </span>
                                    {inCartQty > 0 && (
                                      <span className="pond-chip absolute top-1 right-1 bg-[var(--blue-pond)] px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                                        +{inCartQty}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 truncate text-[12px] font-bold text-[var(--blue-navy-text)]">
                                    {item.name}
                                  </p>
                                  <p className="pond-meta truncate text-[var(--text-muted)]">
                                    {item.variety} · {item.size_cm} cm
                                  </p>
                                </div>
                                <p className="pond-price mt-1">{formatRupiah(effectivePrice)}</p>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Ringkasan Keranjang di HP agar terlihat langsung tanpa buka modal */}
                <section className="pond-card p-2.5 lg:hidden">
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                      Daftar Belanja ({cartTotals.totalQty})
                    </h2>
                    {cart.length > 0 && (
                      <span className="pond-price">{formatRupiah(cartTotals.subtotalCents / 100)}</span>
                    )}
                  </div>
                  {cart.length === 0 ? (
                    <p className="pond-meta text-[var(--text-muted)]">
                      Item yang ditambahkan akan tampil di sini.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {cart.map((line) => {
                        const isActiveMob = activeCartLineKey === line.localKey
                        const qtyMobVal = cartQtyDrafts[line.localKey] ?? String(line.qty)
                        return (
                          <div
                            key={line.localKey}
                            className={`flex items-center justify-between gap-2 rounded-[10px] border px-2 py-1.5 ${
                              isActiveMob
                                ? 'border-[#0A6EBD] bg-[#EFF8FD] shadow-[0_0_0_2px_rgba(46,197,230,0.2)]'
                                : 'border-[var(--border-soft)] bg-[var(--blue-water-bg-2)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12px] font-bold">{line.itemName}</p>
                              <p className="pond-meta text-[var(--text-muted)]">
                                {formatRupiah(line.unitPriceCents / 100)} x {line.qty}
                                {line.unitLabel ? ` ${line.unitLabel}` : ''}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCartQtyChange(line.localKey, -1)}
                                aria-label={`Kurangi ${line.itemName}`}
                                className="h-[34px] w-[34px] rounded-[8px] border border-[var(--border)] bg-white font-bold"
                              >
                                -
                              </button>
                              <input
                                ref={(el) => {
                                  cartQtyRefs.current[`mob:${line.localKey}`] = el
                                }}
                                type="number"
                                min={1}
                                inputMode="numeric"
                                aria-label={`Jumlah Qty ${line.itemName}`}
                                value={qtyMobVal}
                                onFocus={(e) => {
                                  setActiveCartLineKey(line.localKey)
                                  e.currentTarget.select()
                                }}
                                onChange={(e) => handleCartQtyDirectInput(line.localKey, e.target.value)}
                                onBlur={() => handleCartQtyBlur(line.localKey)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                    e.preventDefault()
                                    handleCartQtyBlur(line.localKey)
                                    focusSmartSearch()
                                  }
                                }}
                                className={`h-[34px] w-[52px] rounded-[8px] border text-center text-[12px] font-extrabold outline-none focus:border-[#0A6EBD] focus:ring-2 focus:ring-[#2EC5E6]/40 ${
                                  isActiveMob
                                    ? 'border-[#0A6EBD] bg-white text-[#063A5E]'
                                    : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => handleCartQtyChange(line.localKey, 1)}
                                aria-label={`Tambah ${line.itemName}`}
                                className="h-[34px] w-[34px] rounded-[8px] border border-[var(--border)] bg-[var(--aqua-soft)] font-bold text-[var(--blue-deep)]"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                {/* Opsi Pengiriman (Accordion Tertutup Default) & Diskon */}
                <section className="pond-card flex flex-col gap-2.5 p-2.5 lg:p-4">
                  <div>
                    <button
                      type="button"
                      data-testid="pos-shipping-accordion-btn"
                      aria-expanded={showShippingAccordion}
                      onClick={() => setShowShippingAccordion((prev) => !prev)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2 text-left transition hover:bg-[#D9F0FB]"
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                          Opsi Pengiriman (Opsional)
                        </p>
                        <p className="truncate text-[11px] font-semibold text-[#5B7A8C]">
                          {hasShipping
                            ? shippingProvider.trim()
                              ? `Dikirim · ${shippingProvider.trim()}`
                              : 'Dikirim / Ongkir Aktif'
                            : 'Ambil di tempat · Ketuk jika perlu kirim'}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-[8px] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0A6EBD] shadow-xs">
                        <span>{showShippingAccordion ? 'Tutup' : 'Atur'}</span>
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className={`transition-transform duration-200 ${
                            showShippingAccordion ? 'rotate-180' : ''
                          }`}
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                    </button>

                    {showShippingAccordion && (
                      <div className="anim-panel-enter mt-2.5 border-t border-[var(--border-soft)] pt-2.5">
                        <SaleShippingSection
                          hasShipping={hasShipping}
                          onHasShippingChange={setHasShipping}
                          shippingProvider={shippingProvider}
                          onShippingProviderChange={setShippingProvider}
                          shippingFeeInput={shippingFeeInput}
                          onShippingFeeChange={setShippingFeeInput}
                          shippingPayer={shippingPayer}
                          onShippingPayerChange={setShippingPayer}
                          packingName={packingName}
                          onPackingNameChange={setPackingName}
                          packingFeeInput={packingFeeInput}
                          onPackingFeeChange={setPackingFeeInput}
                          packingPayer={packingPayer}
                          onPackingPayerChange={setPackingPayer}
                          estimatedShippingDays={estimatedShippingDays}
                          onEstimatedShippingDaysChange={setEstimatedShippingDays}
                          shippingDate={shippingDate}
                          onShippingDateChange={setShippingDate}
                          estimatedArrivalDate={estimatedArrivalDate}
                          onEstimatedArrivalDateChange={setEstimatedArrivalDate}
                          shippingReceiptUrl={shippingReceiptUrl}
                          onShippingReceiptUrlChange={setShippingReceiptUrl}
                          shippingRecipientPhone={customerWhatsapp}
                          onShippingRecipientPhoneChange={setCustomerWhatsapp}
                          shippingAddress={shippingAddress}
                          onShippingAddressChange={setShippingAddress}
                          onImageBusyChange={setShippingImageBusy}
                          shippingRates={bootstrap?.shipping_rates ?? []}
                          packingFees={bootstrap?.packing_fees ?? []}
                          testIdPrefix="pos-shipping"
                        />
                      </div>
                    )}
                  </div>

                  {/* Diskon */}
                  <div className="border-t border-[var(--border-soft)] pt-2">
                    <label className="pond-meta font-bold text-[var(--blue-navy-text)]">
                      Diskon Penjualan
                    </label>
                    <RupiahInput
                      testId="pos-discount-input"
                      value={discountInput}
                      onChange={setDiscountInput}
                      placeholder="0"
                      className="mt-0.5 min-h-[40px]"
                    />
                    {cart.length > 0 && cartAntiLoss.isLoss && (
                      <div
                        role="alert"
                        data-testid="pos-discount-antiloss-alert"
                        className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-1.5 text-[11.5px] font-bold text-[#EF4444]"
                      >
                        {cartAntiLoss.message}
                      </div>
                    )}
                    {canViewCost &&
                      cart.length > 0 &&
                      cartTotals.totalHppCents > 0 &&
                      !cartAntiLoss.isLoss && (
                        <p className="mt-1 text-[11px] font-bold text-[#0A6EBD]">
                          Estimasi untung bersih: +{cartAntiLoss.marginPercent}% (Aman)
                        </p>
                      )}
                  </div>
                </section>
              </div>

              {/* KOLOM KANAN PC (390px): Panel Keranjang & Pembayaran Tetap */}
              <aside className="pond-card anim-panel-enter sticky top-4 hidden p-4 lg:block">
                {renderCartAndPaymentPanel(false)}
              </aside>

              {/* STICKY CHECKOUT BAR HP (< 1024px) di atas Bottom Nav 52px */}
              <div className="fixed inset-x-0 bottom-[52px] z-30 border-t border-[var(--border)] bg-white px-[8px] py-1.5 shadow-[var(--shadow-sticky)] lg:hidden">
                {cart.length > 0 && cartAntiLoss.isLoss && (
                  <p
                    role="alert"
                    data-testid="pos-mobile-antiloss-alert"
                    className="mb-1 rounded-[8px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2 py-1 text-[10.5px] font-bold text-[#EF4444]"
                  >
                    {cartAntiLoss.message}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="pond-meta font-semibold text-[var(--text-muted)]">
                      {cartTotals.totalQty} item
                      {cartTotals.pkpEnabled ? ` · PPN ${cartTotals.taxPercentLabel}%` : ''}
                    </p>
                    <p className="truncate text-[16px] font-extrabold text-[var(--blue-deep)]">
                      {formatRupiah(cartTotals.grandTotalCents / 100)}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="pos-mobile-pay-btn"
                    onClick={() => setMobilePaySheetOpen(true)}
                    disabled={
                      cart.length === 0 ||
                      cartAntiLoss.isLoss ||
                      hasInvalidShippingDate ||
                      shippingImageBusy
                    }
                    className="pond-btn-primary anim-bounce-btn min-h-[42px] shrink-0 px-4 text-[13px] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Bayar Sekarang
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* TAB RIWAYAT NOTA */
            <div className="flex flex-col gap-[8px] lg:gap-3">
              <section className="pond-card anim-panel-enter grid grid-cols-1 gap-2 p-2.5 sm:grid-cols-4 lg:p-4">
                <input
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari No. Nota, Pembeli, atau Item..."
                  className="pond-input px-2.5 sm:col-span-2"
                />
                <select
                  value={historyStatus}
                  onChange={(e) => setHistoryStatus(e.target.value)}
                  className="pond-input px-2.5"
                >
                  <option value="">Semua Status</option>
                  <option value="paid">Lunas</option>
                  <option value="partial">Cicilan / DP</option>
                  <option value="unpaid">Belum Lunas</option>
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="date"
                    value={historyStartDate}
                    onChange={(e) => setHistoryStartDate(e.target.value)}
                    aria-label="Dari Tanggal"
                    className="pond-input w-full px-2"
                  />
                  <input
                    type="date"
                    value={historyEndDate}
                    onChange={(e) => setHistoryEndDate(e.target.value)}
                    aria-label="Sampai Tanggal"
                    className="pond-input w-full px-2"
                  />
                </div>
              </section>

              {loadingHistory ? (
                <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
                  <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan riwayat nota..." />
                  <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan rincian transaksi..." />
                </div>
              ) : historyItems.length === 0 ? (
                <div className="pond-card p-4 text-center text-[var(--text-muted)]">
                  Belum ada nota penjualan pada filter ini. ({historyTotal} total)
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
                  {historyItems.map((sale, idx) => {
                    const badge = paymentStatusMeta(sale.payment_status)
                    const compactItems =
                      sale.items_summary ||
                      formatCompactItemsSummary(
                        (sale.items || []).map((it) => it.item_name),
                        46,
                      )
                    const thumbUrl =
                      sale.shipping_receipt_url ||
                      sale.attachment_url ||
                      sale.items.find((it) => Boolean(it.attachment_url))?.attachment_url ||
                      null
                    return (
                      <div
                        key={sale.public_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void openHistoryReceipt(sale.public_id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            void openHistoryReceipt(sale.public_id)
                          }
                        }}
                        style={getStaggerStyle(idx)}
                        className="pond-card anim-bounce-card anim-stagger-card flex cursor-pointer items-center justify-between gap-2 p-2.5 text-left transition hover:border-[var(--blue-pond)] lg:p-3.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <AttachmentThumbnail
                            url={thumbUrl}
                            label={`Bukti ${sale.invoice_number}`}
                            onOpen={(url, title) => setPreviewImg({ url, title })}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12.5px] font-extrabold text-[var(--blue-deep)]">
                                {sale.invoice_number}
                              </span>
                              <span className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                                {badge.label}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[12px] font-semibold text-[var(--blue-navy-text)]">
                              {sale.customer_name}
                            </p>
                            {compactItems && (
                              <p
                                data-testid="pos-history-item-summary"
                                className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]"
                              >
                                Item: {compactItems}
                              </p>
                            )}
                            <p className="pond-meta text-[var(--text-muted)]">
                              {formatTanggalJamId(sale.sale_date)} ·{' '}
                              {paymentMethodLabel(sale.payment_method)}
                            </p>
                            {sale.has_shipping && (
                              <p className="mt-0.5 truncate text-[10.5px] font-semibold text-[#0A6EBD]">
                                Kirim: {sale.shipping_provider || 'Ekspedisi'}
                                {sale.shipping_payer === 'vendor' ? ' · Ongkir Toko' : ''}
                                {sale.estimated_arrival_date
                                  ? ` · Est. ${formatTanggalId(sale.estimated_arrival_date)}`
                                  : ''}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                data-testid="history-direct-thermal-btn"
                                disabled={printingHistorySaleId !== null}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleDirectThermalPrintFromHistory(sale)
                                }}
                                className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[10px] px-3 text-[11.5px] font-extrabold text-white disabled:opacity-55"
                              >
                                {printingHistorySaleId === sale.public_id
                                  ? 'Mencetak...'
                                  : 'Cetak Thermal Langsung'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void openHistoryReceipt(sale.public_id)
                                }}
                                className="min-h-[44px] rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-1 text-[11.5px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                              >
                                Detail / Kwitansi
                              </button>
                              {sale.has_shipping && (
                                <button
                                  type="button"
                                  data-testid="history-print-a5-btn"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void openHistoryShippingLabel(sale.public_id)
                                  }}
                                  className="min-h-[44px] rounded-[10px] border border-[#063A5E] bg-[#063A5E] px-3 py-1 text-[11.5px] font-extrabold text-white hover:bg-[#0A3552]"
                                >
                                  Cetak Resi (A5)
                                </button>
                              )}
                              {canCreateSale && !sale.offline_queued && (
                                <button
                                  type="button"
                                  data-testid={`pos-history-toggle-actions-${sale.public_id}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setExpandedHistorySaleId((prev) =>
                                      prev === sale.public_id ? null : sale.public_id,
                                    )
                                  }}
                                  className="min-h-[44px] rounded-[10px] border border-[#D6EBF7] bg-white px-3 py-1 text-[11.5px] font-bold text-[#063A5E] hover:bg-[#EFF8FD]"
                                >
                                  {expandedHistorySaleId === sale.public_id ? 'Tutup' : 'Ubah / Hapus'}
                                </button>
                              )}
                            </div>
                            {canCreateSale &&
                              !sale.offline_queued &&
                              expandedHistorySaleId === sale.public_id && (
                                <div
                                  className="anim-panel-enter mt-2 grid grid-cols-2 gap-1.5 border-t border-[#EAF4FA] pt-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    data-testid={`pos-history-edit-btn-${sale.public_id}`}
                                    disabled={loadingEditSaleId !== null}
                                    onClick={() => void handleOpenEditSaleModal(sale)}
                                    className="anim-bounce-btn min-h-[44px] rounded-[10px] border border-[#0A6EBD] bg-[#EFF8FD] px-2.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-55"
                                  >
                                    {loadingEditSaleId === sale.public_id
                                      ? 'Membuka...'
                                      : 'Ubah Catatan'}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`pos-history-delete-btn-${sale.public_id}`}
                                    onClick={() => {
                                      setErrorMsg('')
                                      setDeletingSale(sale)
                                    }}
                                    className="anim-bounce-btn min-h-[44px] rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 text-[12px] font-extrabold text-[#DC2626] hover:bg-[#FECACA]"
                                  >
                                    Hapus Catatan
                                  </button>
                                </div>
                              )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="pond-price">{formatRupiah(sale.grand_total)}</p>
                          {Number(sale.remaining_debt) > 0 && (
                            <p className="pond-meta font-bold text-[var(--danger)]">
                              Sisa {formatRupiah(sale.remaining_debt)}
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <BarcodeCameraScannerModal
            open={barcodeScannerOpen}
            title="Scan Barcode / QR Kasir POS"
            subtitle="Scan produk lalu langsung ketik jumlah (Qty)."
            onDetected={(code, fmt) => {
              setBarcodeScannerOpen(false)
              void handleBarcodeScanLookup(code, fmt)
            }}
            onClose={() => {
              setBarcodeScannerOpen(false)
              focusSmartSearch()
            }}
          />

          <BottomSheetModal
            open={duplicateScanState !== null}
            title={
              duplicateScanState
                ? `Pilih Item (${duplicateScanState.code})`
                : 'Pilih Item'
            }
            onClose={() => setDuplicateScanState(null)}
          >
            {duplicateScanState && (
              <div className="flex flex-col gap-2">
                <p className="pond-body text-[var(--text-muted)]">
                  Lebih dari 1 item memakai kode{' '}
                  <strong className="text-[#063A5E]">{duplicateScanState.code}</strong> (
                  {formatBarcodeLabel(duplicateScanState.detectedFormat)}). Pilih item yang dimaksud:
                </p>
                {duplicateScanState.matches.map((m) => (
                  <button
                    key={`${m.match_source}-${m.public_id}`}
                    type="button"
                    data-testid={`pos-dup-pick-${m.public_id}`}
                    onClick={() => {
                      const codeUsed = duplicateScanState.code
                      setDuplicateScanState(null)
                      applyScannedOrMasterMatchToCart(m, codeUsed)
                    }}
                    className="flex min-h-[52px] items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2 text-left transition hover:border-[#0A6EBD] hover:bg-[#D9F0FB]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-[#063A5E]">
                        {m.item_name}
                      </p>
                      <p className="pond-meta text-[#5B7A8C]">
                        {m.warehouse_name || 'Master Barang'} · Sisa {m.available_qty} {m.unit_label}
                      </p>
                    </div>
                    <span className="pond-price shrink-0 text-[13px] text-[#0A6EBD]">
                      {formatRupiah(m.sell_price)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </BottomSheetModal>

          {/* Bottom Sheet Pembayaran di HP */}
          <BottomSheetModal
            open={mobilePaySheetOpen}
            title="Pembayaran & Selesaikan Nota"
            onClose={() => setMobilePaySheetOpen(false)}
          >
            {renderCartAndPaymentPanel(true)}
          </BottomSheetModal>

          {/* Modal QRIS Besar */}
          <QrisDisplayModal
            open={qrisModalOpen}
            farmName={bootstrap?.settings.farm_name || 'Niatra Farm'}
            qrisUrl={resolveMediaUrl(bootstrap?.settings.qris_image_url)}
            grandTotalCents={cartTotals.grandTotalCents}
            onClose={() => setQrisModalOpen(false)}
          />

          {/* Modal Struk & Kirim WA */}
          <ReceiptPreviewModal
            open={activeReceiptSale !== null}
            sale={activeReceiptSale}
            settings={bootstrap?.settings ?? null}
            primaryActionLabel={receiptPrimaryAction === 'new' ? 'Transaksi Baru' : 'Tutup'}
            onClose={() => setActiveReceiptSale(null)}
            onOpenShippingLabel={(s) => setShippingLabelSale(s)}
            onPrimaryAction={() => {
              setActiveReceiptSale(null)
              if (receiptPrimaryAction === 'new') {
                resetTransactionForm()
              }
            }}
          />

          <ShippingLabelA5Print
            open={shippingLabelSale !== null}
            sale={shippingLabelSale}
            settings={bootstrap?.settings ?? null}
            onClose={() => setShippingLabelSale(null)}
          />

          <ImagePreviewLightbox
            open={previewImg !== null}
            imageUrl={previewImg?.url || ''}
            title={previewImg?.title}
            onClose={() => setPreviewImg(null)}
          />

          <BottomSheetModal
            open={editingSale !== null}
            title={
              editingSale ? `Ubah Catatan (${editingSale.invoice_number})` : 'Ubah Catatan Penjualan'
            }
            onClose={() => {
              if (!savingEditSale) setEditingSale(null)
            }}
          >
            {editingSale && (
              <form onSubmit={(e) => void handleSaveEditSale(e)} className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                      Nama Pembeli
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={editSaleCustomerName}
                      onChange={(e) => setEditSaleCustomerName(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                      No. WhatsApp (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={30}
                      value={editSaleWhatsapp}
                      onChange={(e) => setEditSaleWhatsapp(e.target.value)}
                      placeholder="08..."
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                      Rincian Barang Terjual ({editSaleRows.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setEditSaleRows((prev) => [
                          ...prev,
                          {
                            rowKey: generateClientRequestId(),
                            sourceMode: 'direct',
                            koiItemId: null,
                            warehouseId: null,
                            itemName: '',
                            qtyInput: '1',
                            unitPriceInput: '',
                            unitHppInput: '0',
                          },
                        ])
                      }
                      className="min-h-[36px] rounded-[10px] border border-[#0A6EBD] bg-[#EFF8FD] px-2.5 text-[11.5px] font-extrabold text-[#063A5E]"
                    >
                      + Tambah Barang
                    </button>
                  </div>

                  {editSaleRows.map((row, rIdx) => (
                    <div
                      key={row.rowKey}
                      className="space-y-2 rounded-[12px] border border-[#D6EBF7] bg-[#F8FCFF] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#5B7A8C]">
                          Item #{rIdx + 1}{' '}
                          {row.sourceMode === 'catalog' ? '(Dari Katalog)' : ''}
                        </span>
                        {editSaleRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditSaleRows((prev) =>
                                prev.filter((item) => item.rowKey !== row.rowKey),
                              )
                            }
                            className="text-[11px] font-bold text-[#DC2626]"
                          >
                            Hapus Barang
                          </button>
                        )}
                      </div>

                      <input
                        type="text"
                        required
                        disabled={row.sourceMode === 'catalog'}
                        value={row.itemName}
                        onChange={(e) =>
                          setEditSaleRows((prev) =>
                            prev.map((item) =>
                              item.rowKey === row.rowKey
                                ? { ...item, itemName: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="Nama barang"
                        className="pond-input min-h-[44px] w-full px-3 disabled:bg-[#EFF8FD]"
                      />

                      <div
                        className={`grid gap-2 ${
                          bootstrap?.can_view_cost ? 'grid-cols-3' : 'grid-cols-2'
                        }`}
                      >
                        <div>
                          <label className="mb-0.5 block text-[11px] font-bold text-[#5B7A8C]">
                            Jumlah
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={100000}
                            value={row.qtyInput}
                            onChange={(e) =>
                              setEditSaleRows((prev) =>
                                prev.map((item) =>
                                  item.rowKey === row.rowKey
                                    ? { ...item, qtyInput: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="pond-input min-h-[44px] w-full px-2.5"
                          />
                        </div>

                        {bootstrap?.can_view_cost && (
                          <div>
                            <label className="mb-0.5 block text-[11px] font-bold text-[#5B7A8C]">
                              HPP / Modal
                            </label>
                            <RupiahInput
                              value={row.unitHppInput}
                              disabled={row.sourceMode === 'catalog'}
                              onChange={(val) =>
                                setEditSaleRows((prev) =>
                                  prev.map((item) =>
                                    item.rowKey === row.rowKey
                                      ? { ...item, unitHppInput: val }
                                      : item,
                                  ),
                                )
                              }
                              inputClassName="pond-input min-h-[44px] w-full px-2.5"
                            />
                          </div>
                        )}

                        <div>
                          <label className="mb-0.5 block text-[11px] font-bold text-[#5B7A8C]">
                            Harga Jual
                          </label>
                          <RupiahInput
                            value={row.unitPriceInput}
                            onChange={(val) =>
                              setEditSaleRows((prev) =>
                                prev.map((item) =>
                                  item.rowKey === row.rowKey
                                    ? { ...item, unitPriceInput: val }
                                    : item,
                                ),
                              )
                            }
                            inputClassName="pond-input min-h-[44px] w-full px-2.5 font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {bootstrap?.can_view_cost && editSaleTotals.antiLoss.isLoss && (
                  <div className="rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-bold text-[#DC2626]">
                    {buildSaleAntiLossMessage(editSaleTotals.antiLoss.minTotalSales, true)}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                      Diskon Nota (Rp)
                    </label>
                    <RupiahInput
                      value={editSaleDiscount}
                      onChange={setEditSaleDiscount}
                      placeholder="0"
                      inputClassName="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                      Cara Bayar
                    </label>
                    <select
                      value={editSaleMethod}
                      onChange={(e) => setEditSaleMethod(e.target.value as SalePaymentMethod)}
                      className="pond-input min-h-[44px] w-full px-3"
                    >
                      <option value="cash">Tunai</option>
                      <option value="transfer">Transfer Bank</option>
                      <option value="qris">QRIS</option>
                      <option value="tempo">Tempo / Kasbon</option>
                    </select>
                  </div>
                </div>

                {editSaleMethod === 'tempo' && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                        DP Dibayar (Rp)
                      </label>
                      <RupiahInput
                        value={editSalePaid}
                        onChange={setEditSalePaid}
                        inputClassName="pond-input min-h-[44px] w-full px-3"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                        Jatuh Tempo
                      </label>
                      <input
                        type="date"
                        value={editSaleDueDate}
                        onChange={(e) => setEditSaleDueDate(e.target.value)}
                        className="pond-input min-h-[44px] w-full px-3"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                    Catatan Nota (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={editSaleNotes}
                    onChange={(e) => setEditSaleNotes(e.target.value)}
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                </div>

                <div className="flex items-center justify-between rounded-[12px] bg-[#EFF8FD] px-3 py-2">
                  <span className="text-[12.5px] font-bold text-[#063A5E]">
                    Total Nota Baru
                  </span>
                  <span className="text-[16px] font-extrabold text-[#0A6EBD] tabular-nums">
                    {formatRupiah(centsToDecimalString(editSaleTotals.grandTotalCents))}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingEditSale}
                    data-testid="pos-sale-save-edit-btn"
                    className="pond-btn-primary min-h-[48px] px-3 text-[13.5px] font-extrabold disabled:opacity-55"
                  >
                    {savingEditSale ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </button>
                  <button
                    type="button"
                    disabled={savingEditSale}
                    onClick={() => setEditingSale(null)}
                    className="min-h-[48px] rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 text-[13.5px] font-extrabold text-[#063A5E]"
                  >
                    Batal
                  </button>
                </div>
              </form>
            )}
          </BottomSheetModal>

          <BottomSheetModal
            open={deletingSale !== null}
            title="Hapus Catatan Penjualan?"
            onClose={() => {
              if (!confirmDeletingSale) setDeletingSale(null)
            }}
          >
            {deletingSale && (
              <div className="space-y-3">
                <p className="text-[13.5px] leading-relaxed text-[#0B2A3F]">
                  Yakin mau hapus nota <strong>{deletingSale.invoice_number}</strong> atas nama{' '}
                  <strong>{deletingSale.customer_name}</strong> senilai{' '}
                  <strong className="text-[#0A6EBD]">{formatRupiah(deletingSale.grand_total)}</strong>? Stok barang &amp; data pembukuan juga akan disesuaikan otomatis.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={confirmDeletingSale}
                    data-testid="pos-sale-confirm-delete-btn"
                    onClick={() => void handleConfirmDeleteSale()}
                    className="min-h-[48px] rounded-[12px] bg-[#DC2626] px-3 text-[13.5px] font-extrabold text-white hover:bg-[#B91C1C] disabled:opacity-55"
                  >
                    {confirmDeletingSale ? 'Menghapus...' : 'Ya, Hapus Nota'}
                  </button>
                  <button
                    type="button"
                    disabled={confirmDeletingSale}
                    onClick={() => setDeletingSale(null)}
                    className="min-h-[48px] rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 text-[13.5px] font-extrabold text-[#063A5E]"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </BottomSheetModal>
        </div>
      )}
    </AppShell>
  )
}
