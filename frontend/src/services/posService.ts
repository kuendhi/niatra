import { apiRequest } from './api'
import {
  isAndroidHybridApp,
  sendReceiptToAndroidPrinter,
  showAndroidPrinterToast,
  type PrinterTestResult,
  type ReceiptPrintPayload,
} from '../utils/androidBridge'

export type SaleSourceMode = 'direct' | 'catalog'
export type SalePaymentMethod = 'cash' | 'transfer' | 'qris' | 'tempo'
export type SaleDpChannel = 'cash' | 'transfer' | 'qris'
export type SalePaymentStatus = 'paid' | 'partial' | 'unpaid'
export type InventoryMovementType = 'auto_in' | 'stock_in' | 'sale_out' | 'adjustment'

export interface PosSaleItemCreatePayload {
  source_mode: SaleSourceMode
  koi_item_public_id?: string | null
  warehouse_public_id?: string | null
  item_name?: string | null
  qty: number
  unit_hpp?: string | null
  unit_price: string
}

export interface PosSaleCreatePayload {
  client_request_id: string
  branch_public_id?: string | null
  customer_name: string
  customer_whatsapp?: string | null
  shipping_address?: string | null
  shipping_provider?: string | null
  shipping_fee: string
  packing_name?: string | null
  packing_fee: string
  discount_amount: string
  payment_method: SalePaymentMethod
  dp_payment_channel?: SaleDpChannel | null
  payment_account_public_id?: string | null
  paid_amount?: string | null
  due_date?: string | null
  notes?: string | null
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
}

export interface PosSaleDto {
  public_id: string
  branch_id: string
  client_request_id: string
  invoice_number: string
  sale_date: string
  customer_name: string
  customer_whatsapp: string | null
  shipping_address: string | null
  shipping_provider: string | null
  shipping_fee: string
  packing_name: string | null
  packing_fee: string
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
  whatsapp_receipt_text: string
  can_view_cost: boolean
  items: PosSaleItemDto[]
  created_at: string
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
}

export interface PosBootstrapDto {
  settings: PosBootstrapReceiptSettings
  active_payment_methods: SalePaymentMethod[]
  payment_accounts: PosBootstrapPaymentAccount[]
  shipping_rates: PosBootstrapShippingRate[]
  packing_fees: PosBootstrapPackingFee[]
  receipt_template_body: string
  catalog_items: PosBootstrapCatalogItem[]
  branches: Array<{ public_id: string; name: string; is_main: boolean }>
  warehouses: PosBootstrapWarehouseItem[]
  default_branch_id: string
  can_view_cost: boolean
}

export interface InventoryMovementDto {
  public_id: string
  branch_id: string
  warehouse_id: number
  warehouse_name: string | null
  koi_item_id: number | null
  item_name: string
  movement_type: InventoryMovementType
  qty: number
  unit_cost: string | null
  total_cost: string | null
  reference_type: string
  reference_id: string | null
  notes: string | null
  created_at: string
}

export interface InventoryMovementListResponseDto {
  items: InventoryMovementDto[]
  total: number
  can_view_cost: boolean
}

export interface InventoryStockInPayload {
  branch_public_id?: string | null
  warehouse_public_id?: string | null
  koi_item_public_id?: string | null
  item_name?: string | null
  movement_type: 'stock_in' | 'adjustment'
  qty: number
  unit_cost: string
  credit_account_code: '1101' | '1102' | '3102'
  notes?: string | null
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
  return apiRequest<PosBootstrapDto>('/v1/pos/bootstrap')
}

export async function createPosSale(payload: PosSaleCreatePayload): Promise<PosSaleDto> {
  return apiRequest<PosSaleDto>('/v1/pos/sales', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function getPosSales(params?: {
  start_date?: string
  end_date?: string
  payment_status?: string
  search?: string
  page?: number
  page_size?: number
}): Promise<PosSaleListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.start_date) qs.set('start_date', params.start_date)
  if (params?.end_date) qs.set('end_date', params.end_date)
  if (params?.payment_status) qs.set('payment_status', params.payment_status)
  if (params?.search) qs.set('search', params.search)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.page_size) qs.set('page_size', String(params.page_size))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<PosSaleListResponseDto>(`/v1/pos/sales${suffix}`)
}

export async function getPosSaleDetail(publicId: string): Promise<PosSaleDto> {
  return apiRequest<PosSaleDto>(`/v1/pos/sales/${encodeURIComponent(publicId)}`)
}

export async function getInventoryMovements(params?: {
  movement_type?: string
  warehouse_public_id?: string
  limit?: number
}): Promise<InventoryMovementListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.movement_type) qs.set('movement_type', params.movement_type)
  if (params?.warehouse_public_id) qs.set('warehouse_public_id', params.warehouse_public_id)
  if (params?.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<InventoryMovementListResponseDto>(`/v1/inventory/movements${suffix}`)
}

export async function createInventoryStockIn(
  payload: InventoryStockInPayload,
): Promise<InventoryMovementDto> {
  return apiRequest<InventoryMovementDto>('/v1/inventory/stock-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
