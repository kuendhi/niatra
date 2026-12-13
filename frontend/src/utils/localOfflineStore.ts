import { apiRequest } from '../services/api'
import { checkCanAccess } from './access'
import type { OfflineSyncItemStatus, OfflineSyncQueueItem, SyncStatusEventDetail } from './androidBridge'
import type { UserProfile } from '../types/niatra'

export type LocalCacheNamespace =
  | 'smart_search_items'
  | 'inventory_stock'
  | 'customers_kol'
  | 'vendor_settings'
  | 'cash_summary'
  | 'pos_bootstrap'
  | 'offline_receipts'

export interface TenantStorageSummary {
  tenant_id: string
  cache_counts: Record<string, number>
  outbox_counts: {
    pending: number
    syncing: number
    synced: number
    conflict: number
    failed: number
    auth_required: number
  }
  vault_accounts_count: number
}

export interface BrowserOutboxRecord extends OfflineSyncQueueItem {
  tenant_id: string
  endpoint_path: string
  http_method: 'POST' | 'PUT' | 'PATCH'
  payload: Record<string, unknown>
  updated_at: number
}

interface WebVaultRecord {
  identifier_norm: string
  tenant_id: string
  salt_hex: string
  hash_hex: string
  session_json: string
  saved_at_ms: number
}

interface WebVaultStoreData {
  active_identifier_norm: string
  active_tenant_id: string
  accounts: Record<string, WebVaultRecord>
}

const LOCAL_CACHE_PREFIX = 'niatra_local_db::'
const WEB_OUTBOX_PREFIX = 'niatra_web_outbox::'
const AUTO_SYNC_SETTING_PREFIX = 'niatra_auto_sync_always_on::'
const LAST_SYNC_AT_PREFIX = 'niatra_last_sync_at::'
const WEB_VAULT_KEY = 'niatra_web_offline_vault_v1'
export const AUTO_SYNC_SETTING_EVENT = 'niatra-auto-sync-setting'
export const OUTBOX_ENQUEUED_EVENT = 'niatra-outbox-enqueued'
const PBKDF2_ITERATIONS = 100000
const ALLOWED_NAMESPACES: LocalCacheNamespace[] = [
  'smart_search_items',
  'inventory_stock',
  'customers_kol',
  'vendor_settings',
  'cash_summary',
  'pos_bootstrap',
  'offline_receipts',
]

export function readAutoSyncAlwaysOn(tenantId?: string | null): boolean {
  const safeTenant = resolveCurrentTenantId(tenantId)
  try {
    const raw = localStorage.getItem(`${AUTO_SYNC_SETTING_PREFIX}${safeTenant}`)
    if (raw === null) return true
    return raw !== 'false' && raw !== '0'
  } catch {
    return true
  }
}

export function writeAutoSyncAlwaysOn(enabled: boolean, tenantId?: string | null): void {
  const safeTenant = resolveCurrentTenantId(tenantId)
  try {
    localStorage.setItem(`${AUTO_SYNC_SETTING_PREFIX}${safeTenant}`, enabled ? 'true' : 'false')
  } catch {
    // Abaikan error storage
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(AUTO_SYNC_SETTING_EVENT, {
        detail: { tenant_id: safeTenant, enabled },
      }),
    )
  }
}

export function readLastSyncTimestamp(tenantId?: string | null): number | null {
  const safeTenant = resolveCurrentTenantId(tenantId)
  try {
    const raw = localStorage.getItem(`${LAST_SYNC_AT_PREFIX}${safeTenant}`)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

export function writeLastSyncTimestamp(epochMs: number, tenantId?: string | null): void {
  const safeTenant = resolveCurrentTenantId(tenantId)
  try {
    localStorage.setItem(`${LAST_SYNC_AT_PREFIX}${safeTenant}`, String(Math.round(epochMs)))
  } catch {
    // Abaikan error storage
  }
}

export function resolveCurrentTenantId(explicitTenantId?: string | null): string {
  if (explicitTenantId && explicitTenantId.trim()) {
    return explicitTenantId.trim()
  }
  try {
    const active = localStorage.getItem('niatra_active_tenant_id')
    if (active && active.trim()) return active.trim()
  } catch {
    // Abaikan error storage
  }
  return 'default'
}

export function normalizeLoginIdentifier(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  if (trimmed.includes('@')) return trimmed
  if (/^[+0-9\s\-()]+$/.test(trimmed)) {
    const digitsOnly = trimmed.replace(/[^0-9]/g, '')
    if (digitsOnly.length >= 9) {
      if (trimmed.startsWith('+628') || digitsOnly.startsWith('628')) {
        return `0${digitsOnly.slice(2)}`
      }
      return digitsOnly
    }
  }
  return trimmed
}

function hasBridgeHybrid(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.NiatraBridge?.isAndroidHybrid?.())
  } catch {
    return false
  }
}

