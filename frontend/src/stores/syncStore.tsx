import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { refreshCustomerSuggestionsCache } from '../services/customerService'
import { removeSyncedOfflineTaxPayments } from '../services/financeService'
import { removeSyncedOfflinePosReceipts } from '../services/posService'
import { removeSyncedOfflineOpnameSessions } from '../services/stockOpnameService'
import { useAuth } from './authStore'
import {
  getAndroidPendingSyncCount,
  getAndroidSyncQueue,
  isAndroidHybridApp,
  isDeviceOffline,
  notifyAndroidOnlineSessionReady,
  showNiatraToast,
  triggerAndroidManualSync,
  type OfflineSyncQueueItem,
  type SyncStatusEventDetail,
} from '../utils/androidBridge'
import {
  AUTO_SYNC_SETTING_EVENT,
  OUTBOX_ENQUEUED_EVENT,
  flushBrowserOutbox,
  getTenantLocalStorageSummary,
  readAutoSyncAlwaysOn,
  readLastSyncTimestamp,
  resolveCurrentTenantId,
  warmTenantOfflineCache,
  writeAutoSyncAlwaysOn,
  writeLastSyncTimestamp,
  type TenantStorageSummary,
} from '../utils/localOfflineStore'

export interface SyncActionResult {
  ok: boolean
  message: string
}

interface SyncContextValue {
  isHybrid: boolean
  isOnline: boolean
  pendingCount: number
  authRequiredCount: number
  conflictCount: number
  syncedCount: number
  syncing: boolean
  lastError: string | null
  queueItems: OfflineSyncQueueItem[]
  storageSummary: TenantStorageSummary
  autoSyncEnabled: boolean
  lastSyncedAt: number | null
  setAutoSyncEnabled: (enabled: boolean) => void
  syncNow: (options?: { refreshCache?: boolean }) => Promise<SyncActionResult>
  refreshSyncState: () => void
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined)

const AUTO_SYNC_DEBOUNCE_MS = 650
const AUTO_SYNC_COOLDOWN_MS = 12000

