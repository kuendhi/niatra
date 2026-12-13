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
  canUseAndroidBiometric,
  clearAndroidOfflineSessionOnLogout,
  getAndroidBiometricDeviceId,
  isDeviceOffline,
  isNetworkDisconnectError,
  notifyAndroidOnlineSessionReady,
  saveAndroidBiometricBinding,
  syncAndroidBiometricPolicy,
  updateAndroidOfflineSessionSnapshot,
} from '../utils/androidBridge'
import { readFingerprintLoginEnabled } from '../utils/fingerprintPreference'
import { warmTenantOfflineCache } from '../utils/localOfflineStore'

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
    const tid = profile.tenant?.public_id || profile.tenant_id || (profile.role === 'superadmin' ? 'superadmin' : 'default')
    localStorage.setItem('niatra_active_tenant_id', tid)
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
  isOfflineSession: boolean
  sessionNeedsReauth: boolean
  refreshUser: (silent?: boolean) => Promise<UserProfile | null>
  login: (identifier: string, pin: string, rememberMe?: boolean) => Promise<UserProfile>
  biometricLogin: (
    identifier: string,
    deviceId: string,
    biometricToken: string,
    rememberMe?: boolean,
  ) => Promise<UserProfile>
  restoreOfflineSession: (session: unknown) => UserProfile | null
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [isOfflineSession, setIsOfflineSession] = useState<boolean>(false)
  const [sessionNeedsReauth, setSessionNeedsReauth] = useState<boolean>(false)
  const isOfflineSessionRef = useRef<boolean>(false)
  const refreshingRef = useRef<boolean>(false)

  const updateOfflineSession = useCallback((next: boolean) => {
    isOfflineSessionRef.current = next
    setIsOfflineSession(next)
  }, [])

  const refreshUser = useCallback(async (silent = false): Promise<UserProfile | null> => {
    if (silent && refreshingRef.current) {
      return null
    }
    refreshingRef.current = true
    try {
      if (isDeviceOffline()) {
        const cachedUser = readOfflineSessionSnapshotUser()
        if (cachedUser) {
          setIsOfflineSession(true)
          setUser(cachedUser)
          return cachedUser
        }
        setIsOfflineSession(false)
        setUser(null)
        return null
      }

      const profile = await apiRequest<UserProfile>('/v1/auth/me')
      persistNonSensitiveSessionSnapshot(profile, true)
      updateOfflineSession(false)
      setSessionNeedsReauth(false)
      setUser(profile)
      notifyAndroidOnlineSessionReady()
      void warmTenantOfflineCache(profile, { deferUntilIdle: true })
      void syncBiometricDeviceBinding(profile)
      return profile
    } catch (err) {
      if (!(err instanceof ApiError) && (isDeviceOffline() || isNetworkDisconnectError(err))) {
        const cachedUser = readOfflineSessionSnapshotUser()
        if (cachedUser) {
          updateOfflineSession(true)
          setUser(cachedUser)
          return cachedUser
        }
      }
      if (err instanceof ApiError && err.status === 401) {
        if (silent && isOfflineSessionRef.current) {
          const cachedUser = readOfflineSessionSnapshotUser()
          if (cachedUser) {
            setSessionNeedsReauth(true)
            updateOfflineSession(true)
            setUser(cachedUser)
            return cachedUser
          }
        }
        clearOfflineSessionSnapshot()
        setSessionNeedsReauth(false)
      }
      updateOfflineSession(false)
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

  const syncBiometricDeviceBinding = useCallback(
    async (profile: UserProfile, explicitIdentifier?: string) => {
      const targetIdent = (explicitIdentifier || profile.identifier || profile.email || profile.phone || '').trim()
      if (!targetIdent || !canUseAndroidBiometric()) return
      const localPrefEnabled = readFingerprintLoginEnabled(
        [targetIdent, profile.identifier, profile.email, profile.phone],
        Boolean(profile.biometric_login_enabled),
      )
      const policyEnabled = Boolean(profile.biometric_login_enabled) && localPrefEnabled
      syncAndroidBiometricPolicy(targetIdent, policyEnabled)
      if (!policyEnabled) return

      const deviceId = getAndroidBiometricDeviceId()
      if (!deviceId) return
      try {
        const reg = await apiRequest<{
          biometric_login_enabled: boolean
          biometric_token: string
          device_id: string
        }>(
          '/v1/auth/biometric/register',
          {
            method: 'POST',
            body: JSON.stringify({
              device_id: deviceId,
              device_label: 'Niatra Android',
            }),
          },
          false,
        )
        if (reg.biometric_login_enabled && reg.biometric_token) {
          saveAndroidBiometricBinding(targetIdent, reg.biometric_token, true)
        }
      } catch {
        // Non-blocking bila perangkat belum sinkron
      }
    },
    [],
  )

  const login = useCallback(async (identifier: string, pin: string, rememberMe = false) => {
    const profile = await apiRequest<UserProfile>(
      '/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, pin, remember_me: Boolean(rememberMe) }),
      },
      false,
    )
    persistNonSensitiveSessionSnapshot(profile, false)
    updateOfflineSession(false)
    setSessionNeedsReauth(false)
    setUser(profile)
    notifyAndroidOnlineSessionReady()
    void warmTenantOfflineCache(profile, { deferUntilIdle: true })
    void syncBiometricDeviceBinding(profile, identifier)
    return profile
  }, [syncBiometricDeviceBinding, updateOfflineSession])

  const biometricLogin = useCallback(
    async (
      identifier: string,
      deviceId: string,
      biometricToken: string,
      rememberMe = true,
    ) => {
      const profile = await apiRequest<UserProfile>(
        '/v1/auth/biometric-login',
        {
          method: 'POST',
          body: JSON.stringify({
            identifier,
            device_id: deviceId,
            biometric_token: biometricToken,
            remember_me: Boolean(rememberMe),
          }),
        },
        false,
      )
      persistNonSensitiveSessionSnapshot(profile, false)
      updateOfflineSession(false)
      setSessionNeedsReauth(false)
      setUser(profile)
      notifyAndroidOnlineSessionReady()
      void warmTenantOfflineCache(profile, { deferUntilIdle: true })
      void syncBiometricDeviceBinding(profile, identifier)
      return profile
    },
    [syncBiometricDeviceBinding, updateOfflineSession],
  )

  const restoreOfflineSession = useCallback((session: unknown): UserProfile | null => {
    const restored = extractUserProfileFromSession(session)
    if (!restored) {
      return null
    }
    persistNonSensitiveSessionSnapshot(restored, false)
    updateOfflineSession(true)
    setSessionNeedsReauth(false)
    setUser(restored)
    setLoading(false)
    return restored
  }, [updateOfflineSession])

  const logout = useCallback(async () => {
    try {
      await apiRequest<{ status: string }>('/auth/logout', { method: 'POST' }, false)
    } catch {
      // Tetap lanjutkan pembersihan sesi lokal meski jaringan offline
    } finally {
      clearOfflineSessionSnapshot()
      clearAndroidOfflineSessionOnLogout()
      updateOfflineSession(false)
      setSessionNeedsReauth(false)
      setUser(null)
    }
  }, [updateOfflineSession])

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isOfflineSession,
        sessionNeedsReauth,
        refreshUser,
        login,
        biometricLogin,
        restoreOfflineSession,
        logout,
      }}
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