function buildCacheStorageKey(tenantId: string, namespace: LocalCacheNamespace, cacheKey: string): string {
  const safeTenant = resolveCurrentTenantId(tenantId)
  const safeKey = cacheKey.trim() || 'default'
  return `${LOCAL_CACHE_PREFIX}${safeTenant}::${namespace}::${safeKey}`
}

export function writeTenantLocalCache<T>(
  tenantId: string | null | undefined,
  namespace: LocalCacheNamespace,
  cacheKey: string,
  payload: T,
): boolean {
  const safeTenant = resolveCurrentTenantId(tenantId)
  const safeKey = cacheKey.trim() || 'default'
  const wrapped = JSON.stringify({
    tenant_id: safeTenant,
    namespace,
    cache_key: safeKey,
    updated_at: Date.now(),
    data: payload,
  })

  try {
    localStorage.setItem(buildCacheStorageKey(safeTenant, namespace, safeKey), wrapped)
  } catch {
    // Abaikan kuota browser bila penuh
  }

  if (hasBridgeHybrid() && typeof window.NiatraBridge?.putLocalCache === 'function') {
    try {
      return Boolean(window.NiatraBridge.putLocalCache(safeTenant, namespace, safeKey, wrapped))
    } catch {
      return false
    }
  }
  return true
}

export function readTenantLocalCache<T>(
  tenantId: string | null | undefined,
  namespace: LocalCacheNamespace,
  cacheKey = 'default',
): { data: T; updated_at: number } | null {
  const safeTenant = resolveCurrentTenantId(tenantId)
  const safeKey = cacheKey.trim() || 'default'

  const parseRaw = (raw: string | null | undefined): { data: T; updated_at: number } | null => {
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as { data?: T; updated_at?: number }
      if (parsed && 'data' in parsed && parsed.data !== undefined) {
        return { data: parsed.data, updated_at: Number(parsed.updated_at || 0) }
      }
      return { data: parsed as unknown as T, updated_at: 0 }
    } catch {
      return null
    }
  }

  if (hasBridgeHybrid() && typeof window.NiatraBridge?.getLocalCache === 'function') {
    try {
      const nativeRaw = window.NiatraBridge.getLocalCache(safeTenant, namespace, safeKey)
      const nativeParsed = parseRaw(nativeRaw)
      if (nativeParsed) return nativeParsed
    } catch {
      // Fallback ke mirror localStorage
    }
  }

  try {
    return parseRaw(localStorage.getItem(buildCacheStorageKey(safeTenant, namespace, safeKey)))
  } catch {
    return null
  }
}

export function clearTenantLocalCacheMirror(tenantId?: string | null): void {
  const safeTenant = resolveCurrentTenantId(tenantId)
  const prefix = `${LOCAL_CACHE_PREFIX}${safeTenant}::`
  try {
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k)
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k))
  } catch {
    // Abaikan error storage
  }

  if (hasBridgeHybrid() && typeof window.NiatraBridge?.clearTenantLocalCache === 'function') {
    try {
      window.NiatraBridge.clearTenantLocalCache(safeTenant)
    } catch {
      // Abaikan error bridge
    }
  }
}

function getBrowserOutboxKey(tenantId?: string | null): string {
  return `${WEB_OUTBOX_PREFIX}${resolveCurrentTenantId(tenantId)}`
}

