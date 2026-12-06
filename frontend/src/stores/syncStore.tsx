import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { refreshCustomerSuggestionsCache } from '../services/customerService'
import { removeSyncedOfflineTaxPayments } from '../services/financeService'
import { removeSyncedOfflinePosReceipts } from '../services/posService'
import { removeSyncedOfflineOpnameSessions } from '../services/stockOpnameService'
import {
  getAndroidPendingSyncCount,
  getAndroidSyncQueue,
  isAndroidHybridApp,
  isDeviceOffline,
  showNiatraToast,
  type OfflineSyncQueueItem,
  type SyncStatusEventDetail,
} from '../utils/androidBridge'
import {
  flushBrowserOutbox,
  getTenantLocalStorageSummary,
  type TenantStorageSummary,
} from '../utils/localOfflineStore'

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
  refreshSyncState: () => void
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined)

export function SyncProvider({ children }: { children: ReactNode }) {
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

  const refreshSyncState = useCallback(() => {
    const hybrid = isAndroidHybridApp()
    setIsHybrid(hybrid)
    setIsOnline(!isDeviceOffline())

    const items = getAndroidSyncQueue()
    setQueueItems(items)
    const unsyncedItems = items.filter((i) => i.status !== 'SYNCED')
    const countFromBridge = getAndroidPendingSyncCount()
    setPendingCount(countFromBridge > 0 ? countFromBridge : unsyncedItems.length)
    setAuthRequiredCount(items.filter((i) => i.status === 'AUTH_REQUIRED').length)
    setConflictCount(items.filter((i) => i.status === 'CONFLICT').length)
    setSyncedCount(items.filter((i) => i.status === 'SYNCED').length)
    setStorageSummary(getTenantLocalStorageSummary())
  }, [])

  useEffect(() => {
    refreshSyncState()

    const handleNetworkChange = (ev: Event) => {
      const custom = ev as CustomEvent<{ online?: boolean }>
      const nextOnline =
        typeof custom.detail?.online === 'boolean' ? custom.detail.online : !isDeviceOffline()
      setIsOnline(nextOnline)
      if (nextOnline && !isAndroidHybridApp()) {
        void flushBrowserOutbox()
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
        setSyncing(Boolean(detail.syncing))
        setLastError(detail.last_error ?? null)

        const syncedIds = Array.isArray(detail.synced_ids) ? detail.synced_ids : []
        if (syncedIds.length > 0) {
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
      setStorageSummary(getTenantLocalStorageSummary())
    }

    const handleBrowserOnline = () => {
      const nextOnline = !isDeviceOffline()
      setIsOnline(nextOnline)
      if (nextOnline && !isAndroidHybridApp()) {
        void flushBrowserOutbox()
      }
      refreshSyncState()
    }

    const handleBrowserOffline = () => {
      setIsOnline(false)
      refreshSyncState()
    }

    window.addEventListener('niatra-network-change', handleNetworkChange)
    window.addEventListener('niatra-sync-status', handleSyncStatus)
    window.addEventListener('online', handleBrowserOnline)
    window.addEventListener('offline', handleBrowserOffline)
    window.addEventListener('focus', refreshSyncState)

    const timer = window.setInterval(refreshSyncState, 2000)

    return () => {
      window.removeEventListener('niatra-network-change', handleNetworkChange)
      window.removeEventListener('niatra-sync-status', handleSyncStatus)
      window.removeEventListener('online', handleBrowserOnline)
      window.removeEventListener('offline', handleBrowserOffline)
      window.removeEventListener('focus', refreshSyncState)
      window.clearInterval(timer)
    }
  }, [refreshSyncState])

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
