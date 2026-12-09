import { ApiError } from '../services/api'
import {
  OUTBOX_ENQUEUED_EVENT,
  endWebOfflineSession,
  enqueueBrowserOutboxAction,
  flushBrowserOutbox,
  readBrowserOutbox,
  resolveCurrentTenantId,
  retryBrowserOutboxItem,
} from './localOfflineStore'

export interface ReceiptSaleItemPayload {
  item_name: string
  qty: number
  unit_price: string
  subtotal_price: string
}

export interface ReceiptSalePayload {
  invoice_number: string
  sale_date: string
  customer_name: string
  payment_method: string
  payment_status: string
  subtotal_sales: string
  discount_amount: string
  packing_fee: string
  tax_amount: string
  shipping_fee: string
  grand_total: string
  paid_amount: string
  remaining_debt: string
  items: ReceiptSaleItemPayload[]
}

export interface ReceiptPrintPayload {
  tenant_id?: string | null
  direct_no_preview?: boolean
  paperSize: '58mm' | '80mm'
  farmName: string
  farmAddress: string | null
  storeWhatsapp: string | null
  show_whatsapp?: boolean
  headerNote: string | null
  footerNote: string | null
  sale: ReceiptSalePayload
}

export interface AndroidPrinterInfo {
  bluetoothEnabled: boolean
  permissionGranted: boolean
  printerName: string
  printerMac: string
  pairedCount: number
}

export interface PrinterTestResult {
  action: string
  success: boolean
  printerName: string
  pingMs: number
  message: string
  invoiceNumber?: string
}

export interface RawAndroidPrinterResult {
  action?: string
  success?: boolean
  printer_name?: string
  printerName?: string
  ping_ms?: number
  pingMs?: number
  message?: string
  invoice_number?: string
  invoiceNumber?: string
}

interface RawConnectedPrinterInfo {
  bluetooth_enabled?: boolean
  permission_granted?: boolean
  printer_name?: string
  printer_mac?: string
  paired_thermal_count?: number
}

export type OfflineSyncActionType =
  | 'pos_sale'
  | 'receivable_payment'
  | 'operational_expense'
  | 'operational_income'
  | 'customer_create'
  | 'customer_update'
  | 'tax_payment'
  | 'stock_opname'

export type OfflineSyncItemStatus =
  | 'PENDING'
  | 'SYNCING'
  | 'SYNCED'
  | 'CONFLICT'
  | 'AUTH_REQUIRED'
  | 'FAILED'

export interface OfflineSyncQueueItem {
  tenant_id?: string
  client_request_id: string
  action_type: string
  summary_label: string
  status: OfflineSyncItemStatus | string
  retry_count: number
  last_error: string | null
  created_at: number
  updated_at?: number
}

export interface EnqueueOfflineResult {
  success: boolean
  tenant_id?: string
  client_request_id: string
  pending_count: number
  message?: string
}

export interface SyncStatusEventDetail {
  tenant_id?: string | null
  pending_count: number
  auth_required_count?: number
  conflict_count?: number
  synced_count?: number
  syncing: boolean
  synced_ids?: string[]
  auth_required?: boolean
  last_error?: string | null
}

export interface OfflineLoginBridgeResult {
  success: boolean
  session: unknown | null
  message: string
}

export interface NativeSpeechResultDetail {
  text?: string
  transcript?: string
  isFinal?: boolean
  is_final?: boolean
  seq?: number
}

export interface NativeSpeechErrorDetail {
  code?: number | string
  message?: string
  fatal?: boolean
}

export interface NativeSpeechStateDetail {
  state?: 'listening' | 'ended' | 'stopped' | 'ready'
}

export interface NativeGpsCaptureResult {
  success: boolean
  latitude?: number
  longitude?: number
  accuracyMeters?: number
  address?: string
  formattedAddress?: string
  city?: string
  province?: string
  country?: string
  message?: string
  source?: 'android_native' | 'web_geolocation'
}

declare global {
  interface Window {
    NiatraBridge?: {
      isAndroidHybrid?: () => boolean
      getNetworkStatus?: () => string
      getConnectedPrinterInfo?: () => string
      testThermalPrinter?: (paperSize: string) => void
      printReceipt?: (jsonPayload: string) => void
      printReceiptDirect?: (jsonPayload: string) => void
      enqueueOfflineAction?: (actionJson: string) => string
      getPendingSyncCount?: () => number
      getPendingSyncList?: () => string
      triggerManualSync?: () => boolean
      retryFailedSyncItem?: (clientRequestId: string) => boolean
      saveOfflineLoginProfile?: (
        identifier: string,
        password: string,
        sessionJson: string,
      ) => boolean
      verifyOfflineLogin?: (identifier: string, password: string) => string
      saveLoginProfiles?: (profilesJson: string) => boolean
      getLoginProfiles?: () => string
      updateOfflineSessionSnapshot?: (sessionJson: string) => boolean
      endOfflineSessionOnLogout?: () => void
      clearOfflineSessionOnLogout?: () => void
      notifyOnlineSessionReady?: () => boolean
      putLocalCache?: (
        tenantId: string,
        namespace: string,
        cacheKey: string,
        payloadJson: string,
      ) => boolean
      getLocalCache?: (tenantId: string, namespace: string, cacheKey: string) => string
      listLocalCache?: (tenantId: string, namespace: string) => string
      deleteLocalCacheNamespace?: (tenantId: string, namespace: string) => boolean
      clearTenantLocalCache?: (tenantId: string) => boolean
      getLocalStorageSummary?: (tenantId: string) => string
      saveOrOpenPdfBase64?: (base64Data: string, filename: string) => boolean
      savePdfBase64?: (base64Data: string, filename: string) => boolean
      savePdfToDownloads?: (base64Data: string, filename: string) => boolean
      saveFileBase64?: (base64Data: string, filename: string, mimeType: string) => boolean
      downloadPdfFromUrl?: (fullUrl: string, filename: string) => boolean
      openPdfUrl?: (fullUrl: string, filename: string) => boolean
      checkPermissionStatus?: (permissionName: string) => string
      checkAllPermissions?: () => string
      requestPermission?: (permissionName: string) => string | boolean
      requestAllPermissions?: () => string | boolean
      openAppSettings?: () => boolean
      isSpeechRecognitionAvailable?: () => boolean
      startSpeechRecognition?: (langCode: string) => boolean
      stopSpeechRecognition?: () => boolean
      isGpsLocationAvailable?: () => boolean
      captureGpsAddress?: () => string | boolean | void
      requestGpsLocation?: (timeoutMs?: number) => string | boolean | void
      getCurrentGpsLocation?: () => string
      canUseBiometric?: () => boolean
      getBiometricDeviceId?: () => string
      saveBiometricBinding?: (
        identifier: string,
        biometricToken: string,
        enabled: boolean,
      ) => boolean
      syncBiometricPolicy?: (identifier: string, enabled: boolean) => boolean
      getBiometricAccountStatus?: (identifier: string) => string
      authenticateWithBiometric?: (
        identifier: string,
        title: string,
        subtitle: string,
      ) => void
      canScanBarcode?: () => boolean
      startBarcodeScanner?: (requestId: string) => boolean
      readClipboardText?: () => string
      getClipboardText?: () => string
    }
    onNiatraPrinterResult?: (result: RawAndroidPrinterResult) => void
    onNiatraSpeechResult?: (detail: NativeSpeechResultDetail | string) => void
    onNiatraSpeechError?: (detail: NativeSpeechErrorDetail | string) => void
    onNiatraSpeechState?: (detail: NativeSpeechStateDetail | string) => void
    onNiatraGpsResult?: (result: NativeGpsCaptureResult | string) => void
    onNiatraPermissionResult?: (result: unknown) => void
  }
}

const PRINTER_CALLBACK_TIMEOUT_MS = 15000
const TOAST_ELEMENT_ID = 'niatra-android-printer-toast'

export function isAndroidHybridApp(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.NiatraBridge?.isAndroidHybrid?.())
  } catch {
    return false
  }
}