export function readBrowserOutbox(tenantId?: string | null): BrowserOutboxRecord[] {
  try {
    const raw = localStorage.getItem(getBrowserOutboxKey(tenantId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return (parsed as BrowserOutboxRecord[]).sort((a, b) => a.created_at - b.created_at)
  } catch {
    return []
  }
}

function writeBrowserOutbox(tenantId: string, items: BrowserOutboxRecord[]): void {
  const trimmed = items.slice(-100)
  try {
    localStorage.setItem(getBrowserOutboxKey(tenantId), JSON.stringify(trimmed))
  } catch {
    // Abaikan error storage penuh
  }
}

export function emitSyncStatusSnapshot(tenantId?: string | null, syncedIds: string[] = [], lastError: string | null = null): void {
  if (typeof window === 'undefined') return
  const safeTenant = resolveCurrentTenantId(tenantId)
  const items = readBrowserOutbox(safeTenant)
  const pendingCount = items.filter((item) => item.status !== 'SYNCED').length
  const authRequiredCount = items.filter((item) => item.status === 'AUTH_REQUIRED').length
  const conflictCount = items.filter((item) => item.status === 'CONFLICT').length
  const syncedCount = items.filter((item) => item.status === 'SYNCED').length
  const syncing = items.some((item) => item.status === 'SYNCING')

  window.dispatchEvent(
    new CustomEvent<SyncStatusEventDetail>('niatra-sync-status', {
      detail: {
        tenant_id: safeTenant,
        pending_count: pendingCount,
        auth_required_count: authRequiredCount,
        conflict_count: conflictCount,
        synced_count: syncedCount,
        syncing,
        synced_ids: syncedIds,
        auth_required: authRequiredCount > 0,
        last_error: lastError,
      },
    }),
  )
}

export function enqueueBrowserOutboxAction(params: {
  tenantId?: string | null
  clientRequestId: string
  actionType: string
  endpointPath: string
  httpMethod?: 'POST' | 'PUT' | 'PATCH'
  payload: Record<string, unknown>
  summaryLabel: string
}): { success: boolean; client_request_id: string; pending_count: number } {
  const safeTenant = resolveCurrentTenantId(params.tenantId)
  const existing = readBrowserOutbox(safeTenant)
  if (!existing.some((item) => item.client_request_id === params.clientRequestId)) {
    const now = Date.now()
    existing.push({
      tenant_id: safeTenant,
      client_request_id: params.clientRequestId,
      action_type: params.actionType,
      endpoint_path: params.endpointPath,
      http_method: params.httpMethod || 'POST',
      payload: { ...params.payload, client_request_id: params.clientRequestId },
      summary_label: params.summaryLabel,
      status: 'PENDING',
      retry_count: 0,
      last_error: null,
      created_at: now,
      updated_at: now,
    })
    writeBrowserOutbox(safeTenant, existing)
  }

  emitSyncStatusSnapshot(safeTenant)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(OUTBOX_ENQUEUED_EVENT, {
        detail: { tenant_id: safeTenant, client_request_id: params.clientRequestId },
      }),
    )
  }
  return {
    success: true,
    client_request_id: params.clientRequestId,
    pending_count: readBrowserOutbox(safeTenant).filter((i) => i.status !== 'SYNCED').length,
  }
}

export function retryBrowserOutboxItem(clientRequestId: string, tenantId?: string | null): boolean {
  const safeTenant = resolveCurrentTenantId(tenantId)
  const items = readBrowserOutbox(safeTenant)
  let changed = false
  const next = items.map((item) => {
    if (item.client_request_id === clientRequestId) {
      changed = true
      return {
        ...item,
        status: 'PENDING' as OfflineSyncItemStatus,
        retry_count: 0,
        last_error: null,
        updated_at: Date.now(),
      }
    }
    return item
  })
  if (changed) {
    writeBrowserOutbox(safeTenant, next)
    emitSyncStatusSnapshot(safeTenant)
  }
  return changed
}

export interface BrowserOutboxFlushResult {
  attempted: number
  syncedCount: number
  failedCount: number
  authRequired: boolean
  lastError: string | null
  skippedReason?: 'in_flight' | 'hybrid' | 'offline' | 'empty'
}

let browserFlushInFlight = false

