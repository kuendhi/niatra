import { apiRequest } from './api'
import { generateClientRequestId } from './posService'
import {
  enqueueAndroidOfflineAction,
  isDeviceOffline,
  isNetworkDisconnectError,
  showNiatraToast,
} from '../utils/androidBridge'
import { readTenantLocalCache, writeTenantLocalCache } from '../utils/localOfflineStore'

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
  stock_source: 'koi_catalog' | 'warehouse_stock' | 'master_item' | string
  source_module: string
  source_ref_id: string | null
  system_qty: string
  unit_label: string
  unit_cost: string | null
  has_hpp?: boolean
  selling_price?: string | null
  het_auto_filled?: boolean
  warehouse_public_id: string | null
  warehouse_name: string | null
  koi_item_public_id: string | null
}

export interface StockOpnameSourcesResponseDto {
  sources: StockOpnameSourceModuleMetaDto[]
  items: StockOpnameSourceStockItemDto[]
  can_view_cost: boolean
  is_cached_offline?: boolean
  cached_at?: number | null
}

export interface StockOpnameItemInputPayload {
  item_name: string
  source_ref_id?: string | null
  warehouse_public_id?: string | null
  koi_item_public_id?: string | null
  physical_qty: string
  unit_cost?: string | null
  selling_price?: string | null
  reason?: string | null
}

export interface StockOpnameCreatePayload {
  branch_public_id?: string | null
  source_module: string
  opname_date?: string | null
  notes?: string | null
  client_request_id?: string | null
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
  selling_price?: string | null
  diff_value: string | null
  estimated_profit_loss?: string | null
  hpp_missing?: boolean
  profit_loss_note?: string | null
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
  has_unrecorded_hpp?: boolean
  journal_entry_id: number | null
  item_count: number
  can_view_cost: boolean
  created_at: string
  items: StockOpnameItemDto[]
  client_request_id?: string | null
  offline_queued?: boolean
}

export interface StockOpnameAnalyticsSummaryDto {
  today_opname_date: string
  today_session_count: number
  today_item_count: number
  today_item_names: string[]
  total_session_count: number
  total_opnamed_item_count: number
  total_physical_nominal_value: string | null
  total_discrepancy_nominal_value: string | null
  total_abs_discrepancy_nominal_value: string | null
  discrepancy_item_count: number
  discrepancy_session_count: number
  active_source_item_count: number
  not_opnamed_today_count: number
  never_opnamed_count: number
  unopnamed_sample_names: string[]
}

export interface StockOpnameListResponseDto {
  items: StockOpnameSessionDto[]
  total: number
  page?: number
  page_size?: number
  total_pages?: number
  can_view_cost: boolean
  summary?: StockOpnameAnalyticsSummaryDto | null
  is_cached_offline?: boolean
  cached_at?: number | null
}

export function readOfflineOpnameSessions(): StockOpnameSessionDto[] {
  const cached = readTenantLocalCache<StockOpnameSessionDto[]>(null, 'offline_receipts', 'stock_opname')
  return Array.isArray(cached?.data) ? cached.data : []
}

export function removeSyncedOfflineOpnameSessions(syncedIds: string[]): void {
  if (!syncedIds.length) return
  const idSet = new Set(syncedIds)
  const remaining = readOfflineOpnameSessions().filter(
    (s) => !idSet.has(s.client_request_id || s.public_id),
  )
  writeTenantLocalCache(null, 'offline_receipts', 'stock_opname', remaining)
}

function saveOfflineOpnameSession(session: StockOpnameSessionDto): void {
  const existing = readOfflineOpnameSessions().filter(
    (s) => (s.client_request_id || s.public_id) !== (session.client_request_id || session.public_id),
  )
  writeTenantLocalCache(null, 'offline_receipts', 'stock_opname', [session, ...existing].slice(0, 40))
}

