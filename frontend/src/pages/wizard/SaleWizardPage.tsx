import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { BarcodeCameraScannerModal } from '../../components/BarcodeCameraScannerModal'
import { BottomSheetModal } from '../../components/BottomSheetModal'
import { CustomerCreditBanner } from '../../components/CustomerCreditBanner'
import { PaymentChannelInfoBox } from '../../components/PaymentChannelInfoBox'
import { RupiahInput } from '../../components/RupiahInput'
import {
  SaleShippingSection,
  getTodayLocalIsoDate,
  isArrivalDateBeforeShipping,
} from '../../components/SaleShippingSection'
import { ShippingLabelA5Print } from '../../components/ShippingLabelA5Print'
import { SmartCustomerNameInput } from '../../components/SmartCustomerNameInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { ReceiptPreviewModal } from '../../components/pos/ReceiptPreviewModal'
import { WizardShell } from '../../components/wizard/WizardShell'
import { type CustomerSuggestionDto } from '../../services/customerService'
import { getDatePresetRange } from '../../services/financeService'
import { type MasterItemLookupDto } from '../../services/masterItemService'
import {
  centsToDecimalString,
  createPosSale,
  generateClientRequestId,
  getPosBootstrap,
  lookupPosBarcode,
  toMoneyCents,
  triggerReceiptPrint,
  type BarcodeLookupMatchDto,
  type PosBootstrapDto,
  type PosSaleDto,
  type SaleDpChannel,
  type SalePaymentMethod,
  type ShippingPayer,
} from '../../services/posService'
import { useAccess } from '../../utils/access'
import { useAuth } from '../../stores/authStore'
import { useSyncStatus } from '../../stores/syncStore'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import {
  buildItemAntiLossMessage,
  buildSaleAntiLossMessage,
  checkItemAntiLoss,
  checkSaleAntiLoss,
  formatRupiahDot,
} from '../../utils/antiLoss'
import {
  formatBarcodeLabel,
  isLikelyBarcodeQuery,
  normalizeBarcodeInput,
} from '../../utils/barcodeFormat'
import { formatRupiah, normalizeWhatsappNumber } from '../../utils/formatters'

interface WizardSaleRow {
  rowId: string
  sourceMode: 'direct' | 'catalog'
  koiItemPublicId: string | null
  warehousePublicId: string | null
  sourceModule: string | null
  sourceRefId: string | null
  useExistingStock: boolean
  stockBadge: string | null
  maxStock: number | null
  itemName: string
  qty: number
  unitLabel: string
  unitPrice: string
  unitHpp: string
  attachmentUrl: string | null
  showCatalogPicker: boolean
  itemCode?: string | null
  scannedBarcode?: string | null
  isListedOnline: boolean
}

function makeEmptyRow(): WizardSaleRow {
  return {
    rowId: generateClientRequestId(),
    sourceMode: 'direct',
    koiItemPublicId: null,
    warehousePublicId: null,
    sourceModule: 'core',
    sourceRefId: null,
    useExistingStock: false,
    stockBadge: null,
    maxStock: null,
    itemName: '',
    qty: 1,
    unitLabel: 'pcs',
    unitPrice: '',
    unitHpp: '',
    attachmentUrl: null,
    showCatalogPicker: false,
    itemCode: null,
    isListedOnline: true,
  }
}