export async function flushBrowserOutbox(
  tenantId?: string | null,
): Promise<BrowserOutboxFlushResult> {
  if (browserFlushInFlight) {
    return {
      attempted: 0,
      syncedCount: 0,
      failedCount: 0,
      authRequired: false,
      lastError: null,
      skippedReason: 'in_flight',
    }
  }
  if (hasBridgeHybrid()) {
    return {
      attempted: 0,
      syncedCount: 0,
      failedCount: 0,
      authRequired: false,
      lastError: null,
      skippedReason: 'hybrid',
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      attempted: 0,
      syncedCount: 0,
      failedCount: 0,
      authRequired: false,
      lastError: null,
      skippedReason: 'offline',
    }
  }

  const safeTenant = resolveCurrentTenantId(tenantId)
  const queue = readBrowserOutbox(safeTenant)
  const pending = queue.filter((i) => i.status === 'PENDING' || i.status === 'AUTH_REQUIRED')
  if (pending.length === 0) {
    return {
      attempted: 0,
      syncedCount: 0,
      failedCount: 0,
      authRequired: false,
      lastError: null,
      skippedReason: 'empty',
    }
  }

  browserFlushInFlight = true
  const syncedIds: string[] = []
  let failedCount = 0
  let authRequired = false
  let lastError: string | null = null

  try {
    let working = [...queue]
    for (const target of pending) {
      const apiPath = target.endpoint_path.startsWith('/api/')
        ? target.endpoint_path.slice(4)
        : target.endpoint_path
      working = working.map((row) =>
        row.client_request_id === target.client_request_id
          ? { ...row, status: 'SYNCING', updated_at: Date.now() }
          : row,
      )
      writeBrowserOutbox(safeTenant, working)
      emitSyncStatusSnapshot(safeTenant)

      try {
        await apiRequest<unknown>(apiPath, {
          method: target.http_method || 'POST',
          body: JSON.stringify(target.payload),
        })
        working = working.map((row) =>
          row.client_request_id === target.client_request_id
            ? { ...row, status: 'SYNCED', last_error: null, updated_at: Date.now() }
            : row,
        )
        syncedIds.push(target.client_request_id)
      } catch (err) {
        const errStatus =
          err && typeof err === 'object' && 'status' in err ? Number((err as { status: number }).status) : 0
        const errMsg = err instanceof Error ? err.message : 'Gagal mengirim ke server.'
        lastError = errMsg
        failedCount += 1

        if (errStatus === 401 || errStatus === 403) {
          authRequired = true
          working = working.map((row) =>
            row.client_request_id === target.client_request_id
              ? { ...row, status: 'AUTH_REQUIRED', last_error: errMsg, updated_at: Date.now() }
              : row,
          )
          writeBrowserOutbox(safeTenant, working)
          break
        }
        if (errStatus === 409) {
          working = working.map((row) =>
            row.client_request_id === target.client_request_id
              ? {
                  ...row,
                  status: 'CONFLICT',
                  retry_count: row.retry_count + 1,
                  last_error: errMsg,
                  updated_at: Date.now(),
                }
              : row,
          )
        } else if (errStatus >= 400 && errStatus < 500) {
          working = working.map((row) =>
            row.client_request_id === target.client_request_id
              ? {
                  ...row,
                  status: 'FAILED',
                  retry_count: row.retry_count + 1,
                  last_error: errMsg,
                  updated_at: Date.now(),
                }
              : row,
          )
        } else {
          working = working.map((row) =>
            row.client_request_id === target.client_request_id
              ? {
                  ...row,
                  status: 'PENDING',
                  retry_count: row.retry_count + 1,
                  last_error: errMsg,
                  updated_at: Date.now(),
                }
              : row,
          )
          writeBrowserOutbox(safeTenant, working)
          break
        }
      }
      writeBrowserOutbox(safeTenant, working)
    }
    if (syncedIds.length > 0 || failedCount === 0) {
      writeLastSyncTimestamp(Date.now(), safeTenant)
    }
    emitSyncStatusSnapshot(safeTenant, syncedIds, lastError)
    return {
      attempted: pending.length,
      syncedCount: syncedIds.length,
      failedCount,
      authRequired,
      lastError,
    }
  } finally {
    browserFlushInFlight = false
  }
}

function readWebVaultStore(): WebVaultStoreData {
  try {
    const raw = localStorage.getItem(WEB_VAULT_KEY)
    if (!raw) {
      return { active_identifier_norm: '', active_tenant_id: '', accounts: {} }
    }
    const parsed = JSON.parse(raw) as Partial<WebVaultStoreData>
    return {
      active_identifier_norm: String(parsed.active_identifier_norm || ''),
      active_tenant_id: String(parsed.active_tenant_id || ''),
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
    }
  } catch {
    return { active_identifier_norm: '', active_tenant_id: '', accounts: {} }
  }
}