export function isRunningInsideNiatraApp(): boolean {
  if (isAndroidHybridApp()) return true
  if (typeof navigator === 'undefined') return false
  try {
    return /NiatraAndroidHybrid/i.test(navigator.userAgent || '')
  } catch {
    return false
  }
}

export function isBrowserVisitor(): boolean {
  return !isRunningInsideNiatraApp()
}

export function getBrowserPlatformInfo(): {
  isAndroidBrowser: boolean
  isChromeBrowser: boolean
} {
  if (typeof navigator === 'undefined') {
    return { isAndroidBrowser: false, isChromeBrowser: false }
  }
  const ua = navigator.userAgent || ''
  return {
    isAndroidBrowser: /Android/i.test(ua),
    isChromeBrowser: /Chrome\//i.test(ua) && !/Edg\//i.test(ua) && !/OPR\//i.test(ua),
  }
}

export function isDeviceOffline(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true
  }
  if (isAndroidHybridApp()) {
    try {
      const bridgeStatus = window.NiatraBridge?.getNetworkStatus?.()
      if (bridgeStatus === 'offline') {
        return true
      }
    } catch {
      // Abaikan error membaca status bridge
    }
  }
  return false
}

export function isNetworkDisconnectError(err: unknown): boolean {
  if (isDeviceOffline()) return true
  if (err instanceof ApiError) {
    return false
  }
  if (err && typeof err === 'object') {
    const record = err as { response?: unknown; message?: unknown; name?: unknown }
    if (record.response !== undefined && record.response !== null) {
      return false
    }
    const msg = String(record.message || '')
    const name = String(record.name || '')
    if (
      /failed to fetch|networkerror|network request failed|load failed|err_internet_disconnected|network error|timeout/i.test(
        `${name} ${msg}`,
      )
    ) {
      return true
    }
  }
  return err instanceof TypeError
}

export function getAndroidPrinterInfo(): AndroidPrinterInfo | null {
  if (!isAndroidHybridApp()) return null
  try {
    const rawJson = window.NiatraBridge?.getConnectedPrinterInfo?.()
    if (!rawJson) return null
    const parsed = JSON.parse(rawJson) as RawConnectedPrinterInfo
    return {
      bluetoothEnabled: Boolean(parsed.bluetooth_enabled),
      permissionGranted: Boolean(parsed.permission_granted ?? true),
      printerName: String(parsed.printer_name || ''),
      printerMac: String(parsed.printer_mac || ''),
      pairedCount: Number(parsed.paired_thermal_count || 0),
    }
  } catch {
    return null
  }
}

function validateOfficialApiEndpoint(endpointPath: string): string {
  const clean = endpointPath.trim()
  if (!clean.startsWith('/api/v1/')) {
    throw new Error('Endpoint sinkronisasi offline wajib diawali /api/v1/.')
  }
  if (clean.includes('..') || clean.includes('://') || clean.includes('\\')) {
    throw new Error('Path endpoint sinkronisasi tidak valid.')
  }
  return clean
}

export function getAndroidPendingSyncCount(): number {
  if (!isAndroidHybridApp()) {
    return readBrowserOutbox().filter((item) => item.status !== 'SYNCED').length
  }
  try {
    const count = window.NiatraBridge?.getPendingSyncCount?.()
    return typeof count === 'number' && Number.isFinite(count) ? count : 0
  } catch {
    return 0
  }
}

export function getAndroidSyncQueue(): OfflineSyncQueueItem[] {
  if (!isAndroidHybridApp()) {
    return readBrowserOutbox()
  }
  try {
    const raw = window.NiatraBridge?.getPendingSyncList?.()
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as OfflineSyncQueueItem[]) : []
  } catch {
    return []
  }
}

export function enqueueAndroidOfflineAction(params: {
  tenantId?: string
  clientRequestId: string
  actionType: OfflineSyncActionType
  endpointPath: string
  httpMethod?: 'POST' | 'PUT' | 'PATCH'
  payload: Record<string, unknown>
  summaryLabel: string
}): EnqueueOfflineResult {
  const safeEndpoint = validateOfficialApiEndpoint(params.endpointPath)
  const cleanId = params.clientRequestId.trim()
  if (!cleanId) {
    throw new Error('clientRequestId wajib diisi untuk antrean offline idempoten.')
  }

  const activeTenantId = resolveCurrentTenantId(params.tenantId)
  const payloadWithId: Record<string, unknown> = {
    ...params.payload,
    client_request_id: cleanId,
  }

  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.enqueueOfflineAction !== 'function') {
    return enqueueBrowserOutboxAction({
      tenantId: activeTenantId,
      clientRequestId: cleanId,
      actionType: params.actionType,
      endpointPath: safeEndpoint,
      httpMethod: params.httpMethod || 'POST',
      payload: payloadWithId,
      summaryLabel: params.summaryLabel,
    })
  }

  const rawResult = window.NiatraBridge.enqueueOfflineAction(
    JSON.stringify({
      tenant_id: activeTenantId,
      client_request_id: cleanId,
      action_type: params.actionType,
      endpoint_path: safeEndpoint,
      http_method: params.httpMethod || 'POST',
      payload: payloadWithId,
      summary_label: params.summaryLabel,
    }),
  )

  const parsed = JSON.parse(rawResult) as EnqueueOfflineResult
  if (!parsed.success) {
    throw new Error(parsed.message || 'Gagal menyimpan transaksi ke antrean offline.')
  }

  window.dispatchEvent(
    new CustomEvent<SyncStatusEventDetail>('niatra-sync-status', {
      detail: {
        tenant_id: parsed.tenant_id || activeTenantId,
        pending_count: Number(parsed.pending_count || getAndroidPendingSyncCount()),
        syncing: false,
      },
    }),
  )
  window.dispatchEvent(
    new CustomEvent(OUTBOX_ENQUEUED_EVENT, {
      detail: {
        tenant_id: parsed.tenant_id || activeTenantId,
        client_request_id: cleanId,
      },
    }),
  )

  return parsed
}

export function triggerAndroidManualSync(): boolean {
  if (!isAndroidHybridApp()) {
    void flushBrowserOutbox()
    return true
  }
  try {
    return Boolean(window.NiatraBridge?.triggerManualSync?.())
  } catch {
    return false
  }
}

export function retryAndroidFailedSyncItem(clientRequestId: string): boolean {
  if (!clientRequestId.trim()) return false
  if (!isAndroidHybridApp()) {
    const ok = retryBrowserOutboxItem(clientRequestId.trim())
    if (ok && !isDeviceOffline()) {
      void flushBrowserOutbox()
    }
    return ok
  }
  try {
    return Boolean(window.NiatraBridge?.retryFailedSyncItem?.(clientRequestId.trim()))
  } catch {
    return false
  }
}

export function notifyAndroidOnlineSessionReady(): void {
  if (isAndroidHybridApp()) {
    try {
      window.NiatraBridge?.notifyOnlineSessionReady?.()
    } catch {
      // Abaikan error bridge
    }
    return
  }
  void flushBrowserOutbox()
}

export function saveAndroidOfflineLoginProfile(
  identifier: string,
  password: string,
  sessionJson: string,
): boolean {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.saveOfflineLoginProfile !== 'function'
  ) {
    return false
  }
  try {
    return Boolean(
      window.NiatraBridge.saveOfflineLoginProfile(identifier, password, sessionJson),
    )
  } catch {
    return false
  }
}

/** Simpan daftar profil login (nama, kontak, foto — TANPA PIN) ke penyimpanan lokal aplikasi Android. */
export function writeAndroidSavedLoginProfiles(profilesJson: string): boolean {
  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.saveLoginProfiles !== 'function') {
    return false
  }
  try {
    return Boolean(window.NiatraBridge.saveLoginProfiles(profilesJson))
  } catch {
    return false
  }
}

/** Baca daftar profil login tersimpan dari penyimpanan lokal aplikasi Android (JSON array). */
export function readAndroidSavedLoginProfiles(): string {
  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.getLoginProfiles !== 'function') {
    return ''
  }
  try {
    return String(window.NiatraBridge.getLoginProfiles() || '')
  } catch {
    return ''
  }
}

