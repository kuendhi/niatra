import { apiFetchBinaryBlob, apiRequest } from './api'
import { notifyMasterItemsMutated } from './masterItemService'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  writeCachedCustomerSuggestions,
} from './customerService'
import {
  dispatchPdfToAndroidOrBrowser,
  enqueueAndroidOfflineAction,
  isAndroidHybridApp,
  isDeviceOffline,
  isNetworkDisconnectError,
  showNiatraToast,
  type PrinterTestResult,
  type ReceiptPrintPayload,
} from '../utils/androidBridge'
import { formatTanggalJamId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { sanitizeUniversalFooterNote } from '../utils/media'
import type { ActivePaymentGatewaySummary, SignerInfoDto } from '../types/niatra'
import {
  readTenantLocalCache,
  searchOfflineStockLookupCache,
  writeTenantLocalCache,
} from '../utils/localOfflineStore'
import type {
  CanonicalSaleDpChannel,
  CanonicalSalePaymentMethod,
} from '../utils/paymentMethods'

export type SaleSourceMode = 'direct' | 'catalog'
export type SalePaymentMethod = CanonicalSalePaymentMethod
export type SaleDpChannel = CanonicalSaleDpChannel
export type SalePaymentStatus = 'paid' | 'partial' | 'unpaid'
export type ShippingPayer = 'buyer' | 'vendor'
export type InventoryMovementType = 'auto_in' | 'stock_in' | 'sale_out' | 'adjustment'

export interface PosSaleItemCreatePayload {
  source_mode: SaleSourceMode
  koi_item_public_id?: string | null
  warehouse_public_id?: string | null
  item_code?: string | null
  barcode?: string | null
  unit_label?: string | null
  item_name?: string | null
  qty: number
  unit_hpp?: string | null
  unit_price: string
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
  use_existing_stock?: boolean
  is_listed_online?: boolean
}

export interface PosVendorInfoDto {
  name: string
  address: string | null
  phone: string | null
  whatsapp: string | null
  logo_url: string | null
}

export interface PosSaleCreatePayload {
  client_request_id: string
  branch_public_id?: string | null
  customer_public_id?: string | null
  customer_name: string
  customer_whatsapp?: string | null
  shipping_recipient_name?: string | null
  shipping_recipient_phone?: string | null
  shipping_address?: string | null
  shipping_provider?: string | null
  shipping_fee: string
  packing_name?: string | null
  packing_fee: string
  has_shipping?: boolean
  shipping_payer?: ShippingPayer
  packing_payer?: ShippingPayer
  estimated_shipping_days?: number | null
  shipping_date?: string | null
  estimated_arrival_date?: string | null
  shipping_receipt_url?: string | null
  discount_amount: string
  payment_method: SalePaymentMethod
  dp_payment_channel?: SaleDpChannel | null
  payment_account_public_id?: string | null
  paid_amount?: string | null
  due_date?: string | null
  notes?: string | null
  attachment_url?: string | null
  items: PosSaleItemCreatePayload[]
}

export interface PosSaleItemDto {
  id: number
  source_mode: SaleSourceMode
  koi_item_id: number | null
  warehouse_id: number | null
  item_name: string
  qty: number
  unit_hpp: string | null
  unit_price: string
  subtotal_hpp: string | null
  subtotal_price: string
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
}

export interface PosSaleDto {
  public_id: string
  branch_id: string
  client_request_id: string
  invoice_number: string
  invoice_no?: string
  transaction_code?: string
  sale_date: string
  customer_public_id?: string | null
  customer_name: string
  customer_company_name?: string | null
  customer_whatsapp: string | null
  shipping_recipient_name?: string | null
  shipping_recipient_phone?: string | null
  shipping_address: string | null
  vendor_info?: PosVendorInfoDto | null
  shipping_provider: string | null
  shipping_fee: string
  packing_name: string | null
  packing_fee: string
  has_shipping?: boolean
  shipping_payer?: ShippingPayer
  packing_payer?: ShippingPayer
  estimated_shipping_days?: number | null
  shipping_date?: string | null
  estimated_arrival_date?: string | null
  shipping_receipt_url?: string | null
  subtotal_sales: string
  discount_amount: string
  dpp_amount: string
  is_pkp_applied: boolean
  tax_percent: string
  tax_amount: string
  grand_total: string
  total_hpp: string | null
  gross_profit: string | null
  payment_method: SalePaymentMethod
  payment_account_id: number | null
  paid_amount: string
  remaining_debt: string
  due_date: string | null
  payment_status: SalePaymentStatus
  notes: string | null
  attachment_url?: string | null
  whatsapp_receipt_text: string
  can_view_cost: boolean
  items_summary?: string | null
  items: PosSaleItemDto[]
  created_at: string
  signer_info?: SignerInfoDto | null
  offline_queued?: boolean
}

export interface PosSaleListResponseDto {
  items: PosSaleDto[]
  total: number
  page: number
  page_size: number
}

export interface PosBootstrapPaymentAccount {
  id: number
  public_id: string
  bank_name: string
  account_number: string
  account_holder: string
}

export interface PosBootstrapShippingRate {
  public_id: string
  method_type: string
  provider_name: string
  region_note: string | null
  base_fee: string
}

export interface PosBootstrapPackingFee {
  public_id: string
  pack_name: string
  capacity_note: string | null
  fee_amount: string
}

export interface PosBootstrapCatalogItem {
  id: number
  public_id: string
  branch_id: string
  pond_id: string | null
  sku: string
  name: string
  variety: string
  size_cm: string
  stock_qty: number
  sell_price: string
  promo_price: string | null
  cost_price: string | null
  primary_photo_url: string | null
}

export interface PosBootstrapWarehouseItem {
  id: number
  public_id: string
  branch_id: string
  name: string
  type: string
  is_default_warehouse: boolean
}

export interface PosBootstrapReceiptSettings {
  farm_name: string
  farm_address: string | null
  store_whatsapp: string | null
  logo_url: string | null
  is_pkp: boolean
  tax_enabled: boolean
  tax_percent: string
  umkm_final_tax_enabled: boolean
  umkm_final_tax_percent: string
  receipt_paper_size: '58mm' | '80mm'
  receipt_show_logo: boolean
  receipt_show_whatsapp: boolean
  receipt_header_note: string | null
  receipt_footer_note: string | null
  qris_image_url: string | null
  bank_name?: string | null
  bank_account_number?: string | null
  bank_account_holder?: string | null
}

export interface PosBootstrapDto {
  settings: PosBootstrapReceiptSettings
  active_payment_methods: SalePaymentMethod[]
  payment_accounts: PosBootstrapPaymentAccount[]
  active_payment_gateways?: ActivePaymentGatewaySummary[]
  shipping_rates: PosBootstrapShippingRate[]
  packing_fees: PosBootstrapPackingFee[]
  receipt_template_body: string
  catalog_items: PosBootstrapCatalogItem[]
  branches: Array<{ public_id: string; name: string; logo_url?: string | null; is_main: boolean }>
  warehouses: PosBootstrapWarehouseItem[]
  default_branch_id: string
  can_view_cost: boolean
  isCachedOffline?: boolean
}

export interface InventoryMovementDto {
  public_id: string
  branch_id: string
  warehouse_id: number
  warehouse_name: string | null
  koi_item_id: number | null
  item_name: string
  category?: string
  unit_label?: string
  current_stock_qty?: number | null
  is_critical?: boolean
  movement_type: InventoryMovementType
  qty: number
  unit_cost: string | null
  total_cost: string | null
  reference_type: string
  reference_id: string | null
  source_module?: string | null
  source_ref_id?: string | null
  barcode?: string | null
  barcode_format?: string | null
  is_listed_online?: boolean
  effective_marketplace_visible?: boolean
  notes: string | null
  created_at: string
}

export interface BarcodeLookupMatchDto {
  match_source: 'koi_catalog' | 'master_item'
  public_id: string
  koi_item_public_id: string | null
  warehouse_public_id: string | null
  warehouse_name: string | null
  item_name: string
  sku_or_code: string | null
  barcode: string | null
  barcode_format: string | null
  unit_label: string
  available_qty: number
  sell_price: string
  unit_cost: string | null
  source_module: string
  source_ref_id: string | null
  use_existing_stock: boolean
}

export interface BarcodeLookupResponseDto {
  code: string
  detected_format: string
  duplicate_barcode: boolean
  matches: BarcodeLookupMatchDto[]
}

export interface InventoryMovementListResponseDto {
  items: InventoryMovementDto[]
  total: number
  page?: number
  page_size?: number
  total_pages?: number
  categories?: string[]
  critical_stock_count?: number
  can_view_cost: boolean
  missing_hpp_count?: number | null
  outlet_is_public_marketplace?: boolean
}

export interface InventoryStockCardItemDto {
  public_id: string
  source_kind: 'koi_catalog' | 'warehouse_master'
  branch_id: string | null
  warehouse_id: number | null
  warehouse_name: string | null
  koi_item_id: number | null
  master_item_public_id: string | null
  item_name: string
  category: string
  item_code: string | null
  barcode: string | null
  barcode_format: string | null
  unit_label: string
  stock_qty: number
  total_in: number
  total_out: number
  unit_hpp: string | null
  sell_price: string
  inventory_value: string | null
  is_critical: boolean
  stock_status: 'aman' | 'kritis' | 'habis'
  is_listed_online: boolean
  effective_marketplace_visible: boolean
  last_movement_at: string | null
}

export interface InventoryStockCardListResponseDto {
  items: InventoryStockCardItemDto[]
  total: number
  page: number
  page_size: number
  total_pages: number
  categories: string[]
  critical_stock_count: number
  total_stock_units: number
  total_inventory_value: string | null
  can_view_cost: boolean
  outlet_is_public_marketplace: boolean
}

export interface InventoryStockInPayload {
  branch_public_id?: string | null
  warehouse_public_id?: string | null
  koi_item_public_id?: string | null
  item_name?: string | null
  category?: string | null
  unit_label?: string | null
  item_code?: string | null
  barcode?: string | null
  movement_type: 'stock_in' | 'adjustment'
  qty: number
  unit_cost: string
  credit_account_code: '1101' | '1102' | '2101' | '3101'
  source_module?: string | null
  source_ref_id?: string | null
  is_listed_online?: boolean
  notes?: string | null
}

export interface StockLookupItemDto {
  stock_source: 'koi_catalog' | 'warehouse_stock'
  item_name: string
  sku?: string | null
  variety?: string | null
  available_qty: number
  unit_label: string
  unit_cost: string | null
  sell_price: string | null
  koi_item_public_id: string | null
  warehouse_public_id: string | null
  warehouse_name: string | null
  source_module: string
  source_badge: string
  source_ref_id: string | null
}

export interface StockLookupResponseDto {
  query: string
  items: StockLookupItemDto[]
  active_modules: string[]
  can_view_cost: boolean
}

export interface ThermalReceiptBridgePayload extends ReceiptPrintPayload {
  sale: PosSaleDto
}

export function generateClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function toMoneyCents(val: string | number | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0
  const cleaned = String(val).replace(/[^\d.-]/g, '')
  if (!cleaned || cleaned === '-' || cleaned === '.') return 0
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed)) return 0
  return Math.round(parsed * 100)
}