function writeWebVaultStore(data: WebVaultStoreData): void {
  try {
    localStorage.setItem(WEB_VAULT_KEY, JSON.stringify(data))
  } catch {
    // Abaikan error storage
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    if (Number.isNaN(byte)) return null
    out[i] = byte
  }
  return out
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function deriveWebPbkdf2Hex(password: string, salt: Uint8Array): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('WEB_CRYPTO_UNAVAILABLE')
  }
  const enc = new TextEncoder()
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  )
  const saltCopy = new Uint8Array(salt.byteLength)
  saltCopy.set(salt)
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
}

export async function saveWebOfflineLoginProfile(
  identifier: string,
  password: string,
  sessionJson: string,
  tenantId: string,
): Promise<boolean> {
  const normId = normalizeLoginIdentifier(identifier)
  if (!normId || !password || !sessionJson.trim()) return false
  if (typeof window === 'undefined' || !window.crypto?.subtle) return false
  try {
    const salt = new Uint8Array(16)
    window.crypto.getRandomValues(salt)
    const hashHex = await deriveWebPbkdf2Hex(password, salt)
    const vault = readWebVaultStore()
    const safeTenant = resolveCurrentTenantId(tenantId)
    vault.active_identifier_norm = normId
    vault.active_tenant_id = safeTenant
    vault.accounts[normId] = {
      identifier_norm: normId,
      tenant_id: safeTenant,
      salt_hex: bytesToHex(salt),
      hash_hex: hashHex,
      session_json: sessionJson,
      saved_at_ms: Date.now(),
    }
    writeWebVaultStore(vault)
    return true
  } catch {
    return false
  }
}

export async function verifyWebOfflineLogin(
  identifier: string,
  password: string,
): Promise<{ success: boolean; session: unknown | null; message: string }> {
  const normId = normalizeLoginIdentifier(identifier)
  if (!normId || !password) {
    return { success: false, session: null, message: 'No. HP / Email dan kata sandi wajib diisi.' }
  }
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return {
      success: false,
      session: null,
      message: 'Login offline butuh Aplikasi Android Niatra atau koneksi HTTPS yang mendukung penyimpanan aman.',
    }
  }
  const vault = readWebVaultStore()
  const accountKeys = Object.keys(vault.accounts)
  if (accountKeys.length === 0) {
    return {
      success: false,
      session: null,
      message: 'Belum ada akun tersimpan di perangkat ini. Masuk pertama kali membutuhkan koneksi internet.',
    }
  }
  const record = vault.accounts[normId]
  if (!record) {
    // Timing guard seragam
    await deriveWebPbkdf2Hex(password, new Uint8Array(16).fill(0x3a)).catch(() => '')
    return {
      success: false,
      session: null,
      message: 'Akun ini belum pernah masuk online di perangkat ini. Masuk pertama kali butuh koneksi internet.',
    }
  }
  const salt = hexToBytes(record.salt_hex)
  if (!salt) {
    return {
      success: false,
      session: null,
      message: 'Brankas sesi offline rusak. Hubungkan internet lalu masuk ulang.',
    }
  }
  try {
    const derived = await deriveWebPbkdf2Hex(password, salt)
    if (!constantTimeEqualHex(derived, record.hash_hex)) {
      return {
        success: false,
        session: null,
        message: 'No. HP / Email atau kata sandi offline tidak cocok.',
      }
    }
    vault.active_identifier_norm = record.identifier_norm
    vault.active_tenant_id = record.tenant_id
    writeWebVaultStore(vault)
    return {
      success: true,
      session: JSON.parse(record.session_json) as unknown,
      message: 'Berhasil masuk ke penyimpanan lokal perangkat.',
    }
  } catch {
    return {
      success: false,
      session: null,
      message: 'Gagal memverifikasi brankas offline perangkat.',
    }
  }
}

export function endWebOfflineSession(): void {
  const vault = readWebVaultStore()
  vault.active_identifier_norm = ''
  vault.active_tenant_id = ''
  writeWebVaultStore(vault)
}