export function verifyAndroidOfflineLogin(
  identifier: string,
  password: string,
): OfflineLoginBridgeResult {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.verifyOfflineLogin !== 'function'
  ) {
    return {
      success: false,
      session: null,
      message: 'Login offline hanya tersedia di Aplikasi Android Niatra.',
    }
  }
  try {
    const raw = window.NiatraBridge.verifyOfflineLogin(identifier, password)
    if (!raw) {
      return {
        success: false,
        session: null,
        message: 'Tidak ada profil akun offline tersimpan di perangkat ini.',
      }
    }
    const parsed = JSON.parse(raw) as {
      success?: unknown
      session?: unknown
      message?: unknown
    }
    const success = Boolean(parsed?.success)
    return {
      success,
      session: parsed?.session ?? null,
      message:
        typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : success
            ? 'Login offline terverifikasi.'
            : 'Akun atau kata sandi offline tidak sesuai.',
    }
  } catch {
    return {
      success: false,
      session: null,
      message: 'Gagal memverifikasi brankas login offline di perangkat.',
    }
  }
}

export function updateAndroidOfflineSessionSnapshot(sessionJson: string): boolean {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.updateOfflineSessionSnapshot !== 'function'
  ) {
    return false
  }
  try {
    return Boolean(window.NiatraBridge.updateOfflineSessionSnapshot(sessionJson))
  } catch {
    return false
  }
}

export function clearAndroidOfflineSessionOnLogout(): void {
  endWebOfflineSession()
  if (!isAndroidHybridApp()) {
    return
  }
  try {
    if (typeof window.NiatraBridge?.endOfflineSessionOnLogout === 'function') {
      window.NiatraBridge.endOfflineSessionOnLogout()
      return
    }
    window.NiatraBridge?.clearOfflineSessionOnLogout?.()
  } catch {
    // Abaikan error bridge saat logout
  }
}

export interface AndroidBiometricStatusResult {
  enabled: boolean
  has_token: boolean
  has_session: boolean
}

export interface AndroidBiometricPromptResult {
  success: boolean
  identifier: string
  biometricToken: string | null
  session: unknown | null
  error?: string
}

export function canUseAndroidBiometric(): boolean {
  if (!isAndroidHybridApp()) return false
  try {
    return Boolean(window.NiatraBridge?.canUseBiometric?.())
  } catch {
    return false
  }
}

export function getAndroidBiometricDeviceId(): string {
  if (!isAndroidHybridApp()) return ''
  try {
    return String(window.NiatraBridge?.getBiometricDeviceId?.() || '').trim()
  } catch {
    return ''
  }
}

export function saveAndroidBiometricBinding(
  identifier: string,
  biometricToken: string,
  enabled: boolean,
): boolean {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.saveBiometricBinding !== 'function'
  ) {
    return false
  }
  try {
    return Boolean(
      window.NiatraBridge.saveBiometricBinding(identifier, biometricToken, enabled),
    )
  } catch {
    return false
  }
}

export function syncAndroidBiometricPolicy(
  identifier: string,
  enabled: boolean,
): boolean {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.syncBiometricPolicy !== 'function'
  ) {
    return false
  }
  try {
    return Boolean(window.NiatraBridge.syncBiometricPolicy(identifier, enabled))
  } catch {
    return false
  }
}

export function getAndroidBiometricAccountStatus(
  identifier: string,
): AndroidBiometricStatusResult {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.getBiometricAccountStatus !== 'function'
  ) {
    return { enabled: false, has_token: false, has_session: false }
  }
  try {
    const raw = window.NiatraBridge.getBiometricAccountStatus(identifier)
    if (!raw) return { enabled: false, has_token: false, has_session: false }
    const parsed = JSON.parse(raw) as Partial<AndroidBiometricStatusResult>
    return {
      enabled: Boolean(parsed.enabled),
      has_token: Boolean(parsed.has_token),
      has_session: Boolean(parsed.has_session),
    }
  } catch {
    return { enabled: false, has_token: false, has_session: false }
  }
}

export function authenticateWithAndroidBiometric(
  identifier: string,
  title = 'Masuk dengan Sidik Jari',
  subtitle = 'Tempelkan sidik jari Anda untuk masuk ke Niatra',
  timeoutMs = 30000,
): Promise<AndroidBiometricPromptResult> {
  if (
    !isAndroidHybridApp() ||
    typeof window.NiatraBridge?.authenticateWithBiometric !== 'function'
  ) {
    return Promise.resolve({
      success: false,
      identifier,
      biometricToken: null,
      session: null,
      error: 'Sidik jari hanya tersedia di Aplikasi Android Niatra.',
    })
  }

  return new Promise<AndroidBiometricPromptResult>((resolve) => {
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      window.removeEventListener('niatra-biometric-result', handleEvent)
      resolve({
        success: false,
        identifier,
        biometricToken: null,
        session: null,
        error: 'Waktu verifikasi sidik jari habis. Coba lagi atau masukkan PIN 6 angka.',
      })
    }, timeoutMs)

    const handleEvent = (ev: Event) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('niatra-biometric-result', handleEvent)
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail || {}
      resolve({
        success: Boolean(detail.success),
        identifier: typeof detail.identifier === 'string' ? detail.identifier : identifier,
        biometricToken:
          typeof detail.biometric_token === 'string' && detail.biometric_token.trim()
            ? detail.biometric_token.trim()
            : null,
        session: detail.session ?? null,
        error: typeof detail.error === 'string' ? detail.error : undefined,
      })
    }

    window.addEventListener('niatra-biometric-result', handleEvent)
    try {
      window.NiatraBridge!.authenticateWithBiometric!(identifier, title, subtitle)
    } catch {
      if (!settled) {
        settled = true
        window.clearTimeout(timer)
        window.removeEventListener('niatra-biometric-result', handleEvent)
        resolve({
          success: false,
          identifier,
          biometricToken: null,
          session: null,
          error: 'Gagal membuka pemindai sidik jari perangkat.',
        })
      }
    }
  })
}

function normalizePrinterResult(
  actionFallback: string,
  raw: RawAndroidPrinterResult | null | undefined,
): PrinterTestResult {
  const success = Boolean(raw?.success)
  const printerName = String(raw?.printer_name ?? raw?.printerName ?? '')
  const pingValue = Number(raw?.ping_ms ?? raw?.pingMs ?? 0)
  const pingMs = Number.isFinite(pingValue) && pingValue > 0 ? Math.round(pingValue) : 0
  const message = String(
    raw?.message ||
      (success
        ? 'Printer bangun & struk berhasil dicetak.'
        : 'Printer gagal merespons. Pastikan Bluetooth & printer menyala.'),
  )

  return {
    action: String(raw?.action || actionFallback),
    success,
    printerName,
    pingMs,
    message,
    invoiceNumber: String(raw?.invoice_number ?? raw?.invoiceNumber ?? ''),
  }
}

function awaitBridgeCallback(
  actionName: string,
  trigger: () => void,
): Promise<PrinterTestResult> {
  return new Promise((resolve) => {
    let settled = false
    const previousCallback = window.onNiatraPrinterResult

    const finish = (res: PrinterTestResult) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      if (window.onNiatraPrinterResult === callbackHandler) {
        window.onNiatraPrinterResult = previousCallback
      }
      resolve(res)
    }

    const timeoutId = window.setTimeout(() => {
      finish({
        action: actionName,
        success: false,
        printerName: '',
        pingMs: 0,
        message: 'Waktu tunggu habis (15 detik). Pastikan printer menyala & ter-pair di Bluetooth HP.',
      })
    }, PRINTER_CALLBACK_TIMEOUT_MS)

    const callbackHandler = (raw: RawAndroidPrinterResult) => {
      if (typeof previousCallback === 'function') {
        try {
          previousCallback(raw)
        } catch {
          // Abaikan error listener sebelumnya
        }
      }
      finish(normalizePrinterResult(actionName, raw))
    }

    window.onNiatraPrinterResult = callbackHandler

    try {
      trigger()
    } catch (err) {
      finish({
        action: actionName,
        success: false,
        printerName: '',
        pingMs: 0,
        message:
          err instanceof Error && err.message
            ? err.message
            : 'Gagal memanggil driver printer Android.',
      })
    }
  })
}

