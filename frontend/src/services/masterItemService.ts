import { isDeviceOffline } from '../utils/androidBridge'
import { apiRequest } from './api'

export interface MasterItemCategorySummaryDto {
  category: string
  count: number
}

export interface MasterItemLocationSummaryDto {
  location_key: string
  location_type: string
  location_name: string
  branch_id: string | null
  warehouse_public_id: string | null
  count: number
}

export interface MasterItemDto {
  public_id: string
  branch_id: string | null
  branch_name?: string | null
  warehouse_names?: string[]
  live_stock_qty?: number | null
  item_code: string | null
  barcode?: string | null
  barcode_format?: string | null
  name: string
  category: string
  unit_label: string
  default_cost_price: string | null
  default_sell_price: string
  default_stock_qty: number
  source_tag: string
  is_listed_online?: boolean
  effective_marketplace_visible?: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface MasterItemListDto {
  items: MasterItemDto[]
  total: number
  page: number
  page_size: number
  total_pages: number
  categories: string[]
  can_view_cost: boolean
  missing_hpp_count?: number | null
  missing_barcode_count?: number
  complete_master_count?: number
  total_master_count?: number
  listed_online_count?: number
  hidden_count?: number
  categories_summary?: MasterItemCategorySummaryDto[]
  locations_summary?: MasterItemLocationSummaryDto[]
  synced_missing_count?: number
  outlet_is_public_marketplace?: boolean
}

export interface MasterItemLookupDto {
  public_id: string
  item_code: string | null
  barcode?: string | null
  barcode_format?: string | null
  name: string
  category: string
  unit_label: string
  default_cost_price: string | null
  default_sell_price: string
  default_stock_qty: number
  source_tag: string
}

export interface MasterItemLookupResponseDto {
  query: string
  items: MasterItemLookupDto[]
  can_view_cost: boolean
}

export interface MasterItemCreatePayload {
  branch_id?: string | null
  item_code?: string | null
  barcode?: string | null
  barcode_format?: string | null
  name: string
  category?: string
  unit_label?: string
  default_cost_price?: string
  default_sell_price?: string
  default_stock_qty?: number
  is_listed_online?: boolean
}

export interface MasterItemUpdatePayload {
  item_code?: string | null
  barcode?: string | null
  barcode_format?: string | null
  name?: string
  category?: string
  unit_label?: string
  default_cost_price?: string
  default_sell_price?: string
  default_stock_qty?: number
  is_listed_online?: boolean
  is_active?: boolean
}

export interface MasterItemImportResultDto {
  total_rows_read: number
  unique_items_processed: number
  inserted_count: number
  updated_count: number
  unchanged_count: number
  skipped_duplicate_in_file: number
  skipped_empty_or_invalid: number
  sample_items: string[]
  elapsed_seconds: string
  journal_entries_created: number
  dry_run: boolean
  message: string
}

export async function listMasterItems(params: {
  q?: string
  category?: string
  branchId?: string
  warehousePublicId?: string
  locationKey?: string
  missingHpp?: boolean
  missingBarcode?: boolean
  page?: number
  pageSize?: number
}): Promise<MasterItemListDto> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.category && params.category.trim()) qs.set('category', params.category.trim())
  if (params.branchId && params.branchId.trim()) qs.set('branch_id', params.branchId.trim())
  if (params.warehousePublicId && params.warehousePublicId.trim()) {
    qs.set('warehouse_public_id', params.warehousePublicId.trim())
  }
  if (params.locationKey && params.locationKey.trim()) {
    qs.set('location_key', params.locationKey.trim())
  }
  if (params.missingHpp) qs.set('missing_hpp', 'true')
  if (params.missingBarcode) qs.set('missing_barcode', 'true')
  qs.set('page', String(params.page ?? 1))
  qs.set('page_size', String(params.pageSize ?? 20))
  return apiRequest<MasterItemListDto>(`/v1/master-items?${qs.toString()}`)
}

export async function lookupMasterItems(
  query: string,
  limit = 8,
): Promise<MasterItemLookupResponseDto> {
  const cleaned = query.trim()
  if (cleaned.length < 2 || isDeviceOffline()) {
    return { query: cleaned, items: [], can_view_cost: false }
  }
  const qs = new URLSearchParams({
    q: cleaned,
    limit: String(limit),
  })
  try {
    return await apiRequest<MasterItemLookupResponseDto>(`/v1/master-items/lookup?${qs.toString()}`)
  } catch {
    return { query: cleaned, items: [], can_view_cost: false }
  }
}

export const MASTER_ITEMS_MUTATED_EVENT = 'niatra-master-items-mutated'

export function notifyMasterItemsMutated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MASTER_ITEMS_MUTATED_EVENT))
  }
}

export async function createMasterItem(
  payload: MasterItemCreatePayload,
): Promise<MasterItemDto> {
  const created = await apiRequest<MasterItemDto>('/v1/master-items', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  notifyMasterItemsMutated()
  return created
}

export async function updateMasterItem(
  publicId: string,
  payload: MasterItemUpdatePayload,
): Promise<MasterItemDto> {
  const updated = await apiRequest<MasterItemDto>(`/v1/master-items/${encodeURIComponent(publicId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  notifyMasterItemsMutated()
  return updated
}

export async function updateMasterItemMarketplace(
  publicId: string,
  isListedOnline: boolean,
): Promise<MasterItemDto> {
  return apiRequest<MasterItemDto>(
    `/v1/master-items/${encodeURIComponent(publicId)}/marketplace`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_listed_online: isListedOnline }),
    },
  )
}

export async function deleteMasterItem(publicId: string): Promise<{ ok: boolean; message: string }> {
  return apiRequest<{ ok: boolean; message: string }>(`/v1/master-items/${encodeURIComponent(publicId)}`, {
    method: 'DELETE',
  })
}

export async function importMasterItemsExcel(
  file: File,
  options?: { dryRun?: boolean; defaultCategory?: string; defaultUnit?: string },
): Promise<MasterItemImportResultDto> {
  const formData = new FormData()
  formData.append('file', file)
  const qs = new URLSearchParams()
  if (options?.dryRun) qs.set('dry_run', 'true')
  if (options?.defaultCategory) qs.set('default_category', options.defaultCategory)
  if (options?.defaultUnit) qs.set('default_unit', options.defaultUnit)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const res = await apiRequest<MasterItemImportResultDto>(`/v1/master-items/import-excel${suffix}`, {
    method: 'POST',
    body: formData,
  })
  if (!options?.dryRun) {
    notifyMasterItemsMutated()
  }
  return res
}