export function getTenantLocalStorageSummary(tenantId?: string | null): TenantStorageSummary {
  const safeTenant = resolveCurrentTenantId(tenantId)
  if (hasBridgeHybrid() && typeof window.NiatraBridge?.getLocalStorageSummary === 'function') {
    try {
      const raw = window.NiatraBridge.getLocalStorageSummary(safeTenant)
      if (raw && raw !== '{}') {
        return JSON.parse(raw) as TenantStorageSummary
      }
    } catch {
      // Fallback ke pembacaan localStorage
    }
  }

  const cacheCounts: Record<string, number> = {}
  ALLOWED_NAMESPACES.forEach((ns) => {
    cacheCounts[ns] = 0
  })

  try {
    const prefix = `${LOCAL_CACHE_PREFIX}${safeTenant}::`
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(prefix)) continue
      const parts = key.slice(prefix.length).split('::')
      const ns = parts[0]
      if (ns) {
        cacheCounts[ns] = (cacheCounts[ns] || 0) + 1
      }
    }
  } catch {
    // Abaikan batasan storage
  }

  const outbox = readBrowserOutbox(safeTenant)
  const vault = readWebVaultStore()

  return {
    tenant_id: safeTenant,
    cache_counts: cacheCounts,
    outbox_counts: {
      pending: outbox.filter((i) => i.status === 'PENDING').length,
      syncing: outbox.filter((i) => i.status === 'SYNCING').length,
      synced: outbox.filter((i) => i.status === 'SYNCED').length,
      conflict: outbox.filter((i) => i.status === 'CONFLICT').length,
      failed: outbox.filter((i) => i.status === 'FAILED').length,
      auth_required: outbox.filter((i) => i.status === 'AUTH_REQUIRED').length,
    },
    vault_accounts_count: Object.keys(vault.accounts).length,
  }
}

let warmCacheInFlight = false