export function runAndroidThermalTest(
  paperSize: '58mm' | '80mm',
): Promise<PrinterTestResult> {
  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.testThermalPrinter !== 'function') {
    return Promise.resolve({
      action: 'test_printer',
      success: false,
      printerName: '',
      pingMs: 0,
      message: 'Aplikasi tidak sedang berjalan di Android Hybrid Niatra.',
    })
  }

  return awaitBridgeCallback('test_printer', () => {
    window.NiatraBridge?.testThermalPrinter?.(paperSize)
  })
}

export async function sendReceiptToAndroidPrinter(
  receiptPayload: ReceiptPrintPayload,
): Promise<PrinterTestResult> {
  const bridge = window.NiatraBridge
  const hasDirectPrint = typeof bridge?.printReceiptDirect === 'function'
  const hasLegacyPrint = typeof bridge?.printReceipt === 'function'
  if (!isAndroidHybridApp() || (!hasDirectPrint && !hasLegacyPrint)) {
    return {
      action: 'print_receipt',
      success: false,
      printerName: '',
      pingMs: 0,
      message: 'Driver cetak Bluetooth langsung hanya tersedia di Aplikasi Android Niatra.',
      invoiceNumber: receiptPayload.sale.invoice_number,
    }
  }

  try {
    const btStatus = bridge?.checkPermissionStatus?.('bluetooth')
    if (btStatus === 'prompt' && typeof bridge?.requestPermission === 'function') {
      bridge.requestPermission('bluetooth')
    }
  } catch {
    // Tetap lanjutkan proses cetak agar bridge Kotlin menangani izin bila diperlukan
  }

  const enrichedPayload: ReceiptPrintPayload = {
    ...receiptPayload,
    tenant_id: resolveCurrentTenantId(receiptPayload.tenant_id || undefined),
    direct_no_preview: true,
  }

  return awaitBridgeCallback('print_receipt', () => {
    const serialized = JSON.stringify(enrichedPayload)
    if (hasDirectPrint) {
      bridge?.printReceiptDirect?.(serialized)
    } else {
      bridge?.printReceipt?.(serialized)
    }
  })
}

export function showNiatraToast(
  message: string,
  variant: 'info' | 'warning' | 'error' = 'info',
): void {
  if (typeof document === 'undefined') return
  const existing = document.getElementById(TOAST_ELEMENT_ID)
  if (existing) {
    existing.remove()
  }

  const toast = document.createElement('div')
  toast.id = TOAST_ELEMENT_ID
  toast.setAttribute('role', 'status')
  toast.style.position = 'fixed'
  toast.style.left = '12px'
  toast.style.right = '12px'
  toast.style.bottom = '68px'
  toast.style.zIndex = '9999'
  toast.style.maxWidth = '420px'
  toast.style.margin = '0 auto'
  toast.style.padding = '10px 14px'
  toast.style.borderRadius = '14px'
  toast.style.fontFamily = '"Barlow", Inter, system-ui, sans-serif'
  toast.style.fontSize = '12.5px'
  toast.style.fontWeight = '700'
  toast.style.boxShadow = '0 8px 24px rgba(6, 58, 94, 0.16)'
  toast.textContent = message

  if (variant === 'info') {
    toast.style.backgroundColor = '#D9F0FB'
    toast.style.border = '1.5px solid #0A6EBD'
    toast.style.color = '#063A5E'
  } else if (variant === 'warning') {
    toast.style.backgroundColor = '#FEF3C7'
    toast.style.border = '1.5px solid #F59E0B'
    toast.style.color = '#0B2A3F'
  } else {
    toast.style.backgroundColor = '#FEE2E2'
    toast.style.border = '1.5px solid #EF4444'
    toast.style.color = '#EF4444'
  }

  document.body.appendChild(toast)
  window.setTimeout(() => {
    if (toast.parentNode) {
      toast.remove()
    }
  }, 4500)
}

function blobToPureBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const raw = String(reader.result || '')
      const commaIdx = raw.indexOf(',')
      resolve(commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw)
    }
    reader.onerror = () => reject(new Error('Gagal membaca file PDF.'))
    reader.readAsDataURL(blob)
  })
}

export interface DispatchPdfOptions {
  preferDirectDownload?: boolean
}

export async function dispatchPdfToAndroidOrBrowser(
  blob: Blob,
  absoluteUrl: string,
  filename: string,
  options?: DispatchPdfOptions,
): Promise<'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'> {
  if (isRunningInsideNiatraApp()) {
    const bridge = window.NiatraBridge
    let bridgeHadSaveMethod = false
    if (
      bridge &&
      (typeof bridge.saveOrOpenPdfBase64 === 'function' ||
        typeof bridge.savePdfToDownloads === 'function' ||
        typeof bridge.savePdfBase64 === 'function' ||
        typeof bridge.saveFileBase64 === 'function')
    ) {
      bridgeHadSaveMethod = true
      const b64 = await blobToPureBase64(blob)
      const tryCallBridgeSave = (fn: (() => boolean | undefined) | undefined): boolean => {
        if (!fn) return false
        try {
          return Boolean(fn())
        } catch {
          return false
        }
      }
      const saved =
        tryCallBridgeSave(() => bridge.saveOrOpenPdfBase64?.(b64, filename)) ||
        tryCallBridgeSave(() => bridge.savePdfToDownloads?.(b64, filename)) ||
        tryCallBridgeSave(() => bridge.savePdfBase64?.(b64, filename)) ||
        tryCallBridgeSave(() => bridge.saveFileBase64?.(b64, filename, 'application/pdf'))
      if (saved) {
        return 'android_bridge'
      }
    }

    if (absoluteUrl && typeof bridge?.downloadPdfFromUrl === 'function') {
      try {
        if (bridge.downloadPdfFromUrl(absoluteUrl, filename)) {
          return 'android_url'
        }
      } catch {
        // Lanjut ke openPdfUrl
      }
    }
    if (absoluteUrl && typeof bridge?.openPdfUrl === 'function') {
      try {
        if (bridge.openPdfUrl(absoluteUrl, filename)) {
          return 'android_url'
        }
      } catch {
        // Lanjut ke fallback
      }
    }
    if (bridgeHadSaveMethod || bridge) {
      throw new Error(
        'Gagal menyimpan PDF ke folder Download HP. Pastikan izin penyimpanan aktif lalu coba lagi.',
      )
    }
    if (absoluteUrl) {
      const opened = window.open(absoluteUrl, '_blank', 'noopener')
      if (!opened) {
        window.location.assign(absoluteUrl)
      }
      return 'android_url'
    }
    const blobUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = blobUrl
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 8000)
    return 'browser_download'
  }

  const objectUrl = URL.createObjectURL(blob)
  if (!options?.preferDirectDownload) {
    const previewTab = window.open(objectUrl, '_blank', 'noopener')
    if (previewTab) {
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000)
      return 'browser_preview'
    }
  }

  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 3000)
  return 'browser_download'
}

export async function savePdfDocumentWithFeedback(
  blob: Blob,
  filename: string,
  absoluteUrl = '',
  options?: DispatchPdfOptions,
): Promise<{
  mode: 'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'
  filename: string
  message: string
}> {
  const mode = await dispatchPdfToAndroidOrBrowser(blob, absoluteUrl, filename, options)
  const message =
    mode === 'android_bridge'
      ? `File PDF "${filename}" tersimpan di folder Download/Niatra pada HP Anda.`
      : mode === 'android_url'
        ? `File PDF "${filename}" dikirim ke Aplikasi Android (Download/Niatra).`
        : mode === 'browser_download'
          ? `File PDF "${filename}" berhasil disimpan ke folder Unduhan perangkat.`
          : `Pratinjau PDF "${filename}" terbuka — silakan simpan atau cetak.`
  showNiatraToast(message, 'info')
  return { mode, filename, message }
}

