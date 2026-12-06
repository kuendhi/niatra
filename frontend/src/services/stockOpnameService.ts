import { apiRequest } from './api'

export interface StockOpnameSourceModuleMetaDto {
  code: string
  name: string
  short_label: string
  source_badge: string
  is_active: boolean
  item_count: number
}

export interface StockOpnameSourceStockItemDto {
  item_name: string
  stock_source: 'koi_catalog' | 'warehouse_stock' | string
  source_module: string
  source_ref_id: string | null
  system_qty: string
  unit_label: string
  unit_cost: string | null
  warehouse_public_id: string | null
  warehouse_name: string | null
  koi_item_public_id: string | null
}

export interface StockOpnameSourcesResponseDto {
  sources: StockOpnameSourceModuleMetaDto[]
  items: StockOpnameSourceStockItemDto[]
  can_view_cost: boolean
}

export interface StockOpnameItemInputPayload {
  item_name: string
  source_ref_id?: string | null
  warehouse_public_id?: string | null
  koi_item_public_id?: string | null
  physical_qty: string
  unit_cost?: string | null
  reason?: string | null
}

export interface StockOpnameCreatePayload {
  branch_public_id?: string | null
  source_module: string
  opname_date?: string | null
  notes?: string | null
  items: StockOpnameItemInputPayload[]
}

export interface StockOpnameItemDto {
  id: number
  item_name: string
  source_ref_id: string | null
  system_qty: string
  physical_qty: string
  diff_qty: string
  unit_cost: string | null
  diff_value: string | null
  reason: string | null
}

export interface StockOpnameSessionDto {
  public_id: string
  branch_id: string | null
  source_module: string
  source_badge: string
  opname_date: string
  status: string
  notes: string | null
  total_discrepancy_value: string | null
  journal_entry_id: number | null
  item_count: number
  can_view_cost: boolean
  created_at: string
  items: StockOpnameItemDto[]
}

export interface StockOpnameListResponseDto {
  items: StockOpnameSessionDto[]
  total: number
  can_view_cost: boolean
}

export async function getStockOpnameSources(): Promise<StockOpnameSourcesResponseDto> {
  return apiRequest<StockOpnameSourcesResponseDto>('/v1/stock-opname/sources')
}

export async function createStockOpname(
  payload: StockOpnameCreatePayload,
): Promise<StockOpnameSessionDto> {
  return apiRequest<StockOpnameSessionDto>('/v1/stock-opname', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function getStockOpnameHistory(params?: {
  source_module?: string
  limit?: number
}): Promise<StockOpnameListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.source_module) qs.set('source_module', params.source_module)
  if (params?.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<StockOpnameListResponseDto>(`/v1/stock-opname${suffix}`)
}

export async function getStockOpnameDetail(publicId: string): Promise<StockOpnameSessionDto> {
  return apiRequest<StockOpnameSessionDto>(`/v1/stock-opname/${encodeURIComponent(publicId)}`)
}