export async function warmTenantOfflineCache(
  profile: UserProfile,
  options?: { deferUntilIdle?: boolean },
): Promise<void> {
  if (warmCacheInFlight) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  if (profile.role === 'superadmin') return

  const tenantId = resolveCurrentTenantId(profile.tenant?.public_id || profile.tenant_id)
  warmCacheInFlight = true

  const executeWarmJobs = async (): Promise<void> => {
    try {
      // Pengaman ganti akun cepat setelah pre-warm tertunda (idle): bila tenant
      // aktif sudah bukan tenant yang dijadwalkan, batalkan agar data tenant
      // lain tidak tertulis ke kunci cache tenant ini.
      try {
        const activeTenantNow = resolveCurrentTenantId()
        if (tenantId !== 'default' && activeTenantNow !== 'default' && activeTenantNow !== tenantId) {
          return
        }
      } catch {
        // abaikan kegagalan baca storage; lanjut seperti biasa
      }
      writeTenantLocalCache(tenantId, 'vendor_settings', 'tenant_profile', {
        tenant: profile.tenant ?? null,
        active_addons: profile.active_addons ?? [],
        effective_permissions: profile.effective_permissions ?? {},
      })

      const jobs: Array<() => Promise<void>> = []

      if (checkCanAccess(profile, 'pos', 'view')) {
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/pos/bootstrap')
            .then((boot) => {
              writeTenantLocalCache(tenantId, 'pos_bootstrap', 'default', boot)
              if (boot && typeof boot === 'object') {
                writeTenantLocalCache(tenantId, 'vendor_settings', 'pos_settings', boot.settings ?? {})
                const catalog = Array.isArray(boot.catalog_items) ? boot.catalog_items : []
                writeTenantLocalCache(tenantId, 'smart_search_items', 'catalog', catalog)
                writeTenantLocalCache(tenantId, 'inventory_stock', 'warehouses', boot.warehouses ?? [])
              }
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<{ items?: unknown[] }>('/v1/customers/suggestions?limit=50')
            .then((res) => {
              const items = Array.isArray(res?.items) ? res.items : []
              writeTenantLocalCache(tenantId, 'customers_kol', 'suggestions', items)
            })
            .catch(() => undefined),
        )
      }

      if (checkCanAccess(profile, 'pos', 'view') || checkCanAccess(profile, 'finance_sak', 'view')) {
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/customers?page_size=100')
            .then((res) => {
              if (res && typeof res === 'object') {
                writeTenantLocalCache(tenantId, 'customers_kol', 'list_default', res)
              }
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/customers/receivables?status=all')
            .then((res) => {
              if (res && typeof res === 'object') {
                writeTenantLocalCache(tenantId, 'customers_kol', 'receivables_default', res)
              }
            })
            .catch(() => undefined),
        )
      }

      if (checkCanAccess(profile, 'inventory', 'view')) {
        jobs.push(() =>
          apiRequest<{ items?: unknown[] }>('/v1/inventory/stock-lookup?q=&limit=100')
            .then((res) => {
              const items = Array.isArray(res?.items) ? res.items : []
              writeTenantLocalCache(tenantId, 'inventory_stock', 'stock_lookup', items)
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/stock-opname/sources')
            .then((res) => {
              if (res && typeof res === 'object') {
                writeTenantLocalCache(tenantId, 'inventory_stock', 'opname_sources', res)
              }
            })
            .catch(() => undefined),
        )
      }

      if (checkCanAccess(profile, 'dashboard', 'view') || checkCanAccess(profile, 'finance_sak', 'view')) {
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/dashboard/owner-summary')
            .then((summary) => {
              writeTenantLocalCache(tenantId, 'cash_summary', 'owner_summary', summary)
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/reports/cash-flow')
            .then((cf) => {
              if (cf && typeof cf === 'object') {
                writeTenantLocalCache(tenantId, 'cash_summary', 'cash_flow:latest', cf)
              }
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/finance/analytics-report?page=1&page_size=20')
            .then((ar) => {
              if (ar && typeof ar === 'object') {
                writeTenantLocalCache(tenantId, 'cash_summary', 'analytics:latest', ar)
              }
            })
            .catch(() => undefined),
        )
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/ai-recaps?limit=90')
            .then((ai) => {
              if (ai && typeof ai === 'object') {
                writeTenantLocalCache(tenantId, 'cash_summary', 'ai_recaps_list:latest', ai)
              }
            })
            .catch(() => undefined),
        )
      }

      if (checkCanAccess(profile, 'tax_report', 'view')) {
        jobs.push(() =>
          apiRequest<Record<string, unknown>>('/v1/reports/tax-summary')
            .then((tax) => {
              if (tax && typeof tax === 'object') {
                writeTenantLocalCache(tenantId, 'cash_summary', 'tax_summary:latest', tax)
              }
            })
            .catch(() => undefined),
        )
      }

      // Batasi konkurensi pre-warm (maks 2 request sekaligus) agar tidak
      // menenggelamkan request utama yang sedang dilihat pengguna.
      const limit = 2
      let nextIndex = 0
      const runners = Array.from({ length: Math.min(limit, jobs.length) }, async () => {
        while (nextIndex < jobs.length) {
          const job = jobs[nextIndex]
          nextIndex += 1
          try {
            await job()
          } catch {
            // satu tugas gagal tidak menghentikan pre-warm lain
          }
        }
      })
      await Promise.all(runners)
    } finally {
      warmCacheInFlight = false
    }
  }

  if (!options?.deferUntilIdle) {
    return executeWarmJobs()
  }
  // Pasca-login: tunda pre-warm sampai browser idle (atau maks 3 detik) supaya
  // request halaman yang sedang dibuka selalu menang lebih dulu.
  return new Promise<void>((resolve) => {
    const kick = () => {
      void executeWarmJobs().then(resolve, resolve)
    }
    const ric = (
      globalThis as {
        requestIdleCallback?: (callback: () => void, opts?: { timeout: number }) => void
      }
    ).requestIdleCallback
    if (ric) {
      ric(kick, { timeout: 3000 })
    } else {
      setTimeout(kick, 2000)
    }
  })
}

export function searchOfflineStockLookupCache<T = Record<string, unknown>>(
  query: string,
  tenantId?: string | null,
  limit = 6,
): T[] {
  const cleaned = query.trim().toLowerCase()
  if (cleaned.length < 2) return []

  const cached = readTenantLocalCache<unknown[]>(
    resolveCurrentTenantId(tenantId),
    'inventory_stock',
    'stock_lookup',
  )
  const rows = Array.isArray(cached?.data) ? cached.data : []
  if (rows.length === 0) return []

  const tokens = cleaned.split(/\s+/).filter(Boolean)
  const matched: T[] = []
  const maxItems = Math.max(1, Math.min(50, limit || 6))

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const rec = row as Record<string, unknown>
    const haystack = [
      rec.item_name,
      rec.variety,
      rec.sku,
      rec.warehouse_name,
      rec.source_badge,
    ]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .toLowerCase()

    if (!haystack) continue
    const allMatch = tokens.every((token) => haystack.includes(token))
    if (allMatch) {
      matched.push(row as T)
      if (matched.length >= maxItems) break
    }
  }
  return matched
}