export function centsToDecimalString(cents: number): string {
  const safe = Math.round(cents)
  const sign = safe < 0 ? '-' : ''
  const abs = Math.abs(safe)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${whole}.${frac}`
}

import { sendReceiptToAndroidPrinter, showAndroidPrinterToast } from '../utils/androidBridge'

const POS_BOOTSTRAP_CACHE_PREFIX = 'niatra_pos_bootstrap_'

function getPosBootstrapCacheKey(): string {
  try {
    const tenantId = localStorage.getItem('niatra_active_tenant_id') || 'default'
    return `${POS_BOOTSTRAP_CACHE_PREFIX}${tenantId}`
  } catch {
    return `${POS_BOOTSTRAP_CACHE_PREFIX}default`
  }
}

function sanitizeCachedBootstrap(boot: PosBootstrapDto | null): PosBootstrapDto | null {
  if (!boot?.settings) return boot
  return {
    ...boot,
    settings: {
      ...boot.settings,
      receipt_footer_note: boot.settings.receipt_footer_note
        ? sanitizeUniversalFooterNote(boot.settings.receipt_footer_note)
        : boot.settings.receipt_footer_note,
    },
  }
}

export function getCachedPosBootstrap(): PosBootstrapDto | null {
  try {
    const raw = localStorage.getItem(getPosBootstrapCacheKey())
    if (raw) return sanitizeCachedBootstrap(JSON.parse(raw) as PosBootstrapDto)
  } catch {
    // Fallback ke mirror localOfflineStore
  }
  const mirrored = readTenantLocalCache<PosBootstrapDto>(null, 'pos_bootstrap', 'default')
  return sanitizeCachedBootstrap(mirrored?.data ?? null)
}

function saveCachedPosBootstrap(data: PosBootstrapDto): void {
  try {
    localStorage.setItem(getPosBootstrapCacheKey(), JSON.stringify(data))
  } catch {
    // Abaikan jika storage penuh
  }
  writeTenantLocalCache(null, 'pos_bootstrap', 'default', data)
}

export function readOfflinePosReceipts(): PosSaleDto[] {
  const cached = readTenantLocalCache<PosSaleDto[]>(null, 'offline_receipts', 'pos_sales')
  return Array.isArray(cached?.data) ? cached.data : []
}

function saveOfflinePosReceipt(sale: PosSaleDto): void {
  const current = readOfflinePosReceipts()
  const filtered = current.filter((item) => item.client_request_id !== sale.client_request_id)
  writeTenantLocalCache(null, 'offline_receipts', 'pos_sales', [sale, ...filtered].slice(0, 50))
}

export function removeSyncedOfflinePosReceipts(syncedIds: string[]): void {
  if (!syncedIds.length) return
  const idSet = new Set(syncedIds)
  const remaining = readOfflinePosReceipts().filter((item) => !idSet.has(item.client_request_id))
  writeTenantLocalCache(null, 'offline_receipts', 'pos_sales', remaining)
}

function upsertOfflineBuyerSuggestion(payload: PosSaleCreatePayload): void {
  const cleanName = (payload.customer_name || '').trim()
  if (
    !cleanName ||
    payload.customer_public_id ||
    /^(pelanggan umum|pembeli langsung)$/i.test(cleanName)
  ) {
    return
  }
  const existing = readCachedCustomerSuggestions()
  const already = existing.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())
  if (already) return
  writeCachedCustomerSuggestions([
    {
      public_id: `offline-member-${payload.client_request_id}`,
      name: cleanName,
      company_name: null,
      phone: payload.customer_whatsapp || payload.shipping_recipient_phone || null,
      whatsapp: payload.customer_whatsapp || payload.shipping_recipient_phone || null,
      address: payload.shipping_address || null,
      credit_status: 'NEW',
      credit_badge: 'Member Baru (Offline)',
      credit_label: 'MEMBER BARU OFFLINE',
      credit_level: 'normal',
    },
    ...existing,
  ])
}

function buildOfflinePosSaleDto(
  payload: PosSaleCreatePayload,
  boot: PosBootstrapDto | null,
): PosSaleDto {
  const nowIso = new Date().toISOString()
  const shortCode = payload.client_request_id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || '000001'
  const invoiceNo = `OFFLINE-${shortCode}`

  let subtotalCents = 0
  const saleItems: PosSaleItemDto[] = payload.items.map((item, idx) => {
    const catalogMatch =
      item.source_mode === 'catalog' && item.koi_item_public_id
        ? boot?.catalog_items.find((c) => c.public_id === item.koi_item_public_id)
        : undefined
    const unitPriceCents = toMoneyCents(item.unit_price)
    const lineTotalCents = unitPriceCents * item.qty
    subtotalCents += lineTotalCents

    return {
      id: idx + 1,
      source_mode: item.source_mode,
      koi_item_id: catalogMatch?.id ?? null,
      warehouse_id: null,
      item_name: item.item_name || catalogMatch?.name || 'Item Penjualan',
      qty: item.qty,
      unit_hpp: item.unit_hpp ?? null,
      unit_price: centsToDecimalString(unitPriceCents),
      subtotal_hpp: null,
      subtotal_price: centsToDecimalString(lineTotalCents),
      attachment_url: item.attachment_url ?? null,
    }
  })

  const discountCents = Math.min(toMoneyCents(payload.discount_amount), subtotalCents)
  const hasShipping = Boolean(
    payload.has_shipping ??
      (toMoneyCents(payload.shipping_fee) > 0 ||
        toMoneyCents(payload.packing_fee) > 0 ||
        Boolean(payload.shipping_provider)),
  )
  const shippingPayer: ShippingPayer = payload.shipping_payer === 'vendor' ? 'vendor' : 'buyer'
  const packingPayer: ShippingPayer = payload.packing_payer === 'vendor' ? 'vendor' : 'buyer'
  const packingCents = hasShipping ? toMoneyCents(payload.packing_fee) : 0
  const shippingCents = hasShipping ? toMoneyCents(payload.shipping_fee) : 0
  const buyerPackingCents = packingPayer === 'buyer' ? packingCents : 0
  const buyerShippingCents = shippingPayer === 'buyer' ? shippingCents : 0
  const dppCents = Math.max(0, subtotalCents - discountCents + buyerPackingCents)

  const isPkp = Boolean(boot?.settings.is_pkp && boot?.settings.tax_enabled)
  const taxPercentStr = isPkp ? String(boot?.settings.tax_percent || '0.00') : '0.00'
  const taxRate = isPkp ? Number(taxPercentStr) || 0 : 0
  const taxCents = isPkp ? Math.round((dppCents * taxRate) / 100) : 0
  const grandTotalCents = dppCents + taxCents + buyerShippingCents

  const paidCents =
    payload.payment_method === 'tempo'
      ? Math.min(grandTotalCents, Math.max(0, toMoneyCents(payload.paid_amount)))
      : grandTotalCents
  const remainingCents = Math.max(0, grandTotalCents - paidCents)
  const paymentStatus: SalePaymentStatus =
    remainingCents === 0 ? 'paid' : paidCents > 0 ? 'partial' : 'unpaid'

  const farmName = boot?.settings.farm_name || 'Usaha Niatra'
  const shippingInfo =
    hasShipping && payload.shipping_provider
      ? `${payload.shipping_provider}${buyerShippingCents > 0 ? ` (${formatRupiah(centsToDecimalString(buyerShippingCents))})` : ' (Gratis Ongkir)'}`
      : hasShipping
        ? 'Dikirim ke Pembeli'
        : 'Ambil di Tempat Usaha'
  const templateRaw =
    boot?.receipt_template_body ||
    'Halo {{nama_pelanggan}}, nota {{no_nota}} dari {{nama_farm}} sebesar {{total}} ({{tanggal}}). Pengiriman: {{info_kirim}}.'
  const waText = templateRaw
    .replace(/\{\{nama_pelanggan\}\}/g, payload.customer_name || 'Pelanggan')
    .replace(/\{\{nama_farm\}\}/g, farmName)
    .replace(/\{\{no_nota\}\}/g, invoiceNo)
    .replace(/\{\{total\}\}/g, formatRupiah(centsToDecimalString(grandTotalCents)))
    .replace(/\{\{tanggal\}\}/g, formatTanggalJamId(new Date()))
    .replace(/\{\{info_kirim\}\}/g, shippingInfo)

  return {
    public_id: `offline-${payload.client_request_id}`,
    branch_id: payload.branch_public_id || boot?.default_branch_id || '',
    client_request_id: payload.client_request_id,
    invoice_number: invoiceNo,
    invoice_no: invoiceNo,
    transaction_code: invoiceNo,
    sale_date: nowIso,
    customer_public_id: payload.customer_public_id ?? null,
    customer_name: payload.customer_name || 'Pelanggan Umum',
    customer_company_name: null,
    customer_whatsapp: payload.customer_whatsapp ?? null,
    shipping_recipient_name: hasShipping
      ? (payload.shipping_recipient_name || payload.customer_name || 'Pelanggan Umum')
      : null,
    shipping_recipient_phone: hasShipping
      ? (payload.shipping_recipient_phone || payload.customer_whatsapp || null)
      : null,
    shipping_address: hasShipping ? (payload.shipping_address ?? null) : null,
    vendor_info: {
      name: boot?.settings.farm_name || 'Usaha Niatra',
      address: boot?.settings.farm_address ?? null,
      phone: boot?.settings.store_whatsapp ?? null,
      whatsapp: boot?.settings.store_whatsapp ?? null,
      logo_url: boot?.settings.logo_url ?? null,
    },
    shipping_provider: hasShipping ? (payload.shipping_provider ?? null) : null,
    shipping_fee: centsToDecimalString(shippingCents),
    packing_name: hasShipping ? (payload.packing_name ?? null) : null,
    packing_fee: centsToDecimalString(packingCents),
    has_shipping: hasShipping,
    shipping_payer: shippingPayer,
    packing_payer: packingPayer,
    estimated_shipping_days: hasShipping ? (payload.estimated_shipping_days ?? null) : null,
    shipping_date: hasShipping ? (payload.shipping_date ?? null) : null,
    estimated_arrival_date: hasShipping ? (payload.estimated_arrival_date ?? null) : null,
    shipping_receipt_url: hasShipping ? (payload.shipping_receipt_url ?? null) : null,
    subtotal_sales: centsToDecimalString(subtotalCents),
    discount_amount: centsToDecimalString(discountCents),
    dpp_amount: centsToDecimalString(dppCents),
    is_pkp_applied: isPkp,
    tax_percent: taxPercentStr,
    tax_amount: centsToDecimalString(taxCents),
    grand_total: centsToDecimalString(grandTotalCents),
    total_hpp: null,
    gross_profit: null,
    payment_method: payload.payment_method,
    payment_account_id: null,
    paid_amount: centsToDecimalString(paidCents),
    remaining_debt: centsToDecimalString(remainingCents),
    due_date: payload.due_date ?? null,
    payment_status: paymentStatus,
    notes: payload.notes ?? null,
    attachment_url:
      payload.attachment_url ??
      payload.items.find((it) => it.attachment_url)?.attachment_url ??
      null,
    whatsapp_receipt_text: waText,
    can_view_cost: Boolean(boot?.can_view_cost),
    items: saleItems,
    created_at: nowIso,
    offline_queued: true,
  }
}

export function buildThermalReceiptPayloadFromSale(
  sale: PosSaleDto,
  settings?: PosBootstrapReceiptSettings | null,
  tenantId?: string | null,
): ThermalReceiptBridgePayload {
  const effectiveFarmName =
    settings?.farm_name || sale.vendor_info?.name || 'Niatra Farm'
  const effectiveAddress =
    settings?.farm_address ?? sale.vendor_info?.address ?? null
  const effectiveWa =
    settings?.store_whatsapp ?? sale.vendor_info?.whatsapp ?? sale.vendor_info?.phone ?? null
  const showWa =
    settings?.receipt_show_whatsapp ?? Boolean(effectiveWa)

  return {
    tenant_id: tenantId || null,
    direct_no_preview: true,
    paperSize: settings?.receipt_paper_size || '58mm',
    farmName: effectiveFarmName,
    farmAddress: effectiveAddress,
    storeWhatsapp: effectiveWa,
    show_whatsapp: showWa,
    headerNote: settings?.receipt_header_note ?? null,
    footerNote: settings?.receipt_footer_note
      ? sanitizeUniversalFooterNote(settings.receipt_footer_note)
      : null,
    sale,
  }
}

export function triggerDirectThermalPrintNoPreview(
  receiptData: ThermalReceiptBridgePayload,
  onResult?: (result: PrinterTestResult) => void,
): 'android' | 'unavailable' {
  if (isAndroidHybridApp()) {
    void sendReceiptToAndroidPrinter({
      ...receiptData,
      direct_no_preview: true,
    }).then((result) => {
      showAndroidPrinterToast(result)
      onResult?.(result)
    })
    return 'android'
  }

  const msg =
    'Cetak thermal langsung terhubung via Aplikasi Android Niatra (Bluetooth). Buka lewat aplikasi Android untuk mencetak tanpa preview.'
  showNiatraToast(msg, 'warning')
  onResult?.({
    action: 'print_receipt',
    success: false,
    printerName: '',
    pingMs: 0,
    message: msg,
    invoiceNumber: receiptData.sale.invoice_number,
  })
  return 'unavailable'
}

export function triggerReceiptPrint(
  receiptData: ThermalReceiptBridgePayload,
  onAndroidResult?: (result: PrinterTestResult) => void,
): 'android' | 'browser' {
  if (isAndroidHybridApp()) {
    void sendReceiptToAndroidPrinter(receiptData).then((result) => {
      showAndroidPrinterToast(result)
      onAndroidResult?.(result)
    })
    return 'android'
  }
  window.print()
  return 'browser'
}

export async function getPosBootstrap(): Promise<PosBootstrapDto> {
  if (isDeviceOffline()) {
    const cached = getCachedPosBootstrap()
    if (cached) {
      return { ...cached, isCachedOffline: true }
    }
  }
  try {
    const data = await apiRequest<PosBootstrapDto>('/v1/pos/bootstrap')
    saveCachedPosBootstrap(data)
    return { ...data, isCachedOffline: false }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = getCachedPosBootstrap()
      if (cached) {
        return { ...cached, isCachedOffline: true }
      }
    }
    throw err
  }
}

export async function createPosSale(payload: PosSaleCreatePayload): Promise<PosSaleDto> {
  const finalPayload: PosSaleCreatePayload = {
    ...payload,
    client_request_id: payload.client_request_id || generateClientRequestId(),
  }

  const enqueueOffline = (): PosSaleDto => {
    const boot = getCachedPosBootstrap()
    const offlineSale = buildOfflinePosSaleDto(finalPayload, boot)
    saveOfflinePosReceipt(offlineSale)
    upsertOfflineBuyerSuggestion(finalPayload)
    enqueueAndroidOfflineAction({
      clientRequestId: finalPayload.client_request_id,
      actionType: 'pos_sale',
      endpointPath: '/api/v1/pos/sales',
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `POS ${formatRupiah(offlineSale.grand_total)} — ${offlineSale.customer_name}`,
    })
    return offlineSale
  }

  if (isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    const saved = await apiRequest<PosSaleDto>('/v1/pos/sales', {
      method: 'POST',
      body: JSON.stringify(finalPayload),
    })
    void refreshCustomerSuggestionsCache()
    notifyMasterItemsMutated()
    return saved
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function getPosSales(params?: {
  start_date?: string
  end_date?: string
  payment_status?: string
  search?: string
  page?: number
  page_size?: number
}): Promise<PosSaleListResponseDto> {
  const mergeWithOfflineReceipts = (baseItems: PosSaleDto[], totalCount: number): PosSaleListResponseDto => {
    const serverClientIds = new Set(baseItems.map((it) => it.client_request_id).filter(Boolean))
    const pendingOffline = readOfflinePosReceipts().filter(
      (off) => !serverClientIds.has(off.client_request_id),
    )
    const filteredOffline = pendingOffline.filter((row) => {
      if (params?.payment_status && row.payment_status !== params.payment_status) return false
      if (params?.search?.trim()) {
        const kw = params.search.trim().toLowerCase()
        const hay = `${row.invoice_number} ${row.customer_name}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
    const combined = [...filteredOffline, ...baseItems]
    return {
      items: combined,
      total: totalCount + filteredOffline.length,
      page: params?.page || 1,
      page_size: params?.page_size || 20,
    }
  }

  if (isDeviceOffline()) {
    const cached = readTenantLocalCache<PosSaleListResponseDto>(null, 'pos_bootstrap', 'sales_history')
    const base = cached?.data?.items ?? []
    return mergeWithOfflineReceipts(base, cached?.data?.total ?? base.length)
  }

  const qs = new URLSearchParams()
  if (params?.start_date) qs.set('start_date', params.start_date)
  if (params?.end_date) qs.set('end_date', params.end_date)
  if (params?.payment_status) qs.set('payment_status', params.payment_status)
  if (params?.search) qs.set('search', params.search)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.page_size) qs.set('page_size', String(params.page_size))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  try {
    const res = await apiRequest<PosSaleListResponseDto>(`/v1/pos/sales${suffix}`)
    if (!params?.search && !params?.payment_status && !params?.start_date && (!params?.page || params.page === 1)) {
      writeTenantLocalCache(null, 'pos_bootstrap', 'sales_history', res)
    }
    return mergeWithOfflineReceipts(res.items, res.total)
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<PosSaleListResponseDto>(null, 'pos_bootstrap', 'sales_history')
      const base = cached?.data?.items ?? []
      return mergeWithOfflineReceipts(base, cached?.data?.total ?? base.length)
    }
    throw err
  }
}

