import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  getAndroidPendingSyncCount,
  getAndroidSyncQueue,
  isAndroidHybridApp,
  isDeviceOffline,
  showNiatraToast,
  type OfflineSyncQueueItem,
  type SyncStatusEventDetail,
} from '../utils/androidBridge'

interface SyncContextValue {
  isHybrid: boolean
  isOnline: boolean
  pendingCount: number
  authRequiredCount: number
  syncing: boolean
  lastError: string | null
  queueItems: OfflineSyncQueueItem[]
  refreshSyncState: () => void
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined)

export function SyncProvider({ children }: { children: ReactNode }) {
  const [isHybrid, setIsHybrid] = useState<boolean>(() => isAndroidHybridApp())
  const [isOnline, setIsOnline] = useState<boolean>(() => !isDeviceOffline())
  const [pendingCount, setPendingCount] = useState<number>(() => getAndroidPendingSyncCount())
  const [authRequiredCount, setAuthRequiredCount] = useState<number>(0)
  const [syncing, setSyncing] = useState<boolean>(false)
  const [lastError, setLastError] = useState<string | null>(null)
  const [queueItems, setQueueItems] = useState<OfflineSyncQueueItem[]>(() =>
    getAndroidSyncQueue(),
  )

  const refreshSyncState = useCallback(() => {
    const hybrid = isAndroidHybridApp()
    setIsHybrid(hybrid)
    setIsOnline(!isDeviceOffline())
    if (hybrid) {
      const items = getAndroidSyncQueue()
      setQueueItems(items)
      const countFromBridge = getAndroidPendingSyncCount()
      setPendingCount(countFromBridge > 0 ? countFromBridge : items.length)
      setAuthRequiredCount(items.filter((i) => i.status === 'AUTH_REQUIRED').length)
    } else {
      setQueueItems([])
      setPendingCount(0)
      setAuthRequiredCount(0)
    }
  }, [])

  useEffect(() => {
    refreshSyncState()

    const handleNetworkChange = (ev: Event) => {
      const custom = ev as CustomEvent<{ online?: boolean }>
      if (typeof custom.detail?.online === 'boolean') {
        setIsOnline(custom.detail.online)
      } else {
        setIsOnline(!isDeviceOffline())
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
        setSyncing(Boolean(detail.syncing))
        setLastError(detail.last_error ?? null)

        const syncedIds = Array.isArray(detail.synced_ids) ? detail.synced_ids : []
        if (syncedIds.length > 0) {
          showNiatraToast(
            `${syncedIds.length} transaksi offline berhasil disinkronkan ke server.`,
            'info',
          )
        }
      }
      setQueueItems(getAndroidSyncQueue())
    }

    const handleBrowserOnline = () => {
      setIsOnline(!isDeviceOffline())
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

    const timer = window.setInterval(refreshSyncState, 1500)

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
        syncing,
        lastError,
        queueItems,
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