export function SaleWizardPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canCreate = canAccess('pos', 'create_edit')

  const [boot, setBoot] = useState<PosBootstrapDto | null>(null)
  const [step, setStep] = useState<1 | 2 | 3>(1)

  const [rows, setRows] = useState<WizardSaleRow[]>(() => [makeEmptyRow()])
  const [activeRowId, setActiveRowId] = useState<string>('')
  const [directScanNoWarehouse, setDirectScanNoWarehouse] = useState(true)
  const [scannerTargetRowId, setScannerTargetRowId] = useState<string | null>(null)
  const [barcodeLookupBusy, setBarcodeLookupBusy] = useState(false)
  const [unregisteredBarcodeNotice, setUnregisteredBarcodeNotice] = useState<{
    rowId: string
    code: string
  } | null>(null)
  const [duplicateScanState, setDuplicateScanState] = useState<{
    rowId: string
    code: string
    detectedFormat: string
    matches: BarcodeLookupMatchDto[]
  } | null>(null)
  const rowSearchRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const rowQtyRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const rowPriceRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const didInitialWizardFocusRef = useRef(false)
  const [deliveryMode, setDeliveryMode] = useState<'pickup' | 'delivery'>('pickup')
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [matchedCustomerCredit, setMatchedCustomerCredit] =
    useState<CustomerSuggestionDto | null>(null)
  const [customerWa, setCustomerWa] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [shippingProvider, setShippingProvider] = useState('')
  const [shippingFeeInput, setShippingFeeInput] = useState('')
  const [shippingPayer, setShippingPayer] = useState<ShippingPayer>('buyer')
  const [packingName, setPackingName] = useState('')
  const [packingFeeInput, setPackingFeeInput] = useState('')
  const [packingPayer, setPackingPayer] = useState<ShippingPayer>('buyer')
  const [estimatedShippingDays, setEstimatedShippingDays] = useState('')
  const [shippingDate, setShippingDate] = useState(() => getTodayLocalIsoDate())
  const [estimatedArrivalDate, setEstimatedArrivalDate] = useState('')
  const [shippingReceiptUrl, setShippingReceiptUrl] = useState<string | null>(null)
  const [shippingImageBusy, setShippingImageBusy] = useState(false)
  const [discountInput, setDiscountInput] = useState('')

  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>('cash')
  const [dpChannel, setDpChannel] = useState<SaleDpChannel>('cash')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [dpAmountInput, setDpAmountInput] = useState('')
  const [dueDate, setDueDate] = useState(() => {
    const dt = new Date()
    dt.setDate(dt.getDate() + 7)
    return dt.toISOString().slice(0, 10)
  })

  const [submitting, setSubmitting] = useState(false)
  const [paymentProofUrl, setPaymentProofUrl] = useState<string | null>(null)
  const [paymentProofBusy, setPaymentProofBusy] = useState(false)
  const [imageBusyCount, setImageBusyCount] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [createdSale, setCreatedSale] = useState<PosSaleDto | null>(null)
  const [shippingLabelSale, setShippingLabelSale] = useState<PosSaleDto | null>(null)
  const [printFeedback, setPrintFeedback] = useState('')
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [clientRequestId, setClientRequestId] = useState(() => generateClientRequestId())

  const loadBootstrap = useCallback(() => {
    if (!canCreate) return
    getPosBootstrap()
      .then((res) => {
        setBoot(res)
        if (res.active_payment_methods.length > 0) {
          setPaymentMethod(
            res.active_payment_methods.includes('cash')
              ? 'cash'
              : res.active_payment_methods[0],
          )
        }
        if (res.payment_accounts.length > 0) {
          setSelectedAccountId(res.payment_accounts[0].public_id)
        }
      })
      .catch(() => {
        // Bekerja aman dengan default tunai bila offline & belum ter-cache
      })
  }, [canCreate])

  useEffect(() => {
    loadBootstrap()
  }, [loadBootstrap])

  useEffect(() => {
    if (!rows.some((r) => r.rowId === activeRowId) && rows[0]) {
      setActiveRowId(rows[0].rowId)
    }
  }, [activeRowId, rows])

  useEffect(() => {
    if (!canCreate || step !== 1 || createdSale || didInitialWizardFocusRef.current) return
    const firstRowId = rows[0]?.rowId
    if (!firstRowId) return
    didInitialWizardFocusRef.current = true
    window.requestAnimationFrame(() => {
      rowSearchRefs.current[firstRowId]?.focus({ preventScroll: true })
    })
  }, [canCreate, createdSale, rows, step])

  const focusWizardRowSearch = useCallback(
    (targetRowId?: string) => {
      const idToFocus = targetRowId || activeRowId || rows[0]?.rowId
      if (!idToFocus) return
      setActiveRowId(idToFocus)
      window.requestAnimationFrame(() => {
        const el = rowSearchRefs.current[idToFocus]
        if (el) {
          el.focus({ preventScroll: true })
          el.select()
        }
      })
    },
    [activeRowId, rows],
  )

  useEffect(() => {
    if (!canCreate || step !== 1 || createdSale) return
    const handleKey = (ev: globalThis.KeyboardEvent) => {
      if (scannerTargetRowId !== null || duplicateScanState !== null || receiptModalOpen) return
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        const k = ev.key.toLowerCase()
        if (k === 's') {
          ev.preventDefault()
          focusWizardRowSearch()
        } else if (k === 'b') {
          ev.preventDefault()
          const targetId = activeRowId || rows[0]?.rowId
          if (targetId) setScannerTargetRowId(targetId)
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [
    activeRowId,
    canCreate,
    createdSale,
    duplicateScanState,
    focusWizardRowSearch,
    receiptModalOpen,
    rows,
    scannerTargetRowId,
    step,
  ])

  useEffect(() => {
    if (!canCreate) return
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) loadBootstrap()
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) loadBootstrap()
    }
    window.addEventListener('online', loadBootstrap)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    return () => {
      window.removeEventListener('online', loadBootstrap)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [canCreate, loadBootstrap])

  const canViewCost = boot ? boot.can_view_cost : canAccess('pos', 'view_cost')

  const subtotalCents = useMemo(
    () =>
      rows.reduce((sum, r) => sum + toMoneyCents(r.unitPrice) * Math.max(1, r.qty), 0),
    [rows],
  )
  const discountCents = Math.min(Math.max(0, toMoneyCents(discountInput)), subtotalCents)
  const dppSalesCents = subtotalCents - discountCents
  const hasShipping = deliveryMode === 'delivery'
  const hasInvalidShippingDate = isArrivalDateBeforeShipping(
    hasShipping,
    shippingDate,
    estimatedArrivalDate,
  )
  const rawShippingCents = hasShipping ? Math.max(0, toMoneyCents(shippingFeeInput)) : 0
  const rawPackingCents = hasShipping ? Math.max(0, toMoneyCents(packingFeeInput)) : 0
  const shippingCents = shippingPayer === 'buyer' ? rawShippingCents : 0
  const packingCents = packingPayer === 'buyer' ? rawPackingCents : 0
  const vendorShippingCents = shippingPayer === 'vendor' ? rawShippingCents : 0
  const vendorPackingCents = packingPayer === 'vendor' ? rawPackingCents : 0
  const dppCents = dppSalesCents + packingCents
  const isPkpActive = Boolean(boot?.settings.is_pkp && boot?.settings.tax_enabled)
  const taxRate = isPkpActive ? Number(boot?.settings.tax_percent || 0) : 0
  const taxCents = isPkpActive ? Math.round((dppCents * taxRate) / 100) : 0
  const grandTotalCents = dppCents + taxCents + shippingCents

  const rowAntiLossResults = useMemo(
    () =>
      rows.map((r) => {
        const hppNum = canViewCost ? Math.max(0, toMoneyCents(r.unitHpp)) / 100 : 0
        const priceNum = Math.max(0, toMoneyCents(r.unitPrice)) / 100
        return checkItemAntiLoss(hppNum, priceNum)
      }),
    [canViewCost, rows],
  )

  const hasAnyRowAntiLoss = useMemo(
    () =>
      rows.some(
        (r, idx) =>
          canViewCost && toMoneyCents(r.unitHpp) > 0 && rowAntiLossResults[idx]?.isLoss,
      ),
    [canViewCost, rowAntiLossResults, rows],
  )

  const totalHppCents = useMemo(
    () =>
      rows.reduce(
        (sum, r) =>
          sum + (canViewCost ? Math.max(0, toMoneyCents(r.unitHpp)) : 0) * Math.max(1, r.qty),
        0,
      ),
    [canViewCost, rows],
  )

  const saleAntiLoss = useMemo(
    () => checkSaleAntiLoss(totalHppCents / 100, subtotalCents / 100, discountCents / 100),
    [discountCents, subtotalCents, totalHppCents],
  )

  function updateRow(rowId: string, patch: Partial<WizardSaleRow>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)))
  }

  function focusWizardQtyOrPrice(rowId: string, hasSellPrice: boolean) {
    setActiveRowId(rowId)
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = hasSellPrice ? rowQtyRefs.current[rowId] : rowPriceRefs.current[rowId]
        if (el) {
          el.focus({ preventScroll: true })
          el.select()
        }
      }, 20)
    })
  }

  function applyWizardMatchedItem(
    rowId: string,
    match: BarcodeLookupMatchDto,
    scannedCode?: string | null,
  ) {
    setErrorMsg('')
    setUnregisteredBarcodeNotice(null)

    const currentRow = rows.find((r) => r.rowId === rowId)
    const cleanScan = (scannedCode || match.barcode || '').trim()
    const priceCents = toMoneyCents(match.sell_price)
    const hppCents = canViewCost && match.unit_cost ? toMoneyCents(match.unit_cost) : 0
    const nextPriceStr = priceCents > 0 ? String(Math.round(priceCents / 100)) : ''
    const nextHppStr = hppCents > 0 ? String(Math.round(hppCents / 100)) : ''

    const sameScannedItem =
      currentRow &&
      cleanScan &&
      currentRow.scannedBarcode?.toLowerCase() === cleanScan.toLowerCase() &&
      currentRow.itemName.trim().toLowerCase() === match.item_name.trim().toLowerCase()

    if (sameScannedItem && currentRow) {
      updateRow(rowId, { qty: Math.max(1, currentRow.qty + 1) })
      focusWizardQtyOrPrice(rowId, toMoneyCents(currentRow.unitPrice || nextPriceStr) > 0)
      return
    }

    const linkWarehouse = !directScanNoWarehouse && match.use_existing_stock
    updateRow(rowId, {
      itemName: match.item_name,
      sourceMode: linkWarehouse && match.match_source === 'koi_catalog' ? 'catalog' : 'direct',
      koiItemPublicId: linkWarehouse ? match.koi_item_public_id : null,
      warehousePublicId: linkWarehouse ? match.warehouse_public_id : null,
      sourceModule: linkWarehouse ? match.source_module : 'core',
      sourceRefId: linkWarehouse ? match.source_ref_id : null,
      useExistingStock: linkWarehouse && match.match_source !== 'koi_catalog',
      maxStock: linkWarehouse ? match.available_qty : null,
      stockBadge: linkWarehouse
        ? `Terhubung: ${match.warehouse_name || 'Gudang'} · Sisa ${match.available_qty} ${match.unit_label}`
        : null,
      qty: 1,
      unitLabel: match.unit_label || 'pcs',
      unitPrice: nextPriceStr,
      unitHpp: nextHppStr,
      showCatalogPicker: false,
      itemCode: match.match_source === 'master_item' ? match.sku_or_code || null : null,
      scannedBarcode: cleanScan || null,
    })
    focusWizardQtyOrPrice(rowId, priceCents > 0)
  }

  async function handleWizardBarcodeLookup(rowId: string, rawCode: string) {
    const clean = normalizeBarcodeInput(rawCode)
    if (!clean || barcodeLookupBusy) return
    setBarcodeLookupBusy(true)
    setErrorMsg('')
    setUnregisteredBarcodeNotice(null)
    try {
      const res = await lookupPosBarcode(clean)
      if (res.matches.length === 0) {
        setUnregisteredBarcodeNotice({ rowId, code: clean })
        focusWizardRowSearch(rowId)
        return
      }
      if (res.duplicate_barcode || res.matches.length > 1) {
        setDuplicateScanState({
          rowId,
          code: res.code || clean,
          detectedFormat: res.detected_format,
          matches: res.matches,
        })
        return
      }
      applyWizardMatchedItem(rowId, res.matches[0], res.code || clean)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memeriksa kode barcode/QR.')
    } finally {
      setBarcodeLookupBusy(false)
    }
  }

  function handleWizardMasterItemSelect(rowId: string, item: MasterItemLookupDto) {
    setErrorMsg('')
    setUnregisteredBarcodeNotice(null)
    const priceCents = toMoneyCents(item.default_sell_price)
    const hppCents = canViewCost && item.default_cost_price ? toMoneyCents(item.default_cost_price) : 0
    updateRow(rowId, {
      itemName: item.name,
      sourceMode: 'direct',
      koiItemPublicId: null,
      warehousePublicId: null,
      sourceModule: 'core',
      sourceRefId: null,
      useExistingStock: false,
      maxStock: null,
      stockBadge: null,
      qty: 1,
      unitLabel: item.unit_label || 'pcs',
      unitPrice: priceCents > 0 ? String(Math.round(priceCents / 100)) : '',
      unitHpp: hppCents > 0 ? String(Math.round(hppCents / 100)) : '',
      itemCode: item.item_code || null,
      scannedBarcode: item.barcode || null,
    })
    focusWizardQtyOrPrice(rowId, priceCents > 0)
  }

  function handleNextFromStep1() {
    setErrorMsg('')
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i]
      if (!r.itemName.trim()) {
        setErrorMsg(`Nama barang/ikan pada baris ${i + 1} belum diisi.`)
        return
      }
      if (toMoneyCents(r.unitPrice) <= 0) {
        setErrorMsg(`Harga jual pada baris ${i + 1} wajib lebih dari Rp 0.`)
        return
      }
      if (r.maxStock !== null && r.qty > r.maxStock) {
        setErrorMsg(`Stok '${r.itemName}' di gudang/panen tersisa ${r.maxStock}.`)
        return
      }
      if (canViewCost && toMoneyCents(r.unitHpp) > 0 && rowAntiLossResults[i]?.isLoss) {
        setErrorMsg(buildItemAntiLossMessage(rowAntiLossResults[i].minPrice, canViewCost))
        return
      }
    }
    setStep(2)
  }

  async function handleSaveSale() {
    if (!canCreate || submitting) return
    setErrorMsg('')
    if (hasAnyRowAntiLoss || saleAntiLoss.isLoss) {
      setErrorMsg(buildSaleAntiLossMessage(saleAntiLoss.minTotalSales, canViewCost))
      return
    }
    if (hasInvalidShippingDate) {
      setErrorMsg('Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman.')
      return
    }
    if (shippingImageBusy) {
      setErrorMsg('Tunggu proses kompresi foto resi selesai.')
      return
    }

    const activeBranchId = boot?.default_branch_id || null
    const needAccount =
      paymentMethod === 'transfer' ||
      (paymentMethod === 'tempo' && dpChannel === 'transfer')

    const firstRowAttachment = rows.find((r) => Boolean(r.attachmentUrl))?.attachmentUrl || null

    setSubmitting(true)
    try {
      const created = await createPosSale({
        client_request_id: clientRequestId,
        branch_public_id: activeBranchId,
        customer_public_id: customerPublicId,
        customer_name:
          deliveryMode === 'delivery' && customerName.trim()
            ? customerName.trim()
            : customerName.trim() || 'Pembeli Langsung',
        customer_whatsapp:
          hasShipping && customerWa.trim() ? customerWa.trim() : null,
        shipping_recipient_name: hasShipping
          ? customerName.trim() || 'Pembeli Langsung'
          : null,
        shipping_recipient_phone:
          hasShipping && customerWa.trim() ? customerWa.trim() : null,
        shipping_address:
          hasShipping && shippingAddress.trim()
            ? shippingAddress.trim()
            : null,
        has_shipping: hasShipping,
        shipping_provider:
          hasShipping && shippingProvider.trim()
            ? shippingProvider.trim()
            : null,
        shipping_fee: centsToDecimalString(rawShippingCents),
        shipping_payer: shippingPayer,
        packing_name:
          hasShipping && packingName.trim() ? packingName.trim() : null,
        packing_fee: centsToDecimalString(rawPackingCents),
        packing_payer: packingPayer,
        estimated_shipping_days:
          hasShipping && estimatedShippingDays.trim() !== ''
            ? Number(estimatedShippingDays)
            : null,
        shipping_date: hasShipping && shippingDate ? shippingDate : null,
        estimated_arrival_date:
          hasShipping && estimatedArrivalDate ? estimatedArrivalDate : null,
        shipping_receipt_url: hasShipping ? shippingReceiptUrl : null,
        discount_amount: centsToDecimalString(discountCents),
        payment_method: paymentMethod,
        dp_payment_channel: paymentMethod === 'tempo' ? dpChannel : null,
        payment_account_public_id:
          needAccount && selectedAccountId ? selectedAccountId : null,
        paid_amount:
          paymentMethod === 'tempo'
            ? centsToDecimalString(Math.max(0, toMoneyCents(dpAmountInput)))
            : centsToDecimalString(grandTotalCents),
        due_date:
          paymentMethod === 'tempo' ? dueDate || getDatePresetRange('today').endDate : null,
        attachment_url:
          (paymentMethod === 'qris' ||
          paymentMethod === 'transfer' ||
          (paymentMethod === 'tempo' &&
            (dpChannel === 'qris' || dpChannel === 'transfer') &&
            toMoneyCents(dpAmountInput) > 0)
            ? paymentProofUrl
            : null) || firstRowAttachment,
        items: rows.map((r) => ({
          source_mode: r.sourceMode,
          koi_item_public_id: r.sourceMode === 'catalog' ? r.koiItemPublicId : null,
          warehouse_public_id: r.warehousePublicId,
          item_code: r.itemCode || null,
          barcode: r.scannedBarcode || null,
          unit_label: r.unitLabel.trim() || 'pcs',
          item_name: r.itemName.trim(),
          qty: Math.max(1, r.qty),
          unit_hpp:
            r.sourceMode === 'catalog'
              ? null
              : canViewCost && toMoneyCents(r.unitHpp) > 0
                ? centsToDecimalString(toMoneyCents(r.unitHpp))
                : '0.00',
          unit_price: centsToDecimalString(toMoneyCents(r.unitPrice)),
          attachment_url: r.attachmentUrl,
          source_module: r.sourceModule,
          source_ref_id: r.sourceRefId,
          use_existing_stock: r.useExistingStock,
          is_listed_online: r.isListedOnline,
        })),
      })
      setCreatedSale(created)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penjualan.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleResetWizard() {
    setRows([makeEmptyRow()])
    setDeliveryMode('pickup')
    setCustomerPublicId(null)
    setCustomerName('')
    setMatchedCustomerCredit(null)
    setCustomerWa('')
    setShippingAddress('')
    setShippingProvider('')
    setShippingFeeInput('')
    setShippingPayer('buyer')
    setPackingName('')
    setPackingFeeInput('')
    setPackingPayer('buyer')
    setEstimatedShippingDays('')
    setShippingDate(getTodayLocalIsoDate())
    setEstimatedArrivalDate('')
    setShippingReceiptUrl(null)
    setDiscountInput('')
    setPaymentMethod(
      boot?.active_payment_methods.includes('cash')
        ? 'cash'
        : boot?.active_payment_methods[0] || 'cash',
    )
    setDpAmountInput('')
    setPaymentProofUrl(null)
    setCreatedSale(null)
    setPrintFeedback('')
    setErrorMsg('')
    setStep(1)
    setClientRequestId(generateClientRequestId())
  }

  function handlePrintThermal() {
    if (!createdSale) return
    const fallbackSettings = boot?.settings || {
      farm_name: 'Niatra Farm',
      farm_address: null,
      store_whatsapp: null,
      logo_url: null,
      is_pkp: false,
      tax_enabled: false,
      tax_percent: '0.00',
      umkm_final_tax_enabled: false,
      umkm_final_tax_percent: '0.50',
      receipt_paper_size: '58mm' as const,
      receipt_show_logo: true,
      receipt_show_whatsapp: true,
      receipt_header_note: null,
      receipt_footer_note: null,
      qris_image_url: null,
    }
    const mode = triggerReceiptPrint(
      {
        paperSize: fallbackSettings.receipt_paper_size,
        farmName: fallbackSettings.farm_name,
        farmAddress: fallbackSettings.farm_address,
        storeWhatsapp: fallbackSettings.store_whatsapp,
        show_whatsapp: fallbackSettings.receipt_show_whatsapp,
        headerNote: fallbackSettings.receipt_header_note,
        footerNote: fallbackSettings.receipt_footer_note,
        sale: createdSale,
      },
      (res) => setPrintFeedback(res.message),
    )
    if (mode === 'browser') {
      setReceiptModalOpen(true)
    } else {
      setPrintFeedback('Mengirim struk ke printer Bluetooth...')
    }
  }

  async function handleSendWa() {
    if (!createdSale) return
    const wa = normalizeWhatsappNumber(createdSale.customer_whatsapp)
    if (wa) {
      window.open(
        `https://wa.me/${wa}?text=${encodeURIComponent(createdSale.whatsapp_receipt_text)}`,
        '_blank',
        'noopener,noreferrer',
      )
      return
    }
    try {
      await navigator.clipboard.writeText(createdSale.whatsapp_receipt_text)
      setPrintFeedback('Nomor WA kosong — teks nota berhasil disalin, tinggal tempel di WhatsApp.')
    } catch {
      setPrintFeedback('Silakan salin isi nota dari pratinjau cetak.')
    }
  }

  if (!canCreate) {
    return (
      <AppShell title="Wizard Penjualan" subtitle="Catat Penjualan Cepat">
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Penjualan"
          message="Peran akun Anda tidak memiliki izin mencatat transaksi Kasir POS."
        />
      </AppShell>
    )
  }

  const stepPrompts: Record<1 | 2 | 3, string> = {
    1: 'Jual apa hari ini?',
    2: 'Dikirim ke mana & siapa pembelinya?',
    3: 'Pembeli bayar pakai apa?',
  }

  const availableMethods: SalePaymentMethod[] =
    boot && boot.active_payment_methods.length > 0
      ? boot.active_payment_methods
      : ['cash', 'transfer', 'qris', 'tempo']

  return (
    <WizardShell
      title="Catat Penjualan"
      subtitle="Panduan Kasir Langkah Demi Langkah"
      currentStep={step}
      totalSteps={3}
      stepPrompt={stepPrompts[step]}
      onBack={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2) : 1))}
      fullModeTo="/app/pos"
      fullModeLabel="Buka Mode Lengkap"
      isCompleted={Boolean(createdSale)}
    >
      {(!isOnline || boot?.isCachedOffline || pendingCount > 0 || syncing) && (
        <div
          data-testid="wizard-sale-sync-banner"
          className="rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
        >
          {syncing
            ? 'Menyinkronkan penjualan offline ke server...'
            : !isOnline || boot?.isCachedOffline
              ? 'Mode Offline — penjualan tetap bisa dicatat sekarang & dikirim otomatis saat sinyal internet kembali.'
              : `${pendingCount} transaksi lokal menunggu sinkronisasi otomatis.`}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
        >
          {errorMsg}
        </div>
      )}

      {createdSale ? (
        <section
          data-testid="wizard-sale-success"
          className="pond-card anim-panel-enter flex flex-col items-center gap-3 p-4 text-center lg:p-6"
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
                Penjualan Berhasil Dicatat!
              </h2>
              {createdSale.offline_queued && (
                <span className="pond-chip bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                  Tersimpan Offline
                </span>
              )}
            </div>
            <p className="mt-1 text-[13px] font-semibold text-[#5B7A8C]">
              Nota {createdSale.invoice_number} · {createdSale.customer_name}
            </p>
            <p className="mt-1 text-[22px] font-extrabold text-[#0A6EBD]">
              {formatRupiah(createdSale.grand_total)}
            </p>
          </div>

          {printFeedback && (
            <p className="w-full rounded-[10px] bg-[#D9F0FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {printFeedback}
            </p>
          )}

          <div className="grid w-full grid-cols-1 gap-[6px] sm:grid-cols-2">
            <button
              type="button"
              onClick={handlePrintThermal}
              className="pond-btn-primary anim-bounce-btn min-h-[48px] px-4 text-[13.5px]"
            >
              Cetak Struk Thermal
            </button>
            <button
              type="button"
              onClick={() => void handleSendWa()}
              className="pond-btn-secondary anim-bounce-btn min-h-[48px] px-4 text-[13.5px]"
            >
              Kirim Nota ke WA
            </button>
            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              className="anim-bounce-btn min-h-[44px] rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] sm:col-span-2"
            >
              Lihat / Cetak Data Lengkap Nota
            </button>
            {createdSale.has_shipping && (
              <button
                type="button"
                data-testid="wizard-print-shipping-a5-btn"
                onClick={() => setShippingLabelSale(createdSale)}
                className="anim-bounce-btn min-h-[48px] rounded-[14px] border-2 border-[#063A5E] bg-[#0A6EBD] px-4 text-[13.5px] font-extrabold text-white shadow-sm hover:bg-[#085A9C] sm:col-span-2"
              >
                Cetak Resi Pengiriman (A5 Landscape)
              </button>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-[6px] pt-1">
            <button
              type="button"
              onClick={handleResetWizard}
              className="anim-bounce-btn min-h-[44px] rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[12.5px] font-extrabold text-[#0A6EBD]"
            >
              Catat Penjualan Lagi
            </button>
            <Link
              to="/app/dashboard"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12.5px] font-bold text-[#063A5E]"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </section>
      ) : step === 1 ? (
        <section className="flex flex-col gap-[8px]">
          {/* Bar Mode Tanpa Ambil Gudang + Pintasan Keyboard Ramah Petani */}
          <div className="pond-card flex flex-wrap items-center justify-between gap-2 p-[8px] sm:px-3 sm:py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="wizard-scan-mode-direct-btn"
                onClick={() => setDirectScanNoWarehouse(true)}
                className={`anim-bounce-btn min-h-[36px] rounded-[999px] border px-2.5 text-[11px] font-bold ${
                  directScanNoWarehouse
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Penjualan Langsung (Tanpa Potong Gudang)
              </button>
              <button
                type="button"
                data-testid="wizard-scan-mode-warehouse-btn"
                onClick={() => setDirectScanNoWarehouse(false)}
                className={`anim-bounce-btn min-h-[36px] rounded-[999px] border px-2.5 text-[11px] font-bold ${
                  !directScanNoWarehouse
                    ? 'border-[#0A6EBD] bg-[#D9F0FB] text-[#063A5E]'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Hubungkan Stok Gudang
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => focusWizardRowSearch()}
                className="anim-bounce-btn inline-flex min-h-[32px] items-center gap-1 rounded-[999px] border border-[#0A6EBD]/30 bg-[#EFF8FD] px-2 py-0.5 text-[10.5px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                <kbd className="rounded bg-white px-1 font-mono text-[9.5px] font-extrabold text-[#0A6EBD]">
                  Alt+S
                </kbd>
                <span>Cari</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = activeRowId || rows[0]?.rowId
                  if (target) setScannerTargetRowId(target)
                }}
                className="anim-bounce-btn inline-flex min-h-[32px] items-center gap-1 rounded-[999px] border border-[#2EC5E6]/55 bg-[#D9F0FB] px-2 py-0.5 text-[10.5px] font-bold text-[#063A5E] hover:bg-[#BAE6FD]"
              >
                <kbd className="rounded bg-white px-1 font-mono text-[9.5px] font-extrabold text-[#0A6EBD]">
                  Alt+B
                </kbd>
                <span>Scan Kamera</span>
              </button>
            </div>
          </div>

          {rows.map((row, idx) => (
            <div key={row.rowId} className="pond-card flex flex-col gap-2.5 p-[8px] sm:p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-extrabold text-[#063A5E]">
                  Barang / Ikan #{idx + 1}
                </span>
                <div className="flex items-center gap-1.5">
                  {boot && boot.catalog_items.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(row.rowId, { showCatalogPicker: !row.showCatalogPicker })
                      }
                      className="rounded-[8px] bg-[#D9F0FB] px-2.5 py-1 text-[11px] font-bold text-[#0A6EBD]"
                    >
                      {row.showCatalogPicker ? 'Tutup Katalog' : 'Pilih dari Katalog'}
                    </button>
                  )}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.filter((item) => item.rowId !== row.rowId))
                      }
                      className="rounded-[8px] bg-[var(--danger-bg)] px-2 py-1 text-[11px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              {row.showCatalogPicker && boot && boot.catalog_items.length > 0 && (
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] p-2">
                  {boot.catalog_items.map((koi) => (
                    <button
                      key={koi.public_id}
                      type="button"
                      onClick={() =>
                        updateRow(row.rowId, {
                          sourceMode: 'catalog',
                          koiItemPublicId: koi.public_id,
                          itemName: `${koi.name} (${koi.size_cm}cm)`,
                          unitLabel: 'ekor',
                          unitPrice: String(Math.round(Number(koi.promo_price || koi.sell_price))),
                          unitHpp: koi.cost_price ? String(Math.round(Number(koi.cost_price))) : '',
                          showCatalogPicker: false,
                        })
                      }
                      className="flex w-full items-center justify-between rounded-[10px] bg-white px-2.5 py-2 text-left text-[12px] hover:bg-[#D9F0FB]"
                    >
                      <span className="truncate font-bold text-[#0B2A3F]">
                        {koi.name} · {koi.size_cm}cm (Stok {koi.stock_qty})
                      </span>
                      <span className="shrink-0 font-extrabold text-[#0A6EBD]">
                        {formatRupiah(koi.promo_price || koi.sell_price)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label
                    htmlFor={`wizard-sale-search-${row.rowId}`}
                    className="pond-meta font-bold text-[#0B2A3F]"
                  >
                    Nama Barang / Ikan atau Scan Barcode/QR
                  </label>
                  {row.scannedBarcode && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                      <span>
                        Kode: {row.scannedBarcode} ·{' '}
                        {row.useExistingStock ? 'Potong Gudang' : 'Ikut Tersimpan ke Master'}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateRow(row.rowId, { scannedBarcode: null })}
                        className="ml-0.5 rounded px-1 text-[#0A6EBD] underline"
                      >
                        Lepas
                      </button>
                    </span>
                  )}
                </div>
                <SmartItemNameInput
                  id={`wizard-sale-search-${row.rowId}`}
                  testId={`wizard-sale-item-name-${idx}`}
                  inputRef={(el) => {
                    rowSearchRefs.current[row.rowId] = el
                  }}
                  value={row.itemName}
                  showAutoSaveNewHint={row.sourceMode === 'direct' && !row.stockBadge}
                  autoSaveHintText="Barang baru — otomatis tersimpan ke Master Barang & Gudang outlet saat nota disimpan."
                  onChange={(nextName) => {
                    setActiveRowId(row.rowId)
                    if (
                      unregisteredBarcodeNotice?.rowId === row.rowId &&
                      nextName.trim() !== unregisteredBarcodeNotice.code
                    ) {
                      setUnregisteredBarcodeNotice(null)
                    }
                    updateRow(row.rowId, {
                      itemName: nextName,
                      sourceMode: 'direct',
                      koiItemPublicId: null,
                      warehousePublicId: null,
                      sourceModule: 'core',
                      sourceRefId: null,
                      useExistingStock: false,
                      stockBadge: null,
                      maxStock: null,
                      itemCode: null,
                    })
                  }}
                  onSelectMasterItem={(item) => handleWizardMasterItemSelect(row.rowId, item)}
                  onEnterWithoutSelection={(raw) => {
                    const clean = normalizeBarcodeInput(raw)
                    if (!clean) return
                    if (isLikelyBarcodeQuery(clean) || !row.unitPrice.trim()) {
                      void handleWizardBarcodeLookup(row.rowId, clean)
                    }
                  }}
                  rightAccessory={
                    <button
                      type="button"
                      data-testid={`wizard-sale-camera-btn-${idx}`}
                      onClick={() => {
                        setActiveRowId(row.rowId)
                        setScannerTargetRowId(row.rowId)
                      }}
                      aria-label={`Scan barcode atau QR untuk baris ${idx + 1}`}
                      className="mt-0.5 inline-flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 text-[#063A5E] hover:bg-[#D9F0FB]"
                    >
                      <svg
                        width="19"
                        height="19"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        aria-hidden="true"
                      >
                        <path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                        <circle cx="12" cy="13" r="3.5" />
                      </svg>
                    </button>
                  }
                  activeStockBadge={row.stockBadge}
                  onClearStockLink={() =>
                    updateRow(row.rowId, {
                      sourceMode: 'direct',
                      koiItemPublicId: null,
                      warehousePublicId: null,
                      sourceModule: 'core',
                      sourceRefId: null,
                      useExistingStock: false,
                      stockBadge: null,
                      maxStock: null,
                    })
                  }
                  onSelectStockAction={(choice: StockChoiceResult) => {
                    if (choice.action === 'new_item' || !choice.stockItem) {
                      updateRow(row.rowId, {
                        sourceMode: 'direct',
                        koiItemPublicId: null,
                        warehousePublicId: null,
                        sourceModule: 'core',
                        sourceRefId: null,
                        useExistingStock: false,
                        stockBadge: null,
                        maxStock: null,
                      })
                      return
                    }
                    const st = choice.stockItem
                    updateRow(row.rowId, {
                      itemName: st.item_name,
                      sourceMode: st.stock_source === 'koi_catalog' ? 'catalog' : 'direct',
                      koiItemPublicId: st.koi_item_public_id,
                      warehousePublicId: st.warehouse_public_id,
                      sourceModule: st.source_module,
                      sourceRefId: st.source_ref_id,
                      useExistingStock: st.stock_source === 'warehouse_stock',
                      maxStock: st.available_qty,
                      unitLabel: st.unit_label || row.unitLabel || 'pcs',
                      stockBadge: `Terhubung: ${st.source_badge} (${st.warehouse_name || 'Gudang'}) · Sisa ${st.available_qty} ${st.unit_label}`,
                      unitPrice:
                        st.sell_price && Number(st.sell_price) > 0
                          ? String(Math.round(Number(st.sell_price)))
                          : row.unitPrice,
                      unitHpp:
                        st.unit_cost && canViewCost
                          ? String(Math.round(Number(st.unit_cost)))
                          : row.unitHpp,
                    })
                  }}
                  placeholder="Ketik min. 2 huruf atau scan barcode/QR"
                  className="pond-input mt-0.5 min-h-[46px] w-full flex-1 px-3 text-[14px] font-bold"
                />
                {unregisteredBarcodeNotice?.rowId === row.rowId && (
                  <div
                    role="alert"
                    data-testid={`wizard-barcode-unregistered-${idx}`}
                    className="mt-1.5 flex flex-col gap-1.5 rounded-[12px] border border-[#F59E0B] bg-[#FEF3C7] p-2.5 text-[#0B2A3F]"
                  >
                    <p className="text-[12px] font-extrabold text-[#92400E]">
                      Kode "{unregisteredBarcodeNotice.code}" belum terdata di barang toko/gudang.
                    </p>
                    <p className="text-[11.5px] font-medium text-[#0B2A3F]">
                      Pakai kode ini untuk <strong>catat barang baru</strong> (otomatis disimpan ke Master Barang &amp; Gudang saat nota disimpan), atau cari nama item lain.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        data-testid={`wizard-barcode-register-new-${idx}`}
                        onClick={() => {
                          const targetRowId = row.rowId
                          const scanned = unregisteredBarcodeNotice.code
                          setUnregisteredBarcodeNotice(null)
                          updateRow(targetRowId, { itemName: '', scannedBarcode: scanned })
                          focusWizardRowSearch(targetRowId)
                        }}
                        className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-bold text-white"
                      >
                        Pakai Kode untuk Barang Baru
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetRowId = row.rowId
                          setUnregisteredBarcodeNotice(null)
                          updateRow(targetRowId, { itemName: '', scannedBarcode: null })
                          focusWizardRowSearch(targetRowId)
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

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="pond-meta font-bold text-[#0B2A3F]">Jumlah</label>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateRow(row.rowId, { qty: Math.max(1, row.qty - 1) })}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                    >
                      −
                    </button>
                    <input
                      ref={(el) => {
                        rowQtyRefs.current[row.rowId] = el
                      }}
                      type="number"
                      min={1}
                      data-testid={`wizard-sale-item-qty-${idx}`}
                      value={row.qty}
                      onFocus={(e) => {
                        setActiveRowId(row.rowId)
                        e.currentTarget.select()
                      }}
                      onChange={(e) =>
                        updateRow(row.rowId, { qty: Math.max(1, Number(e.target.value) || 1) })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          focusWizardRowSearch(row.rowId)
                        }
                      }}
                      className="pond-input min-h-[46px] w-full text-center text-[16px] font-extrabold"
                    />
                    <button
                      type="button"
                      onClick={() => updateRow(row.rowId, { qty: row.qty + 1 })}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="pond-meta font-bold text-[#0B2A3F]">Satuan</label>
                  <input
                    type="text"
                    maxLength={24}
                    data-testid={`wizard-sale-item-unit-${idx}`}
                    value={row.unitLabel}
                    onChange={(e) => updateRow(row.rowId, { unitLabel: e.target.value })}
                    placeholder="pcs / ekor"
                    className="pond-input mt-0.5 min-h-[46px] w-full px-2.5 text-center text-[13px] font-bold"
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    Harga Jual per {row.unitLabel.trim() || 'Satuan'}
                  </label>
                  <RupiahInput
                    testId={`wizard-sale-item-price-${idx}`}
                    inputRef={(el) => {
                      rowPriceRefs.current[row.rowId] = el
                    }}
                    value={row.unitPrice}
                    onChange={(raw) => updateRow(row.rowId, { unitPrice: raw })}
                    placeholder="250.000"
                    className="mt-0.5 min-h-[46px]"
                    inputClassName="text-[16px] font-extrabold text-[#0A6EBD]"
                  />
                  {(() => {
                    const rowHppNum = canViewCost ? Math.max(0, toMoneyCents(row.unitHpp)) / 100 : 0
                    const rowPriceNum = Math.max(0, toMoneyCents(row.unitPrice)) / 100
                    const rowCheck = rowAntiLossResults[idx]
                    if (!rowCheck || rowHppNum <= 0) return null
                    if (row.unitPrice.trim() !== '' && rowCheck.isLoss) {
                      return (
                        <div
                          role="alert"
                          data-testid={`wizard-sale-item-antiloss-${idx}`}
                          className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-1.5 text-[11.5px] font-bold text-[#EF4444]"
                        >
                          {buildItemAntiLossMessage(rowCheck.minPrice, canViewCost)}
                        </div>
                      )
                    }
                    if (canViewCost && rowPriceNum === 0) {
                      return (
                        <p className="mt-1 text-[11px] font-semibold text-[#5B7A8C]">
                          Minimal untung +2%: Rp {formatRupiahDot(rowCheck.minPrice)}
                        </p>
                      )
                    }
                    if (canViewCost && rowPriceNum > 0 && !rowCheck.isLoss) {
                      return (
                        <p
                          data-testid={`wizard-sale-item-margin-ok-${idx}`}
                          className="mt-1 text-[11px] font-bold text-[#0A6EBD]"
                        >
                          Estimasi untung: +{rowCheck.marginPercent}% (Aman)
                        </p>
                      )
                    }
                    return null
                  })()}
                </div>
              </div>

              {canViewCost && (
                <div>
                  <label className="pond-meta font-bold text-[#5B7A8C]">
                    Harga Modal / HPP per Buah (Opsional)
                  </label>
                  <RupiahInput
                    testId="wizard-sale-hpp-input"
                    value={row.unitHpp}
                    onChange={(raw) => updateRow(row.rowId, { unitHpp: raw })}
                    placeholder="150.000"
                    className="mt-0.5 min-h-[42px]"
                    inputClassName="text-[13.5px] font-bold"
                  />
                </div>
              )}

              <TransactionImagePicker
                compact
                attachmentUrl={row.attachmentUrl}
                onChange={(url) => updateRow(row.rowId, { attachmentUrl: url })}
                onProcessingChange={(busy) =>
                  setImageBusyCount((c) => Math.max(0, c + (busy ? 1 : -1)))
                }
                label="Tambah Foto Item / Ikan (Opsional)"
                testId={`wizard-sale-image-${idx}`}
              />

              {row.sourceMode === 'direct' && (
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-1.5 text-[12px] font-bold text-[#063A5E]">
                  <input
                    type="checkbox"
                    checked={row.isListedOnline}
                    onChange={(e) =>
                      updateRow(row.rowId, { isListedOnline: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#0A6EBD]"
                  />
                  <span>Tampilkan item di Marketplace (jika toko aktif)</span>
                </label>
              )}
            </div>
          ))}

          <button
            type="button"
            data-testid="wizard-sale-add-row-btn"
            disabled={hasAnyRowAntiLoss}
            onClick={() => setRows((prev) => [...prev, makeEmptyRow()])}
            className="pond-btn-secondary anim-bounce-btn min-h-[42px] w-full border-dashed text-[12.5px] disabled:cursor-not-allowed disabled:opacity-50"
          >
            + Tambah Barang Lain
          </button>

          <button
            type="button"
            data-testid="wizard-sale-next-1-btn"
            disabled={imageBusyCount > 0 || hasAnyRowAntiLoss}
            onClick={handleNextFromStep1}
            className="pond-btn-primary anim-bounce-btn min-h-[48px] w-full px-4 text-[14.5px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {imageBusyCount > 0
              ? 'Memproses Gambar...'
              : `Lanjut (${formatRupiah(centsToDecimalString(subtotalCents))}) →`}
          </button>
        </section>
      ) : step === 2 ? (
        <section className="pond-card anim-panel-enter flex flex-col gap-3 p-[8px] sm:p-3 lg:p-4">
          <div>
            <label className="pond-meta font-bold text-[#0B2A3F]">
              Nama Pembeli {deliveryMode === 'pickup' ? '(Opsional)' : ''}
            </label>
            <SmartCustomerNameInput
              testId="wizard-sale-customer-name"
              value={customerName}
              customerPublicId={customerPublicId}
              onCreditMatchChange={setMatchedCustomerCredit}
              onChange={(nextName, pickedId, pickedItem) => {
                setCustomerName(nextName)
                setCustomerPublicId(pickedId)
                if (pickedItem) {
                  const pickedWa = pickedItem.phone || pickedItem.whatsapp || ''
                  if (pickedWa && !customerWa.trim()) {
                    setCustomerWa(pickedWa)
                  }
                  if (pickedItem.address && !shippingAddress.trim()) {
                    setShippingAddress(pickedItem.address)
                  }
                }
              }}
              placeholder="Contoh: Pak Budi / Pembeli Umum"
              className="pond-input mt-0.5 min-h-[44px] w-full px-3"
            />
            <CustomerCreditBanner
              credit={matchedCustomerCredit}
              customerName={matchedCustomerCredit?.name || customerName}
              testId="wizard-customer-credit-banner"
            />
          </div>

          <SaleShippingSection
            hasShipping={hasShipping}
            onHasShippingChange={(next) => setDeliveryMode(next ? 'delivery' : 'pickup')}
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
            shippingRecipientPhone={customerWa}
            onShippingRecipientPhoneChange={setCustomerWa}
            shippingAddress={shippingAddress}
            onShippingAddressChange={setShippingAddress}
            onImageBusyChange={setShippingImageBusy}
            shippingRates={boot?.shipping_rates ?? []}
            packingFees={boot?.packing_fees ?? []}
            testIdPrefix="wizard-shipping"
          />

          <button
            type="button"
            data-testid="wizard-sale-next-2-btn"
            disabled={hasInvalidShippingDate || shippingImageBusy}
            onClick={() => setStep(3)}
            className="pond-btn-primary anim-bounce-btn mt-1 min-h-[48px] w-full px-4 text-[14.5px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {shippingImageBusy
              ? 'Memproses Foto Resi...'
              : 'Lanjut ke Pembayaran \u2192'}
          </button>
        </section>
      ) : (
        <section className="pond-card anim-panel-enter flex flex-col gap-3 p-[8px] sm:p-3 lg:p-4">
          <CustomerCreditBanner
            credit={matchedCustomerCredit}
            customerName={matchedCustomerCredit?.name || customerName}
            testId="wizard-step3-credit-banner"
          />
          {/* Ringkasan Angka Besar */}
          <div className="rounded-[14px] border border-[#2EC5E6] bg-[#EFF8FD] p-3">
            <div className="flex justify-between text-[12.5px] text-[#5B7A8C]">
              <span>Total Belanja ({rows.length} item)</span>
              <span className="font-bold text-[#0B2A3F]">
                {formatRupiah(centsToDecimalString(subtotalCents))}
              </span>
            </div>
            {discountCents > 0 && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#EF4444]">
                <span>Diskon Penjualan</span>
                <span className="font-bold">
                  -{formatRupiah(centsToDecimalString(discountCents))}
                </span>
              </div>
            )}
            {(shippingCents > 0 || packingCents > 0) && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#5B7A8C]">
                <span>Ongkir &amp; Packing (Pembeli)</span>
                <span className="font-bold text-[#0B2A3F]">
                  {formatRupiah(centsToDecimalString(shippingCents + packingCents))}
                </span>
              </div>
            )}
            {(vendorShippingCents > 0 || vendorPackingCents > 0) && (
              <div className="mt-1 flex justify-between text-[12px] text-[#0A6EBD]">
                <span>Ditanggung Vendor (Non-Tagihan)</span>
                <span className="font-bold">
                  {formatRupiah(
                    centsToDecimalString(vendorShippingCents + vendorPackingCents),
                  )}
                </span>
              </div>
            )}
            {isPkpActive && taxCents > 0 && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#5B7A8C]">
                <span>PPN ({boot?.settings.tax_percent}%)</span>
                <span className="font-bold text-[#0B2A3F]">
                  {formatRupiah(centsToDecimalString(taxCents))}
                </span>
              </div>
            )}
            <div className="mt-2 flex items-baseline justify-between border-t border-[#D6EBF7] pt-2">
              <span className="text-[13px] font-extrabold text-[#063A5E]">TOTAL BAYAR</span>
              <span className="text-[22px] font-extrabold text-[#063A5E]">
                {formatRupiah(centsToDecimalString(grandTotalCents))}
              </span>
            </div>
          </div>

          {/* Pilihan Besar Metode Bayar */}
          <div>
            <p className="pond-meta font-bold text-[#0B2A3F]">Pilih Cara Bayar:</p>
            <div className="mt-1 grid grid-cols-2 gap-[6px]">
              {availableMethods.map((method) => {
                const selected = paymentMethod === method
                const label =
                  method === 'cash'
                    ? 'Tunai'
                    : method === 'transfer'
                      ? 'Transfer Bank'
                      : method === 'qris'
                        ? 'QRIS'
                        : method === 'payment_gateway'
                          ? 'Payment Gateway'
                          : 'Tempo / DP'
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`anim-bounce-btn min-h-[48px] rounded-[12px] border px-3 text-[13.5px] font-extrabold ${
                      selected
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white shadow-sm'
                        : 'border-[var(--border)] bg-white text-[#063A5E] hover:bg-[#EFF8FD]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          {(paymentMethod === 'transfer' ||
            (paymentMethod === 'tempo' && dpChannel === 'transfer')) &&
            boot &&
            boot.payment_accounts.length > 0 && (
              <div>
                <p className="pond-meta font-bold text-[#0B2A3F]">Pilih Rekening Tujuan:</p>
                <div className="mt-1 flex flex-wrap gap-[6px]">
                  {boot.payment_accounts.map((acc) => (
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
              </div>
            )}

          {(paymentMethod === 'transfer' ||
            paymentMethod === 'qris' ||
            paymentMethod === 'payment_gateway' ||
            (paymentMethod === 'tempo' &&
              (dpChannel === 'transfer' ||
                dpChannel === 'qris' ||
                dpChannel === 'payment_gateway'))) && (() => {
            const activeAcc =
              boot?.payment_accounts.find((a) => a.public_id === selectedAccountId) ??
              boot?.payment_accounts[0] ??
              null
            const effectiveCh = paymentMethod === 'tempo' ? dpChannel : paymentMethod
            return (
              <PaymentChannelInfoBox
                method={effectiveCh}
                qrisImageUrl={
                  boot?.settings.qris_image_url || user?.tenant?.qris_image_url || null
                }
                bankName={
                  activeAcc?.bank_name ||
                  boot?.settings.bank_name ||
                  user?.tenant?.bank_name ||
                  null
                }
                bankAccountNumber={
                  activeAcc?.account_number ||
                  boot?.settings.bank_account_number ||
                  user?.tenant?.bank_account_number ||
                  null
                }
                bankAccountHolder={
                  activeAcc?.account_holder ||
                  boot?.settings.bank_account_holder ||
                  user?.tenant?.bank_account_holder ||
                  null
                }
                paymentGateways={
                  boot?.active_payment_gateways || user?.tenant?.active_payment_gateways || null
                }
                amount={
                  paymentMethod === 'tempo'
                    ? Number(dpAmountInput) || grandTotalCents / 100
                    : grandTotalCents / 100
                }
                farmName={boot?.settings.farm_name || user?.tenant?.name}
                customerName={matchedCustomerCredit?.name || customerName}
                customerWhatsapp={customerWa}
                proofAttachmentUrl={paymentProofUrl}
                onProofAttachmentChange={
                  paymentMethod === 'qris' ||
                  paymentMethod === 'transfer' ||
                  (paymentMethod === 'tempo' &&
                    (dpChannel === 'qris' || dpChannel === 'transfer') &&
                    Number(dpAmountInput) > 0)
                    ? setPaymentProofUrl
                    : undefined
                }
                onProofProcessingChange={setPaymentProofBusy}
                proofTestId="wizard-payment-proof-picker"
              />
            )
          })()}

          {paymentMethod === 'tempo' && (
            <div className="space-y-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3">
              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    Uang Muka / DP Diterima
                  </label>
                  <RupiahInput
                    value={dpAmountInput}
                    onChange={setDpAmountInput}
                    placeholder="0"
                    className="mt-0.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">Tanggal Jatuh Tempo</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-[6px]">
                {(['cash', 'transfer', 'qris', 'payment_gateway'] as SaleDpChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setDpChannel(ch)}
                    className={`min-h-[40px] flex-1 rounded-[10px] border px-2 text-[11.5px] font-bold ${
                      dpChannel === ch
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[var(--border)] bg-white text-[#063A5E]'
                    }`}
                  >
                    DP{' '}
                    {ch === 'cash'
                      ? 'Tunai'
                      : ch === 'transfer'
                        ? 'Transfer Bank'
                        : ch === 'qris'
                          ? 'QRIS'
                          : 'Payment Gateway'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Diskon Opsional */}
          <div>
            <label className="pond-meta font-bold text-[#0B2A3F]">
              Diskon Penjualan (Opsional)
            </label>
            <RupiahInput
              testId="wizard-sale-discount-input"
              value={discountInput}
              onChange={setDiscountInput}
              placeholder="0"
              className="mt-0.5 min-h-[42px]"
            />
            {(saleAntiLoss.isLoss || hasAnyRowAntiLoss) && (
              <div
                role="alert"
                data-testid="wizard-sale-step3-antiloss-alert"
                className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-2 text-[11.5px] font-bold text-[#EF4444]"
              >
                {buildSaleAntiLossMessage(saleAntiLoss.minTotalSales, canViewCost)}
              </div>
            )}
            {canViewCost && totalHppCents > 0 && !saleAntiLoss.isLoss && !hasAnyRowAntiLoss && (
              <p className="mt-1 text-[11px] font-bold text-[#0A6EBD]">
                Estimasi untung bersih: +{saleAntiLoss.marginPercent}% (Aman)
              </p>
            )}
          </div>

          <button
            type="button"
            data-testid="wizard-sale-submit-btn"
            disabled={
              submitting ||
              saleAntiLoss.isLoss ||
              hasAnyRowAntiLoss ||
              hasInvalidShippingDate ||
              shippingImageBusy ||
              paymentProofBusy
            }
            onClick={() => void handleSaveSale()}
            className="pond-btn-primary anim-bounce-btn mt-1 min-h-[48px] w-full px-4 text-[15px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {submitting ? 'Menyimpan Penjualan...' : 'Simpan Penjualan'}
          </button>
        </section>
      )}

      <ReceiptPreviewModal
        open={receiptModalOpen}
        sale={createdSale}
        settings={boot?.settings || null}
        primaryActionLabel="Catat Penjualan Lagi"
        onClose={() => setReceiptModalOpen(false)}
        onOpenShippingLabel={(s) => setShippingLabelSale(s)}
        onPrimaryAction={() => {
          setReceiptModalOpen(false)
          handleResetWizard()
        }}
      />

      <ShippingLabelA5Print
        open={shippingLabelSale !== null}
        sale={shippingLabelSale}
        settings={boot?.settings || null}
        onClose={() => setShippingLabelSale(null)}
      />

      <BarcodeCameraScannerModal
        open={scannerTargetRowId !== null}
        title="Scan Barcode / QR Penjualan"
        subtitle="Scan barang untuk langsung isi nama, harga, & jumlah tanpa potong gudang."
        onDetected={(code) => {
          const targetRowId = scannerTargetRowId
          setScannerTargetRowId(null)
          if (targetRowId) {
            void handleWizardBarcodeLookup(targetRowId, code)
          }
        }}
        onClose={() => setScannerTargetRowId(null)}
      />

      <BottomSheetModal
        open={duplicateScanState !== null}
        title={
          duplicateScanState ? `Pilih Item (${duplicateScanState.code})` : 'Pilih Item Barcode'
        }
        onClose={() => setDuplicateScanState(null)}
      >
        {duplicateScanState && (
          <div className="flex flex-col gap-2">
            <p className="pond-body text-[var(--text-muted)]">
              Ada {duplicateScanState.matches.length} item yang memakai kode{' '}
              <strong className="text-[#063A5E]">{duplicateScanState.code}</strong> (
              {formatBarcodeLabel(duplicateScanState.detectedFormat)}). Pilih item yang dimaksud:
            </p>
            {duplicateScanState.matches.map((m) => (
              <button
                key={`${m.match_source}-${m.public_id}`}
                type="button"
                data-testid={`wizard-dup-pick-${m.public_id}`}
                onClick={() => {
                  const targetRowId = duplicateScanState.rowId
                  const usedCode = duplicateScanState.code
                  setDuplicateScanState(null)
                  applyWizardMatchedItem(targetRowId, m, usedCode)
                }}
                className="flex min-h-[52px] items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2 text-left transition hover:border-[#0A6EBD] hover:bg-[#D9F0FB]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-[#063A5E]">{m.item_name}</p>
                  <p className="pond-meta text-[#5B7A8C]">
                    {m.warehouse_name || 'Master Barang'} · {m.unit_label}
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
    </WizardShell>
  )
}
