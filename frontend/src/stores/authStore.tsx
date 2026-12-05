import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ApiError, apiRequest } from '../services/api'
import type { UserProfile } from '../types/niatra'
import {
  clearAndroidOfflineSessionOnLogout,
  isDeviceOffline,
  isNetworkDisconnectError,
  updateAndroidOfflineSessionSnapshot,
} from '../utils/androidBridge'

export const OFFLINE_SESSION_SNAPSHOT_KEY = 'niatra_offline_session_snapshot'

export interface OfflineSessionSnapshot {
  user: UserProfile
  permissions: UserProfile['effective_permissions']
  addons: string[]
  tenant: UserProfile['tenant']
  cached_at: string
}

export function buildOfflineSessionSnapshot(profile: UserProfile): OfflineSessionSnapshot {
  return {
    user: profile,
    permissions: profile.effective_permissions ?? {},
    addons: profile.active_addons ?? [],
    tenant: profile.tenant ?? null,
    cached_at: new Date().toISOString(),
  }
}

function extractUserProfileFromSession(rawSession: unknown): UserProfile | null {
  if (!rawSession || typeof rawSession !== 'object') return null
  const rec = rawSession as Record<string, unknown>
  const candidate =
    rec.user && typeof rec.user === 'object' ? (rec.user as Record<string, unknown>) : rec
  if (typeof candidate.public_id !== 'string' || typeof candidate.role !== 'string') {
    return null
  }
  const profile: UserProfile = { ...(candidate as unknown as UserProfile) }
  if (!profile.effective_permissions && rec.permissions && typeof rec.permissions === 'object') {
    profile.effective_permissions = rec.permissions as UserProfile['effective_permissions']
  }
  if (!profile.active_addons && Array.isArray(rec.addons)) {
    profile.active_addons = rec.addons as string[]
  }
  if (!profile.tenant && rec.tenant && typeof rec.tenant === 'object') {
    profile.tenant = rec.tenant as UserProfile['tenant']
  }
  return profile
}

function persistNonSensitiveSessionSnapshot(
  profile: UserProfile,
  syncAndroidBridge = true,
): OfflineSessionSnapshot {
  const snapshot = buildOfflineSessionSnapshot(profile)
  const serialized = JSON.stringify(snapshot)
  try {
    localStorage.setItem(OFFLINE_SESSION_SNAPSHOT_KEY, serialized)
    if (profile.tenant?.public_id) {
      localStorage.setItem('niatra_active_tenant_id', profile.tenant.public_id)
    }
  } catch {
    // Abaikan batasan storage
  }
  if (syncAndroidBridge) {
    updateAndroidOfflineSessionSnapshot(serialized)
  }
  return snapshot
}

function readOfflineSessionSnapshotUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(OFFLINE_SESSION_SNAPSHOT_KEY)
    if (!raw) return null
    return extractUserProfileFromSession(JSON.parse(raw))
  } catch {
    return null
  }
}

function clearOfflineSessionSnapshot(): void {
  try {
    localStorage.removeItem(OFFLINE_SESSION_SNAPSHOT_KEY)
  } catch {
    // Abaikan batasan storage
  }
}

interface AuthContextValue {
  user: UserProfile | null
  loading: boolean
  refreshUser: (silent?: boolean) => Promise<UserProfile | null>
  login: (identifier: string, password: string, rememberMe?: boolean) => Promise<UserProfile>
  restoreOfflineSession: (session: unknown) => UserProfile | null
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const refreshingRef = useRef<boolean>(false)

  const refreshUser = useCallback(async (silent = false): Promise<UserProfile | null> => {
    if (silent && refreshingRef.current) {
      return null
    }
    refreshingRef.current = true
    try {
      if (isDeviceOffline()) {
        const cachedUser = readOfflineSessionSnapshotUser()
        if (cachedUser) {
          setUser(cachedUser)
          return cachedUser
        }
        setUser(null)
        return null
      }

      const profile = await apiRequest<UserProfile>('/v1/auth/me')
      persistNonSensitiveSessionSnapshot(profile, true)
      setUser(profile)
      return profile
    } catch (err) {
      if (!(err instanceof ApiError) && (isDeviceOffline() || isNetworkDisconnectError(err))) {
        const cachedUser = readOfflineSessionSnapshotUser()
        if (cachedUser) {
          setUser(cachedUser)
          return cachedUser
        }
      }
      if (err instanceof ApiError && err.status === 401) {
        clearOfflineSessionSnapshot()
      }
      setUser(null)
      return null
    } finally {
      refreshingRef.current = false
      if (!silent) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void refreshUser(false)
  }, [refreshUser])

  useEffect(() => {
    const handleBackOnline = () => {
      if (!isDeviceOffline()) {
        void refreshUser(true)
      }
    }

    const handleNetworkChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online === true || (detail?.online === undefined && !isDeviceOffline())) {
        void refreshUser(true)
      }
    }

    window.addEventListener('online', handleBackOnline)
    window.addEventListener('niatra-network-change', handleNetworkChange)
    return () => {
      window.removeEventListener('online', handleBackOnline)
      window.removeEventListener('niatra-network-change', handleNetworkChange)
    }
  }, [refreshUser])

  const login = useCallback(async (identifier: string, password: string, rememberMe = false) => {
    const profile = await apiRequest<UserProfile>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, password, remember_me: Boolean(rememberMe) }),
      },
      false,
    )
    persistNonSensitiveSessionSnapshot(profile, false)
    setUser(profile)
    return profile
  }, [])

  const restoreOfflineSession = useCallback((session: unknown): UserProfile | null => {
    const restored = extractUserProfileFromSession(session)
    if (!restored) {
      return null
    }
    persistNonSensitiveSessionSnapshot(restored, false)
    setUser(restored)
    setLoading(false)
    return restored
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiRequest<{ status: string }>('/auth/logout', { method: 'POST' }, false)
    } catch {
      // Tetap lanjutkan pembersihan sesi lokal meski jaringan offline
    } finally {
      clearOfflineSessionSnapshot()
      clearAndroidOfflineSessionOnLogout()
      setUser(null)
    }
  }, [])

  return (
    <AuthContext.Provider
      value={{ user, loading, refreshUser, login, restoreOfflineSession, logout }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider')
  }
  return ctx
}