export interface PosSaleDeleteResponseDto {
  public_id: string
  invoice_number: string
  deleted: boolean
  message: string
  reversal_journal_numbers: string[]
}

export async function updatePosSale(
  publicId: string,
  payload: Omit<PosSaleCreatePayload, 'client_request_id' | 'branch_public_id'>,
): Promise<PosSaleDto> {
  const updated = await apiRequest<PosSaleDto>(`/v1/pos/sales/${encodeURIComponent(publicId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  void refreshCustomerSuggestionsCache()
  notifyMasterItemsMutated()
  return updated
}

export async function deletePosSale(publicId: string): Promise<PosSaleDeleteResponseDto> {
  const res = await apiRequest<PosSaleDeleteResponseDto>(
    `/v1/pos/sales/${encodeURIComponent(publicId)}`,
    { method: 'DELETE' },
  )
  notifyMasterItemsMutated()
  return res
}

export async function getPosSaleDetail(publicId: string): Promise<PosSaleDto> {
  const localMatch = readOfflinePosReceipts().find(
    (item) => item.public_id === publicId || item.client_request_id === publicId,
  )
  if (localMatch && (publicId.startsWith('offline-') || isDeviceOffline())) {
    return localMatch
  }
  return apiRequest<PosSaleDto>(`/v1/pos/sales/${encodeURIComponent(publicId)}`)
}

export async function getInventoryMovements(params?: {
  movement_type?: string
  warehouse_public_id?: string
  branch_public_id?: string
  q?: string
  category?: string
  critical_only?: boolean
  missing_hpp?: boolean
  page?: number
  page_size?: number
  limit?: number
}): Promise<InventoryMovementListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.movement_type) qs.set('movement_type', params.movement_type)
  if (params?.warehouse_public_id) qs.set('warehouse_public_id', params.warehouse_public_id)
  if (params?.branch_public_id) qs.set('branch_public_id', params.branch_public_id)
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params?.category && params.category.trim()) qs.set('category', params.category.trim())
  if (params?.critical_only) qs.set('critical_only', 'true')
  if (params?.missing_hpp) qs.set('missing_hpp', 'true')
  if (params?.page) qs.set('page', String(params.page))
  if (params?.page_size) qs.set('page_size', String(params.page_size))
  if (params?.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<InventoryMovementListResponseDto>(`/v1/inventory/movements${suffix}`)
}

export async function getInventoryStockCards(params?: {
  branch_public_id?: string
  q?: string
  category?: string
  critical_only?: boolean
  page?: number
  page_size?: number
}): Promise<InventoryStockCardListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.branch_public_id) qs.set('branch_public_id', params.branch_public_id)
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params?.category && params.category.trim()) qs.set('category', params.category.trim())
  if (params?.critical_only) qs.set('critical_only', 'true')
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  return apiRequest<InventoryStockCardListResponseDto>(`/v1/inventory/stock-cards?${qs.toString()}`)
}

export async function exportInventoryStockCardsPdf(params?: {
  branch_public_id?: string
  q?: string
  category?: string
  critical_only?: boolean
}): Promise<'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'> {
  if (isDeviceOffline()) {
    throw new Error(
      'Cetak PDF Stok membutuhkan koneksi internet untuk menarik data lengkap dari server.',
    )
  }
  const qs = new URLSearchParams()
  if (params?.branch_public_id) qs.set('branch_public_id', params.branch_public_id)
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params?.category && params.category.trim()) qs.set('category', params.category.trim())
  if (params?.critical_only) qs.set('critical_only', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const { blob, filename, absoluteUrl } = await apiFetchBinaryBlob(
    `/v1/inventory/stock-cards/export-pdf${suffix}`,
    'niatra-laporan-stok-a4.pdf',
  )
  return dispatchPdfToAndroidOrBrowser(blob, absoluteUrl, filename)
}

export async function updateKoiItemQuick(
  koiPublicId: string,
  payload: {
    cost_price?: string
    barcode?: string | null
    barcode_format?: string | null
  },
): Promise<unknown> {
  return apiRequest<unknown>(`/v1/koi/${encodeURIComponent(koiPublicId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function toggleKoiOnlineQuick(
  koiPublicId: string,
  isListedOnline: boolean,
): Promise<unknown> {
  return apiRequest<unknown>(`/v1/koi/${encodeURIComponent(koiPublicId)}/toggle-online`, {
    method: 'PATCH',
    body: JSON.stringify({ is_listed_online: isListedOnline }),
  })
}

export async function updateInventoryMovementHpp(
  publicId: string,
  unitCost: string,
): Promise<InventoryMovementDto> {
  return apiRequest<InventoryMovementDto>(
    `/v1/inventory/movements/${encodeURIComponent(publicId)}/hpp`,
    {
      method: 'PATCH',
      body: JSON.stringify({ unit_cost: unitCost }),
    },
  )
}

export async function updateInventoryMovementBarcode(
  publicId: string,
  barcode: string | null,
  barcodeFormat?: string | null,
): Promise<InventoryMovementDto> {
  return apiRequest<InventoryMovementDto>(
    `/v1/inventory/movements/${encodeURIComponent(publicId)}/barcode`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        barcode: barcode ? barcode.trim() : null,
        barcode_format: barcodeFormat || null,
      }),
    },
  )
}

export async function updateInventoryMovementMarketplace(
  publicId: string,
  isListedOnline: boolean,
): Promise<InventoryMovementDto> {
  return apiRequest<InventoryMovementDto>(
    `/v1/inventory/movements/${encodeURIComponent(publicId)}/marketplace`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_listed_online: isListedOnline }),
    },
  )
}