export function showAndroidPrinterToast(result: PrinterTestResult): void {
  if (result.success) {
    const printerLabel = result.printerName || 'Printer Thermal'
    const pingPart = result.pingMs > 0 ? ` · Ping ${result.pingMs} ms` : ''
    showNiatraToast(`Cetak berhasil ke ${printerLabel}${pingPart}`, 'info')
  } else {
    showNiatraToast(result.message, 'error')
  }
}

export interface AndroidSpeechHandlers {
  onResult: (text: string, isFinal: boolean, seq?: number) => void
  onError: (message: string, fatal: boolean) => void
  onEnd?: () => void
}

function parseJsonObjectSafe<T>(raw: unknown): T | null {
  if (!raw) return null
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    try {
      return JSON.parse(trimmed) as T
    } catch {
      return null
    }
  }
  if (typeof raw === 'object') {
    return raw as T
  }
  return null
}

export function hasAndroidNativeSpeechBridge(): boolean {
  if (typeof window === 'undefined' || !isAndroidHybridApp()) return false
  try {
    const bridge = window.NiatraBridge
    if (!bridge || typeof bridge.startSpeechRecognition !== 'function') {
      return false
    }
    if (typeof bridge.isSpeechRecognitionAvailable === 'function') {
      return Boolean(bridge.isSpeechRecognitionAvailable())
    }
    return true
  } catch {
    return false
  }
}

export function stopAndroidSpeechRecognition(): void {
  if (typeof window === 'undefined') return
  try {
    window.NiatraBridge?.stopSpeechRecognition?.()
  } catch {
    // Abaikan error saat menghentikan mic native Android
  }
}

export function startAndroidSpeechRecognition(
  langCode: string,
  handlers: AndroidSpeechHandlers,
): () => void {
  if (typeof window === 'undefined' || !hasAndroidNativeSpeechBridge()) {
    handlers.onError('Mikrofon bawaan aplikasi Android tidak tersedia.', true)
    return () => undefined
  }

  let disposed = false
  const prevOnResult = window.onNiatraSpeechResult
  const prevOnError = window.onNiatraSpeechError
  const prevOnState = window.onNiatraSpeechState

  const handleParsedResult = (payload: NativeSpeechResultDetail | string) => {
    if (disposed) return
    if (typeof payload === 'string') {
      const parsed = parseJsonObjectSafe<NativeSpeechResultDetail>(payload)
      if (parsed) {
        handleParsedResult(parsed)
        return
      }
      const trimmed = payload.trim()
      if (trimmed) {
        handlers.onResult(trimmed, true)
      }
      return
    }
    const text = (payload.text ?? payload.transcript ?? '').trim()
    if (!text) return
    const isFinal = Boolean(payload.isFinal ?? payload.is_final ?? true)
    handlers.onResult(text, isFinal, payload.seq)
  }

  const handleParsedError = (payload: NativeSpeechErrorDetail | string) => {
    if (disposed) return
    if (typeof payload === 'string') {
      const parsed = parseJsonObjectSafe<NativeSpeechErrorDetail>(payload)
      if (parsed) {
        handleParsedError(parsed)
        return
      }
      handlers.onError(payload || 'Gagal menangkap suara di aplikasi Android.', false)
      return
    }
    const msg = payload.message || 'Gagal menangkap suara di aplikasi Android.'
    const codeStr = String(payload.code ?? '').toLowerCase()
    const fatal = Boolean(
      payload.fatal ??
        (codeStr === '9' ||
          codeStr.includes('permission') ||
          codeStr.includes('not-allowed') ||
          codeStr.includes('audio')),
    )
    handlers.onError(msg, fatal)
  }

  const handleParsedState = (payload: NativeSpeechStateDetail | string) => {
    if (disposed) return
    const stateValue =
      typeof payload === 'string'
        ? parseJsonObjectSafe<NativeSpeechStateDetail>(payload)?.state ?? payload
        : payload?.state
    if (stateValue === 'ended' || stateValue === 'stopped') {
      handlers.onEnd?.()
    }
  }

  const resultEventListener = (ev: Event) => {
    const customEv = ev as CustomEvent<NativeSpeechResultDetail | string>
    if (customEv.detail !== undefined) handleParsedResult(customEv.detail)
  }
  const errorEventListener = (ev: Event) => {
    const customEv = ev as CustomEvent<NativeSpeechErrorDetail | string>
    if (customEv.detail !== undefined) handleParsedError(customEv.detail)
  }
  const stateEventListener = (ev: Event) => {
    const customEv = ev as CustomEvent<NativeSpeechStateDetail | string>
    if (customEv.detail !== undefined) handleParsedState(customEv.detail)
  }

  window.onNiatraSpeechResult = handleParsedResult
  window.onNiatraSpeechError = handleParsedError
  window.onNiatraSpeechState = handleParsedState
  window.addEventListener('niatra:speech-result', resultEventListener)
  window.addEventListener('niatra:speech-error', errorEventListener)
  window.addEventListener('niatra:speech-state', stateEventListener)

  try {
    const started = window.NiatraBridge?.startSpeechRecognition?.(langCode || 'id-ID')
    if (started === false) {
      handlers.onError('Mikrofon Android menolak memulai rekaman suara.', false)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menjalankan mikrofon Android.'
    handlers.onError(message, false)
  }

  return () => {
    if (disposed) return
    disposed = true
    window.removeEventListener('niatra:speech-result', resultEventListener)
    window.removeEventListener('niatra:speech-error', errorEventListener)
    window.removeEventListener('niatra:speech-state', stateEventListener)
    if (window.onNiatraSpeechResult === handleParsedResult) {
      window.onNiatraSpeechResult = prevOnResult
    }
    if (window.onNiatraSpeechError === handleParsedError) {
      window.onNiatraSpeechError = prevOnError
    }
    if (window.onNiatraSpeechState === handleParsedState) {
      window.onNiatraSpeechState = prevOnState
    }
    stopAndroidSpeechRecognition()
  }
}

export function hasAndroidNativeGpsBridge(): boolean {
  if (typeof window === 'undefined' || !isAndroidHybridApp()) return false
  try {
    const bridge = window.NiatraBridge
    if (!bridge) return false
    const hasFn =
      typeof bridge.captureGpsAddress === 'function' ||
      typeof bridge.requestGpsLocation === 'function' ||
      typeof bridge.getCurrentGpsLocation === 'function'
    if (!hasFn) return false
    if (typeof bridge.isGpsLocationAvailable === 'function') {
      return Boolean(bridge.isGpsLocationAvailable())
    }
    return true
  } catch {
    return false
  }
}

function normalizeAndroidGpsPayload(raw: unknown): NativeGpsCaptureResult | null {
  const obj = parseJsonObjectSafe<Record<string, unknown>>(raw)
  if (!obj) return null
  const lat = Number(obj.latitude ?? obj.lat)
  const lng = Number(obj.longitude ?? obj.lng ?? obj.lon)
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
  const address = String(obj.address ?? obj.formattedAddress ?? '').trim()
  const successFlag = obj.success === undefined ? hasCoords : Boolean(obj.success)
  return {
    success: successFlag && (hasCoords || Boolean(address)),
    latitude: hasCoords ? lat : undefined,
    longitude: hasCoords ? lng : undefined,
    accuracyMeters: Number.isFinite(Number(obj.accuracyMeters ?? obj.accuracy))
      ? Number(obj.accuracyMeters ?? obj.accuracy)
      : undefined,
    address: address || undefined,
    formattedAddress: String(obj.formattedAddress ?? address).trim() || undefined,
    city: typeof obj.city === 'string' ? obj.city.trim() : undefined,
    province: typeof obj.province === 'string' ? obj.province.trim() : undefined,
    country: typeof obj.country === 'string' ? obj.country.trim() : undefined,
    message: typeof obj.message === 'string' ? obj.message.trim() : undefined,
    source: 'android_native',
  }
}

export function requestAndroidGpsAddress(timeoutMs = 15000): Promise<NativeGpsCaptureResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !hasAndroidNativeGpsBridge()) {
      resolve({
        success: false,
        message: 'Jembatan GPS bawaan Android belum tersedia.',
        source: 'android_native',
      })
      return
    }

    const bridge = window.NiatraBridge
    try {
      if (typeof bridge?.getCurrentGpsLocation === 'function') {
        const syncRes = normalizeAndroidGpsPayload(bridge.getCurrentGpsLocation())
        if (syncRes?.success) {
          resolve(syncRes)
          return
        }
      }
    } catch {
      // Lanjut ke mode async callback
    }

    let settled = false
    const prevCallback = window.onNiatraGpsResult

    const finish = (result: NativeGpsCaptureResult) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('niatra:gps-result', domListener)
      if (window.onNiatraGpsResult === globalListener) {
        window.onNiatraGpsResult = prevCallback
      }
      resolve(result)
    }

    const globalListener = (raw: NativeGpsCaptureResult | string) => {
      const normalized = normalizeAndroidGpsPayload(raw)
      if (normalized) {
        finish(normalized)
      } else {
        finish({
          success: false,
          message: 'Data lokasi GPS dari aplikasi Android tidak terbaca.',
          source: 'android_native',
        })
      }
    }

    const domListener = (ev: Event) => {
      const customEv = ev as CustomEvent<NativeGpsCaptureResult | string>
      if (customEv.detail !== undefined) {
        globalListener(customEv.detail)
      }
    }

    const timer = window.setTimeout(() => {
      finish({
        success: false,
        message: 'Waktu mengambil lokasi GPS habis. Pastikan GPS HP aktif.',
        source: 'android_native',
      })
    }, timeoutMs)

    window.onNiatraGpsResult = globalListener
    window.addEventListener('niatra:gps-result', domListener)

    try {
      const directResult =
        typeof bridge?.captureGpsAddress === 'function'
          ? bridge.captureGpsAddress()
          : bridge?.requestGpsLocation?.(timeoutMs)

      if (typeof directResult === 'string' && directResult.trim()) {
        const parsedSync = normalizeAndroidGpsPayload(directResult)
        if (parsedSync?.success) {
          finish(parsedSync)
          return
        }
      }
      if (directResult === false) {
        finish({
          success: false,
          message: 'Izin lokasi GPS ditolak oleh sistem Android.',
          source: 'android_native',
        })
      }
    } catch (err) {
      finish({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal meminta GPS dari aplikasi Android.',
        source: 'android_native',
      })
    }
  })
}