export function SyncProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, sessionNeedsReauth } = useAuth()
  const activeTenantId = resolveCurrentTenantId(user?.tenant?.public_id || user?.tenant_id)

  const [isHybrid, setIsHybrid] = useState<boolean>(() => isAndroidHybridApp())
  const [isOnline, setIsOnline] = useState<boolean>(() => !isDeviceOffline())
  const [pendingCount, setPendingCount] = useState<number>(() => getAndroidPendingSyncCount())
  const [authRequiredCount, setAuthRequiredCount] = useState<number>(0)
  const [conflictCount, setConflictCount] = useState<number>(0)
  const [syncedCount, setSyncedCount] = useState<number>(0)
  const [syncing, setSyncing] = useState<boolean>(false)
  const [lastError, setLastError] = useState<string | null>(null)
  const [queueItems, setQueueItems] = useState<OfflineSyncQueueItem[]>(() =>
    getAndroidSyncQueue(),
  )
  const [storageSummary, setStorageSummary] = useState<TenantStorageSummary>(() =>
    getTenantLocalStorageSummary(),
  )
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() =>
    readAutoSyncAlwaysOn(activeTenantId),
  )
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() =>
    readLastSyncTimestamp(activeTenantId),
  )

  const userRef = useRef(user)
  const authLoadingRef = useRef(authLoading)
  const sessionNeedsReauthRef = useRef(sessionNeedsReauth)
  const autoSyncEnabledRef = useRef(autoSyncEnabled)
  const activeTenantIdRef = useRef(activeTenantId)
  const syncInFlightRef = useRef(false)
  const debounceTimerRef = useRef<number | null>(null)
  const lastAutoAttemptAtRef = useRef<number>(0)
  const wasOfflineRef = useRef<boolean>(isDeviceOffline())

  userRef.current = user
  authLoadingRef.current = authLoading
  sessionNeedsReauthRef.current = sessionNeedsReauth
  autoSyncEnabledRef.current = autoSyncEnabled
  activeTenantIdRef.current = activeTenantId

  const refreshSyncState = useCallback(() => {
    const hybrid = isAndroidHybridApp()
    const offline = isDeviceOffline()
    setIsHybrid(hybrid)
    setIsOnline(!offline)

    const tenantKey = activeTenantIdRef.current
    const items = getAndroidSyncQueue()
    setQueueItems(items)
    const unsyncedItems = items.filter((i) => i.status !== 'SYNCED')
    const countFromBridge = getAndroidPendingSyncCount()
    setPendingCount(countFromBridge > 0 ? countFromBridge : unsyncedItems.length)
    setAuthRequiredCount(items.filter((i) => i.status === 'AUTH_REQUIRED').length)
    setConflictCount(items.filter((i) => i.status === 'CONFLICT').length)
    setSyncedCount(items.filter((i) => i.status === 'SYNCED').length)
    setStorageSummary(getTenantLocalStorageSummary(tenantKey))
    setAutoSyncEnabledState(readAutoSyncAlwaysOn(tenantKey))
    setLastSyncedAt(readLastSyncTimestamp(tenantKey))
  }, [])

  useEffect(() => {
    setAutoSyncEnabledState(readAutoSyncAlwaysOn(activeTenantId))
    setLastSyncedAt(readLastSyncTimestamp(activeTenantId))
    refreshSyncState()
  }, [activeTenantId, refreshSyncState])

  const executeSync = useCallback(
    async ({
      manual,
      refreshCache,
    }: {
      manual: boolean
      refreshCache: boolean
    }): Promise<SyncActionResult> => {
      if (syncInFlightRef.current) {
        return {
          ok: false,
          message: 'Sinkronisasi sedang berjalan. Tunggu sebentar hingga selesai.',
        }
      }
      if (isDeviceOffline()) {
        return {
          ok: false,
          message:
            'Sinyal internet masih putus. Data tetap aman tersimpan lokal dan akan dikirim otomatis saat online.',
        }
      }
      const currentUser = userRef.current
      if (authLoadingRef.current || !currentUser || sessionNeedsReauthRef.current) {
        return {
          ok: false,
          message:
            'Sesi login belum siap atau perlu masuk ulang terlebih dahulu agar data aman terkirim.',
        }
      }

      const tenantKey = activeTenantIdRef.current
      syncInFlightRef.current = true
      setSyncing(true)
      if (!manual) {
        lastAutoAttemptAtRef.current = Date.now()
      }

      try {
        if (isAndroidHybridApp()) {
          notifyAndroidOnlineSessionReady()
          const triggered = triggerAndroidManualSync()
          if (refreshCache) {
            await warmTenantOfflineCache(currentUser)
          }
          const nowMs = Date.now()
          writeLastSyncTimestamp(nowMs, tenantKey)
          setLastSyncedAt(nowMs)
          return triggered
            ? { ok: true, message: 'Sinkronisasi antrean & data lokal sedang diproses.' }
            : { ok: false, message: 'Gagal memicu sinkronisasi antrean Android.' }
        }

        const flushRes = await flushBrowserOutbox(tenantKey)
        if (flushRes.authRequired) {
          setLastError(flushRes.lastError || 'Sesi login perlu diperbarui.')
          return {
            ok: false,
            message: 'Sesi login berakhir. Masuk ulang agar antrean lokal terkirim.',
          }
        }
        if (refreshCache) {
          await warmTenantOfflineCache(currentUser)
        }
        if (flushRes.failedCount > 0 && flushRes.lastError) {
          setLastError(flushRes.lastError)
          return { ok: false, message: flushRes.lastError }
        }

        const nowMs = Date.now()
        writeLastSyncTimestamp(nowMs, tenantKey)
        setLastSyncedAt(nowMs)
        setLastError(null)

        if (flushRes.syncedCount > 0) {
          return {
            ok: true,
            message: `${flushRes.syncedCount} transaksi berhasil dikirim & data lokal diperbarui.`,
          }
        }
        return {
          ok: true,
          message: 'Semua data lokal & transaksi sudah tersinkronisasi dengan server.',
        }
      } finally {
        syncInFlightRef.current = false
        setSyncing(false)
        refreshSyncState()
      }
    },
    [refreshSyncState],
  )

  const scheduleSafeAutoSync = useCallback(
    (reason: 'network' | 'enqueued' | 'session' | 'toggle' | 'focus') => {
      if (!autoSyncEnabledRef.current) return
      if (isDeviceOffline()) return
      if (authLoadingRef.current || !userRef.current || sessionNeedsReauthRef.current) return
      if (syncInFlightRef.current) return

      const pendingNow = getAndroidPendingSyncCount()
      if (reason === 'focus' && pendingNow === 0) return
      if (reason === 'session' && pendingNow === 0) return

      const elapsedSinceLast = Date.now() - lastAutoAttemptAtRef.current
      if (
        reason !== 'toggle' &&
        elapsedSinceLast > 0 &&
        elapsedSinceLast < AUTO_SYNC_COOLDOWN_MS
      ) {
        return
      }

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null
        if (!autoSyncEnabledRef.current || isDeviceOffline() || syncInFlightRef.current) {
          return
        }
        void executeSync({
          manual: false,
          refreshCache: reason === 'network',
        })
      }, AUTO_SYNC_DEBOUNCE_MS)
    },
    [executeSync],
  )

  const setAutoSyncEnabled = useCallback(
    (enabled: boolean) => {
      writeAutoSyncAlwaysOn(enabled, activeTenantIdRef.current)
      setAutoSyncEnabledState(enabled)
      if (enabled) {
        scheduleSafeAutoSync('toggle')
      } else if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
    },
    [scheduleSafeAutoSync],
  )

  const syncNow = useCallback(
    async (options?: { refreshCache?: boolean }): Promise<SyncActionResult> => {
      return executeSync({
        manual: true,
        refreshCache: options?.refreshCache ?? true,
      })
    },
    [executeSync],
  )

  useEffect(() => {
    if (!authLoading && user && !sessionNeedsReauth && autoSyncEnabled) {
      scheduleSafeAutoSync('session')
    }
  }, [authLoading, autoSyncEnabled, scheduleSafeAutoSync, sessionNeedsReauth, user])

  useEffect(() => {
    refreshSyncState()

    const handleNetworkChange = (ev: Event) => {
      const custom = ev as CustomEvent<{ online?: boolean }>
      const nextOnline =
        typeof custom.detail?.online === 'boolean' ? custom.detail.online : !isDeviceOffline()
      setIsOnline(nextOnline)
      if (nextOnline) {
        const cameBackOnline = wasOfflineRef.current
        wasOfflineRef.current = false
        if (cameBackOnline || getAndroidPendingSyncCount() > 0) {
          scheduleSafeAutoSync('network')
        }
      } else {
        wasOfflineRef.current = true
      }
      refreshSyncState()
    }

    const handleSyncStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      setIsHybrid(isAndroidHybridApp())
      if (detail) {
        if (typeof detail.pending_count === 'number') {
          setPendingCount(detail.pending_count)
        }
        if (typeof detail.auth_required_count === 'number') {
          setAuthRequiredCount(detail.auth_required_count)
        } else if (typeof detail.auth_required === 'boolean') {
          setAuthRequiredCount(detail.auth_required ? 1 : 0)
        }
        if (typeof detail.conflict_count === 'number') {
          setConflictCount(detail.conflict_count)
        }
        if (typeof detail.synced_count === 'number') {
          setSyncedCount(detail.synced_count)
        }
        setSyncing(Boolean(detail.syncing) || syncInFlightRef.current)
        setLastError(detail.last_error ?? null)

        const syncedIds = Array.isArray(detail.synced_ids) ? detail.synced_ids : []
        if (syncedIds.length > 0) {
          const nowMs = Date.now()
          writeLastSyncTimestamp(nowMs, activeTenantIdRef.current)
          setLastSyncedAt(nowMs)
          removeSyncedOfflinePosReceipts(syncedIds)
          removeSyncedOfflineTaxPayments(syncedIds)
          removeSyncedOfflineOpnameSessions(syncedIds)
          void refreshCustomerSuggestionsCache()
          showNiatraToast(
            `${syncedIds.length} transaksi offline berhasil disinkronkan ke server.`,
            'info',
          )
        }
      }
      setQueueItems(getAndroidSyncQueue())
      setStorageSummary(getTenantLocalStorageSummary(activeTenantIdRef.current))
    }

    const handleBrowserOnline = () => {
      const nextOnline = !isDeviceOffline()
      setIsOnline(nextOnline)
      if (nextOnline) {
        wasOfflineRef.current = false
        scheduleSafeAutoSync('network')
      }
      refreshSyncState()
    }

    const handleBrowserOffline = () => {
      wasOfflineRef.current = true
      setIsOnline(false)
      refreshSyncState()
    }

    const handleOutboxEnqueued = () => {
      refreshSyncState()
      scheduleSafeAutoSync('enqueued')
    }

    const handleSettingChanged = () => {
      setAutoSyncEnabledState(readAutoSyncAlwaysOn(activeTenantIdRef.current))
    }

    const handleFocus = () => {
      refreshSyncState()
      scheduleSafeAutoSync('focus')
    }

    window.addEventListener('niatra-network-change', handleNetworkChange)
    window.addEventListener('niatra-sync-status', handleSyncStatus)
    window.addEventListener(OUTBOX_ENQUEUED_EVENT, handleOutboxEnqueued)
    window.addEventListener(AUTO_SYNC_SETTING_EVENT, handleSettingChanged)
    window.addEventListener('online', handleBrowserOnline)
    window.addEventListener('offline', handleBrowserOffline)
    window.addEventListener('focus', handleFocus)

    const timer = window.setInterval(refreshSyncState, 2000)

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      window.removeEventListener('niatra-network-change', handleNetworkChange)
      window.removeEventListener('niatra-sync-status', handleSyncStatus)
      window.removeEventListener(OUTBOX_ENQUEUED_EVENT, handleOutboxEnqueued)
      window.removeEventListener(AUTO_SYNC_SETTING_EVENT, handleSettingChanged)
      window.removeEventListener('online', handleBrowserOnline)
      window.removeEventListener('offline', handleBrowserOffline)
      window.removeEventListener('focus', handleFocus)
      window.clearInterval(timer)
    }
  }, [refreshSyncState, scheduleSafeAutoSync])

  return (
    <SyncContext.Provider
      value={{
        isHybrid,
        isOnline,
        pendingCount,
        authRequiredCount,
        conflictCount,
        syncedCount,
        syncing,
        lastError,
        queueItems,
        storageSummary,
        autoSyncEnabled,
        lastSyncedAt,
        setAutoSyncEnabled,
        syncNow,
        refreshSyncState,
      }}
    >
      {children}
    </SyncContext.Provider>
  )
}

export function useSyncStatus(): SyncContextValue {
  const ctx = useContext(SyncContext)
  if (!ctx) {
    throw new Error('useSyncStatus harus digunakan di dalam SyncProvider')
  }
  return ctx
}