export async function lookupPosBarcode(code: string): Promise<BarcodeLookupResponseDto> {
  const clean = code.trim()
  const qs = new URLSearchParams({ code: clean })
  return apiRequest<BarcodeLookupResponseDto>(`/v1/pos/barcode-lookup?${qs.toString()}`)
}

export async function createInventoryStockIn(
  payload: InventoryStockInPayload,
): Promise<InventoryMovementDto> {
  return apiRequest<InventoryMovementDto>('/v1/inventory/stock-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function lookupWarehouseAndHarvestStock(
  query: string,
  limit = 6,
): Promise<StockLookupResponseDto> {
  const cleaned = query.trim()
  if (cleaned.length < 2) {
    return {
      query: cleaned,
      items: [],
      active_modules: ['core', 'warehouse'],
      can_view_cost: false,
    }
  }
  const offlineFallback = (): StockLookupResponseDto => ({
    query: cleaned,
    items: searchOfflineStockLookupCache<StockLookupItemDto>(cleaned, null, limit),
    active_modules: ['core', 'warehouse'],
    can_view_cost: false,
  })
  if (isDeviceOffline()) {
    return offlineFallback()
  }
  const qs = new URLSearchParams({
    q: cleaned,
    limit: String(limit),
  })
  try {
    return await apiRequest<StockLookupResponseDto>(`/v1/inventory/stock-lookup?${qs.toString()}`)
  } catch {
    return offlineFallback()
  }
}