export interface AndroidBarcodeScanResult {
  success: boolean
  code?: string
  format?: string
  cancelled?: boolean
  message?: string
  requestId?: string
}

export function hasAndroidBarcodeScanner(): boolean {
  if (typeof window === 'undefined' || !isAndroidHybridApp()) return false
  try {
    const bridge = window.NiatraBridge
    if (!bridge || typeof bridge.startBarcodeScanner !== 'function') {
      return false
    }
    if (typeof bridge.canScanBarcode === 'function') {
      return Boolean(bridge.canScanBarcode())
    }
    return true
  } catch {
    return false
  }
}

export function requestAndroidBarcodeScan(timeoutMs = 60000): Promise<AndroidBarcodeScanResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !hasAndroidBarcodeScanner()) {
      resolve({
        success: false,
        message: 'Pemindai kamera bawaan aplikasi Android tidak tersedia.',
      })
      return
    }

    const requestId = `bc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    let settled = false

    const finish = (result: AndroidBarcodeScanResult) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      window.removeEventListener('niatra-barcode-result', domListener)
      resolve(result)
    }

    const domListener = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown> | string>).detail
      let obj: Record<string, unknown> | null = null
      if (typeof detail === 'string') {
        obj = parseJsonObjectSafe<Record<string, unknown>>(detail)
      } else if (detail && typeof detail === 'object') {
        obj = detail
      }
      if (!obj) return
      const resReqId = typeof obj.requestId === 'string' ? obj.requestId : ''
      if (resReqId && resReqId !== requestId) return

      const code = typeof obj.code === 'string' ? obj.code.trim() : ''
      const format = typeof obj.format === 'string' ? obj.format.trim() : undefined
      const cancelled = Boolean(obj.cancelled)
      const success = Boolean(obj.success) && Boolean(code)
      const message = typeof obj.message === 'string' ? obj.message.trim() : undefined
      finish({
        success,
        code: code || undefined,
        format,
        cancelled,
        message,
        requestId: resReqId || requestId,
      })
    }

    const timer = window.setTimeout(() => {
      finish({
        success: false,
        cancelled: true,
        message: 'Waktu tunggu pemindaian kamera habis.',
        requestId,
      })
    }, timeoutMs)

    window.addEventListener('niatra-barcode-result', domListener)
    try {
      const started = window.NiatraBridge?.startBarcodeScanner?.(requestId)
      if (started === false) {
        finish({
          success: false,
          message: 'Gagal membuka pemindai kamera bawaan HP.',
          requestId,
        })
      }
    } catch {
      finish({
        success: false,
        message: 'Jembatan kamera barcode Android mengalami kendala.',
        requestId,
      })
    }
  })
}

export type DevicePermissionKey =
  | 'gps'
  | 'camera'
  | 'gallery_storage'
  | 'microphone'
  | 'bluetooth'
export type DevicePermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

export const WATERFALL_PERMISSION_ORDER: DevicePermissionKey[] = [
  'gps',
  'camera',
  'gallery_storage',
  'microphone',
  'bluetooth',
]

export interface DevicePermissionAuditItem {
  key: DevicePermissionKey
  label: string
  purpose: string
  status: DevicePermissionState
  guidance: string
}

export interface WaterfallPermissionStepResult {
  key: DevicePermissionKey
  label: string
  previousStatus: DevicePermissionState
  nextStatus: DevicePermissionState
  skipped: boolean
}

const INITIAL_WATERFALL_STORAGE_KEY = 'niatra_permission_waterfall_done_v1'

const PERMISSION_META: Record<
  DevicePermissionKey,
  { label: string; purpose: string; guidance: string }
> = {
  gps: {
    label: 'Lokasi / GPS',
    purpose: 'Isi otomatis titik koordinat & alamat pengiriman/kolam.',
    guidance: 'Izin lokasi belum diizinkan. Izinkan akses lokasi agar alamat GPS terisi otomatis.',
  },
  camera: {
    label: 'Kamera',
    purpose: 'Scan barcode barang/koi dan ambil foto nota/QRIS langsung.',
    guidance: 'Izin kamera belum diizinkan. Izinkan akses kamera untuk scan barcode dan ambil foto.',
  },
  gallery_storage: {
    label: 'Galeri Foto & Penyimpanan PDF',
    purpose: 'Pilih gambar QRIS/bukti bayar dari galeri & simpan file kuitansi PDF A4.',
    guidance: 'Izin galeri dan penyimpanan file belum diizinkan. Izinkan akses agar PDF & foto bisa disimpan.',
  },
  microphone: {
    label: 'Mikrofon (Input Suara)',
    purpose: 'Catat transaksi, keterangan item, & catatan kuitansi lewat suara.',
    guidance: 'Izin mikrofon belum diizinkan. Izinkan akses mikrofon agar bisa merekam suara.',
  },
  bluetooth: {
    label: 'Bluetooth (Printer Thermal)',
    purpose: 'Cetak struk belanja & kuitansi langsung ke printer Bluetooth 58mm/80mm.',
    guidance: 'Izin Bluetooth belum diizinkan. Izinkan akses perangkat terdekat untuk mencetak struk.',
  },
}

function normalizeBridgePermissionState(raw: unknown): DevicePermissionState | null {
  if (raw === true) return 'granted'
  if (raw === false) return 'denied'
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase()
    if (clean === 'granted' || clean === 'true' || clean === 'ok') return 'granted'
    if (clean === 'denied' || clean === 'false' || clean === 'blocked') return 'denied'
    if (clean === 'prompt' || clean === 'ask') return 'prompt'
    if (clean.startsWith('{')) {
      const parsed = parseJsonObjectSafe<{ status?: unknown; granted?: unknown }>(clean)
      if (parsed) {
        if (parsed.granted === true) return 'granted'
        if (parsed.granted === false) return 'denied'
        return normalizeBridgePermissionState(parsed.status)
      }
    }
  }
  return null
}

async function queryWebPermission(
  name: 'geolocation' | 'camera' | 'microphone',
): Promise<DevicePermissionState | null> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return null
  }
  try {
    const res = await navigator.permissions.query({ name: name as PermissionName })
    if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
      return res.state
    }
  } catch {
    // Beberapa WebView tidak mendukung permissions.query untuk kamera/mic
  }
  return null
}

function resolveBridgeAllPermissionMap(
  allMap: Record<string, unknown> | null,
  key: DevicePermissionKey,
): DevicePermissionState | null {
  if (!allMap) return null
  const aliasKeys: Record<DevicePermissionKey, string[]> = {
    gps: ['gps', 'location', 'fine_location'],
    camera: ['camera'],
    gallery_storage: ['gallery_storage', 'storage', 'media', 'gallery', 'photos'],
    microphone: ['microphone', 'mic', 'record_audio', 'audio'],
    bluetooth: ['bluetooth', 'bluetooth_connect', 'nearby_devices', 'printer'],
  }
  for (const k of aliasKeys[key]) {
    if (k in allMap) {
      const norm = normalizeBridgePermissionState(allMap[k])
      if (norm) return norm
    }
  }
  return null
}

function awaitNativePermissionCallback(
  key: DevicePermissionKey | 'all',
  timeoutMs = 8000,
): { promise: Promise<DevicePermissionState | null>; cancel: () => void } {
  let done = false
  let timerId = 0
  let prevHandler: ((result: unknown) => void) | undefined
  let resolver: ((st: DevicePermissionState | null) => void) | null = null

  const domListener = (ev: Event) => {
    const customEv = ev as CustomEvent<unknown>
    if (customEv.detail !== undefined) {
      wrappedHandler(customEv.detail)
    }
  }

  const cleanup = () => {
    if (timerId) window.clearTimeout(timerId)
    if (typeof window !== 'undefined') {
      window.removeEventListener('niatra:permission-result', domListener)
      if (window.onNiatraPermissionResult === wrappedHandler) {
        window.onNiatraPermissionResult = prevHandler
      }
    }
  }

  const finish = (st: DevicePermissionState | null) => {
    if (done) return
    done = true
    cleanup()
    resolver?.(st)
  }

  const wrappedHandler = (result: unknown) => {
    try {
      prevHandler?.(result)
    } catch {
      // Abaikan listener sebelumnya
    }
    if (result && typeof result === 'object') {
      const rec = result as Record<string, unknown>
      if (key === 'all') {
        const allNorm = normalizeBridgePermissionState(rec.status ?? rec.granted)
        finish(allNorm ?? 'granted')
        return
      }
      const evtKey = String(rec.permission || rec.key || rec.name || '').trim().toLowerCase()
      const stateVal =
        normalizeBridgePermissionState(rec.status ?? rec.granted ?? result) ?? null
      if (!evtKey || evtKey === key || evtKey.includes(key.replace('_storage', ''))) {
        finish(stateVal)
        return
      }
      const mapped = resolveBridgeAllPermissionMap(rec, key)
      if (mapped) {
        finish(mapped)
      }
      return
    }
    const direct = normalizeBridgePermissionState(result)
    if (direct) finish(direct)
  }

  const promise = new Promise<DevicePermissionState | null>((resolve) => {
    resolver = resolve
    if (typeof window === 'undefined') {
      resolve(null)
      return
    }
    prevHandler = window.onNiatraPermissionResult
    window.onNiatraPermissionResult = wrappedHandler
    window.addEventListener('niatra:permission-result', domListener)
    timerId = window.setTimeout(() => finish(null), timeoutMs)
  })

  return { promise, cancel: cleanup }
}

export async function checkDevicePermission(
  key: DevicePermissionKey,
): Promise<DevicePermissionState> {
  if (typeof window === 'undefined') return 'unsupported'

  try {
    const bridge = window.NiatraBridge
    if (isAndroidHybridApp() && bridge) {
      if (typeof bridge.checkAllPermissions === 'function') {
        const allMap = parseJsonObjectSafe<Record<string, unknown>>(bridge.checkAllPermissions())
        const norm = resolveBridgeAllPermissionMap(allMap, key)
        if (norm) return norm
      }
      if (typeof bridge.checkPermissionStatus === 'function') {
        const norm = normalizeBridgePermissionState(bridge.checkPermissionStatus(key))
        if (norm) return norm
      }
    }
  } catch {
    // Lanjut pengecekan Web API standar
  }

  if (key === 'gps') {
    if (hasAndroidNativeGpsBridge()) return 'prompt'
    if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported'
    return (await queryWebPermission('geolocation')) ?? 'prompt'
  }
  if (key === 'camera') {
    if (hasAndroidBarcodeScanner()) return 'prompt'
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported'
    }
    return (await queryWebPermission('camera')) ?? 'prompt'
  }
  if (key === 'microphone') {
    if (hasAndroidNativeSpeechBridge()) return 'prompt'
    const win = window as unknown as {
      SpeechRecognition?: unknown
      webkitSpeechRecognition?: unknown
    }
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition && !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported'
    }
    return (await queryWebPermission('microphone')) ?? 'prompt'
  }
  if (key === 'bluetooth') {
    if (!isAndroidHybridApp()) return 'unsupported'
    const pInfo = getAndroidPrinterInfo()
    if (pInfo) return pInfo.permissionGranted ? 'granted' : 'prompt'
    return 'prompt'
  }

  if (isAndroidHybridApp() && typeof window.NiatraBridge?.requestPermission === 'function') {
    return 'prompt'
  }
  return 'granted'
}

export async function requestDevicePermission(
  key: DevicePermissionKey,
): Promise<DevicePermissionState> {
  if (typeof window === 'undefined') return 'unsupported'

  let nativeExplicitDenied = false
  try {
    const bridge = window.NiatraBridge
    if (isAndroidHybridApp() && typeof bridge?.requestPermission === 'function') {
      const waiter = awaitNativePermissionCallback(key, 20000)
      const raw = bridge.requestPermission(key)
      // Boolean true berarti launcher izin Android berhasil dijalankan (menunggu callback hasil user)
      if (raw === true) {
        const asyncNorm = await waiter.promise
        if (asyncNorm === 'granted') return 'granted'
        const rechecked = await checkDevicePermission(key)
        if (rechecked === 'granted') return 'granted'
        if (asyncNorm === 'denied') nativeExplicitDenied = true
      } else if (raw === false) {
        waiter.cancel()
        // Jangan langsung menyerah sebelum fallback API Web (getUserMedia/geolocation) dicoba
      } else {
        const immediateNorm = normalizeBridgePermissionState(raw)
        if (immediateNorm === 'granted') {
          waiter.cancel()
          return 'granted'
        }
        if (immediateNorm === 'denied') {
          waiter.cancel()
          nativeExplicitDenied = true
        } else {
          const asyncNorm = await waiter.promise
          if (asyncNorm === 'granted') return 'granted'
          const rechecked = await checkDevicePermission(key)
          if (rechecked === 'granted') return 'granted'
          if (asyncNorm === 'denied') nativeExplicitDenied = true
        }
      }
    }
  } catch {
    // Fallback ke prompt Web/WebView
  }

  if (key === 'gps') {
    if (hasAndroidNativeGpsBridge()) {
      const res = await requestAndroidGpsAddress(8000)
      if (res.success) return 'granted'
      if ((res.message || '').toLowerCase().includes('ditolak')) return 'denied'
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      const webGpsState = await new Promise<DevicePermissionState>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => resolve('granted'),
          (err) => resolve(err.code === 1 ? 'denied' : 'prompt'),
          { enableHighAccuracy: false, timeout: 7000, maximumAge: 60000 },
        )
      })
      if (webGpsState === 'granted' || webGpsState === 'denied') return webGpsState
    }
    return nativeExplicitDenied ? 'denied' : hasAndroidNativeGpsBridge() ? 'prompt' : 'unsupported'
  }

  if (key === 'camera') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return nativeExplicitDenied ? 'denied' : hasAndroidBarcodeScanner() ? 'granted' : 'unsupported'
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      stream.getTracks().forEach((t) => t.stop())
      return 'granted'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        return 'denied'
      }
      return nativeExplicitDenied ? 'denied' : 'prompt'
    }
  }

  if (key === 'microphone') {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
        stream.getTracks().forEach((t) => t.stop())
        return 'granted'
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          return 'denied'
        }
        return nativeExplicitDenied ? 'denied' : 'prompt'
      }
    }
    return nativeExplicitDenied
      ? 'denied'
      : hasAndroidNativeSpeechBridge()
        ? 'prompt'
        : 'unsupported'
  }

  if (key === 'gallery_storage') {
    if (isAndroidHybridApp()) {
      const rechecked = await checkDevicePermission('gallery_storage')
      if (rechecked === 'granted') return 'granted'
      return nativeExplicitDenied ? 'denied' : rechecked
    }
    return 'granted'
  }

  if (key === 'bluetooth') {
    if (!isAndroidHybridApp()) return 'unsupported'
    const info = getAndroidPrinterInfo()
    return info?.permissionGranted ? 'granted' : 'denied'
  }

  return nativeExplicitDenied ? 'denied' : 'granted'
}

export async function ensureDevicePermissionBeforeFeature(
  key: DevicePermissionKey,
): Promise<{ ok: boolean; status: DevicePermissionState; message?: string }> {
  const current = await checkDevicePermission(key)
  if (current === 'granted') {
    return { ok: true, status: 'granted' }
  }
  if (current === 'prompt' || current === 'denied') {
    const requested = await requestDevicePermission(key)
    if (requested === 'denied') {
      return {
        ok: false,
        status: 'denied',
        message: PERMISSION_META[key].guidance,
      }
    }
    return { ok: true, status: requested }
  }
  return { ok: true, status: current }
}

export async function auditAllDevicePermissions(): Promise<DevicePermissionAuditItem[]> {
  const states = await Promise.all(WATERFALL_PERMISSION_ORDER.map((k) => checkDevicePermission(k)))
  return WATERFALL_PERMISSION_ORDER.map((k, idx) => ({
    key: k,
    label: PERMISSION_META[k].label,
    purpose: PERMISSION_META[k].purpose,
    status: states[idx],
    guidance: PERMISSION_META[k].guidance,
  }))
}

export async function runWaterfallDevicePermissions(options?: {
  onlyKeys?: DevicePermissionKey[]
  includeDenied?: boolean
  preferNativeBatch?: boolean
  onStepStart?: (item: DevicePermissionAuditItem, index: number, total: number) => void
  onStepFinish?: (step: WaterfallPermissionStepResult) => void
}): Promise<{ items: DevicePermissionAuditItem[]; results: WaterfallPermissionStepResult[] }> {
  let workingItems = await auditAllDevicePermissions()
  const filterSet = options?.onlyKeys ? new Set(options.onlyKeys) : null
  const includeDenied = Boolean(options?.includeDenied ?? isAndroidHybridApp())

  if (
    options?.preferNativeBatch !== false &&
    isAndroidHybridApp() &&
    typeof window.NiatraBridge?.requestAllPermissions === 'function'
  ) {
    const hasPendingAndroid = workingItems.some(
      (item) =>
        (item.status === 'prompt' || (includeDenied && item.status === 'denied')) &&
        (!filterSet || filterSet.has(item.key)),
    )
    if (hasPendingAndroid) {
      try {
        const batchWaiter = awaitNativePermissionCallback('all', 45000)
        const rawBatch = window.NiatraBridge.requestAllPermissions()
        if (rawBatch === false || rawBatch === 'granted') {
          batchWaiter.cancel()
        } else if (typeof rawBatch === 'string' && rawBatch.trim().startsWith('{')) {
          batchWaiter.cancel()
        } else {
          await batchWaiter.promise
        }
        workingItems = await auditAllDevicePermissions()
      } catch {
        // Lanjut waterfall satu per satu
      }
    }
  }

  const queue = workingItems.filter(
    (item) =>
      (item.status === 'prompt' || (includeDenied && item.status === 'denied')) &&
      (!filterSet || filterSet.has(item.key)),
  )

  const results: WaterfallPermissionStepResult[] = workingItems
    .filter((item) => item.status === 'granted' || item.status === 'unsupported')
    .map((item) => ({
      key: item.key,
      label: item.label,
      previousStatus: item.status,
      nextStatus: item.status,
      skipped: true,
    }))

  for (let i = 0; i < queue.length; i += 1) {
    const item = queue[i]
    options?.onStepStart?.(item, i, queue.length)
    let nextStatus: DevicePermissionState = item.status
    try {
      nextStatus = await requestDevicePermission(item.key)
    } catch {
      nextStatus = 'prompt'
    }
    const stepResult: WaterfallPermissionStepResult = {
      key: item.key,
      label: item.label,
      previousStatus: item.status,
      nextStatus,
      skipped: false,
    }
    results.push(stepResult)
    options?.onStepFinish?.(stepResult)

    if (i < queue.length - 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 180))
    }
  }

  const finalItems = await auditAllDevicePermissions()
  return { items: finalItems, results }
}

export function hasShownInitialPermissionWaterfall(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(INITIAL_WATERFALL_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function markInitialPermissionWaterfallDone(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(INITIAL_WATERFALL_STORAGE_KEY, '1')
  } catch {
    // Abaikan kuota penyimpanan
  }
}

export function openAndroidAppPermissionSettings(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (typeof window.NiatraBridge?.openAppSettings === 'function') {
      return Boolean(window.NiatraBridge.openAppSettings())
    }
  } catch {
    // Abaikan error membuka settings native
  }
  return false
}

export interface ClipboardReadResult {
  ok: boolean
  text: string
  reason?: 'empty' | 'blocked' | 'unsupported'
}

export async function readClipboardTextForPaste(): Promise<ClipboardReadResult> {
  if (typeof window === 'undefined') {
    return { ok: false, text: '', reason: 'unsupported' }
  }

  // 1. Prioritaskan Android Kotlin WebView Bridge jika tersedia
  try {
    const reader =
      window.NiatraBridge?.readClipboardText ?? window.NiatraBridge?.getClipboardText
    if (typeof reader === 'function') {
      const raw = reader()
      if (typeof raw === 'string') {
        const trimmedRaw = raw.trim()
        if (trimmedRaw.startsWith('{')) {
          const parsed = JSON.parse(trimmedRaw) as {
            ok?: boolean
            text?: string
            reason?: string
          }
          const pasted = typeof parsed.text === 'string' ? parsed.text.trim() : ''
          if (parsed.ok && pasted) {
            return { ok: true, text: pasted }
          }
          if (parsed.reason === 'empty') {
            return { ok: false, text: '', reason: 'empty' }
          }
          if (parsed.reason === 'blocked') {
            return { ok: false, text: '', reason: 'blocked' }
          }
        } else if (trimmedRaw) {
          return { ok: true, text: trimmedRaw }
        } else {
          return { ok: false, text: '', reason: 'empty' }
        }
      }
    }
  } catch {
    // Lanjut ke fallback Web Clipboard API
  }

  // 2. Fallback browser Web Clipboard API
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) {
        return { ok: true, text }
      }
      return { ok: false, text: '', reason: 'empty' }
    }
    return { ok: false, text: '', reason: 'unsupported' }
  } catch {
    return { ok: false, text: '', reason: 'blocked' }
  }
}