function applyOptimisticSourceQtyUpdate(payload: StockOpnameCreatePayload): void {
  const cached = readTenantLocalCache<StockOpnameSourcesResponseDto>(
    null,
    'inventory_stock',
    'opname_sources',
  )
  if (!cached?.data) return
  const nextItems = cached.data.items.map((srcItem) => {
    if (srcItem.source_module !== payload.source_module) return srcItem
    const match = payload.items.find(
      (pi) =>
        pi.item_name.trim().toLowerCase() === srcItem.item_name.trim().toLowerCase() &&
        (pi.warehouse_public_id || null) === (srcItem.warehouse_public_id || null),
    )
    if (!match) return srcItem
    return { ...srcItem, system_qty: match.physical_qty }
  })
  writeTenantLocalCache(null, 'inventory_stock', 'opname_sources', {
    ...cached.data,
    items: nextItems,
  })
}

export async function getStockOpnameSources(
  query?: string,
): Promise<StockOpnameSourcesResponseDto> {
  const cleanQ = (query || '').trim()
  if (!cleanQ && isDeviceOffline()) {
    const cached = readTenantLocalCache<StockOpnameSourcesResponseDto>(
      null,
      'inventory_stock',
      'opname_sources',
    )
    if (cached?.data) {
      return {
        ...cached.data,
        is_cached_offline: true,
        cached_at: cached.updated_at || Date.now(),
      }
    }
  }

  try {
    const url = cleanQ
      ? `/v1/stock-opname/sources?q=${encodeURIComponent(cleanQ)}`
      : '/v1/stock-opname/sources'
    const res = await apiRequest<StockOpnameSourcesResponseDto>(url)
    if (!cleanQ) {
      writeTenantLocalCache(null, 'inventory_stock', 'opname_sources', res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<StockOpnameSourcesResponseDto>(
        null,
        'inventory_stock',
        'opname_sources',
      )
      if (cached?.data) {
        const low = cleanQ.toLowerCase()
        const filtered = low
          ? cached.data.items.filter((it) => it.item_name.toLowerCase().includes(low))
          : cached.data.items
        return {
          ...cached.data,
          items: filtered,
          is_cached_offline: true,
          cached_at: cached.updated_at || Date.now(),
        }
      }
    }
    throw err
  }
}

export async function createStockOpname(
  payload: StockOpnameCreatePayload,
): Promise<StockOpnameSessionDto> {
  const reqId = payload.client_request_id || generateClientRequestId()
  const finalPayload: StockOpnameCreatePayload = {
    ...payload,
    client_request_id: reqId,
  }

  const enqueueOffline = (): StockOpnameSessionDto => {
    const cachedSources = readTenantLocalCache<StockOpnameSourcesResponseDto>(
      null,
      'inventory_stock',
      'opname_sources',
    )?.data
    const srcMeta = cachedSources?.sources.find((s) => s.code === finalPayload.source_module)
    const nowIso = new Date().toISOString()
    const canViewCost = Boolean(cachedSources?.can_view_cost)
    let discrepancySum = 0

    const mappedItems: StockOpnameItemDto[] = finalPayload.items.map((it, idx) => {
      const matchedSrc = cachedSources?.items.find(
        (s) =>
          s.source_module === finalPayload.source_module &&
          s.item_name.trim().toLowerCase() === it.item_name.trim().toLowerCase(),
      )
      const sysQty = Number(matchedSrc?.system_qty || 0)
      const physQty = Number(it.physical_qty || 0)
      const diffQty = physQty - sysQty
      const unitCost = Number(it.unit_cost ?? matchedSrc?.unit_cost ?? 0)
      const diffVal = diffQty * unitCost
      discrepancySum += diffVal
      return {
        id: idx + 1,
        item_name: it.item_name,
        source_ref_id: it.source_ref_id ?? null,
        system_qty: sysQty.toFixed(2),
        physical_qty: physQty.toFixed(2),
        diff_qty: diffQty.toFixed(2),
        unit_cost: canViewCost ? unitCost.toFixed(2) : null,
        diff_value: canViewCost ? diffVal.toFixed(2) : null,
        reason: it.reason ?? null,
      }
    })

    const optimistic: StockOpnameSessionDto = {
      public_id: `offline-opname-${reqId}`,
      branch_id: finalPayload.branch_public_id ?? null,
      source_module: finalPayload.source_module,
      source_badge: srcMeta?.source_badge || finalPayload.source_module,
      opname_date: finalPayload.opname_date || nowIso.slice(0, 10),
      status: 'pending_sync',
      notes: finalPayload.notes ?? null,
      total_discrepancy_value: canViewCost ? discrepancySum.toFixed(2) : null,
      journal_entry_id: null,
      item_count: mappedItems.length,
      can_view_cost: canViewCost,
      created_at: nowIso,
      items: mappedItems,
      client_request_id: reqId,
      offline_queued: true,
    }

    enqueueAndroidOfflineAction({
      clientRequestId: reqId,
      actionType: 'stock_opname',
      endpointPath: '/api/v1/stock-opname',
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Opname ${optimistic.source_badge} (${optimistic.item_count} item)`,
    })
    saveOfflineOpnameSession(optimistic)
    applyOptimisticSourceQtyUpdate(finalPayload)
    showNiatraToast('Stock Opname disimpan offline & otomatis dikirim saat online.', 'info')
    return optimistic
  }

  if (isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    return await apiRequest<StockOpnameSessionDto>('/v1/stock-opname', {
      method: 'POST',
      body: JSON.stringify(finalPayload),
    })
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function getStockOpnameHistory(params?: {
  source_module?: string
  branch_public_id?: string
  q?: string
  discrepancy_only?: boolean
  today_only?: boolean
  page?: number
  page_size?: number
  limit?: number
}): Promise<StockOpnameListResponseDto> {
  const mergeWithOffline = (base: StockOpnameListResponseDto): StockOpnameListResponseDto => {
    const existingKeys = new Set(
      base.items.map((it) => it.client_request_id || it.public_id).filter(Boolean),
    )
    const pending = readOfflineOpnameSessions().filter((off) => {
      if (existingKeys.has(off.client_request_id || off.public_id)) return false
      if (params?.source_module && off.source_module !== params.source_module) return false
      return true
    })
    return {
      ...base,
      items: (params?.page ?? 1) === 1 ? [...pending, ...base.items] : base.items,
      total: base.total + pending.length,
    }
  }

  if (isDeviceOffline()) {
    const cached = readTenantLocalCache<StockOpnameListResponseDto>(
      null,
      'inventory_stock',
      'opname_history',
    )
    if (cached?.data) {
      const merged = mergeWithOffline(cached.data)
      return {
        ...merged,
        is_cached_offline: true,
        cached_at: cached.updated_at || Date.now(),
      }
    }
  }

  const qs = new URLSearchParams()
  if (params?.source_module) qs.set('source_module', params.source_module)
  if (params?.branch_public_id) qs.set('branch_public_id', params.branch_public_id)
  if (params?.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params?.discrepancy_only) qs.set('discrepancy_only', 'true')
  if (params?.today_only) qs.set('today_only', 'true')
  if (params?.limit) {
    qs.set('limit', String(params.limit))
  } else {
    qs.set('page', String(params?.page ?? 1))
    qs.set('page_size', String(params?.page_size ?? 20))
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  try {
    const res = await apiRequest<StockOpnameListResponseDto>(`/v1/stock-opname${suffix}`)
    if (!params?.source_module && !params?.q && (params?.page ?? 1) === 1 && !params?.discrepancy_only && !params?.today_only) {
      writeTenantLocalCache(null, 'inventory_stock', 'opname_history', res)
    }
    const merged = mergeWithOffline(res)
    return { ...merged, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<StockOpnameListResponseDto>(
        null,
        'inventory_stock',
        'opname_history',
      )
      if (cached?.data) {
        const merged = mergeWithOffline(cached.data)
        return {
          ...merged,
          is_cached_offline: true,
          cached_at: cached.updated_at || Date.now(),
        }
      }
    }
    throw err
  }
}

export async function getStockOpnameDetail(publicId: string): Promise<StockOpnameSessionDto> {
  const localMatch = readOfflineOpnameSessions().find(
    (s) => s.public_id === publicId || s.client_request_id === publicId,
  )
  if (localMatch && (publicId.startsWith('offline-opname-') || isDeviceOffline())) {
    return localMatch
  }
  return apiRequest<StockOpnameSessionDto>(`/v1/stock-opname/${encodeURIComponent(publicId)}`)
}
