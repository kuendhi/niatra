import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { apiRequest } from '../services/api'
import type { UserProfile } from '../types/niatra'

interface AuthContextValue {
  user: UserProfile | null
  loading: boolean
  refreshUser: () => Promise<UserProfile | null>
  login: (identifier: string, password: string, rememberMe?: boolean) => Promise<UserProfile>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState<boolean>(true)

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const profile = await apiRequest<UserProfile>('/v1/auth/me')
      if (profile.tenant?.public_id) {
        try {
          localStorage.setItem('niatra_active_tenant_id', profile.tenant.public_id)
        } catch {
          // Abaikan batasan storage
        }
      }
      setUser(profile)
      return profile
    } catch {
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshUser()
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
    if (profile.tenant?.public_id) {
      try {
        localStorage.setItem('niatra_active_tenant_id', profile.tenant.public_id)
      } catch {
        // Abaikan batasan storage
      }
    }
    setUser(profile)
    return profile
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiRequest<{ status: string }>('/auth/logout', { method: 'POST' }, false)
    } finally {
      setUser(null)
    }
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, login, logout }}>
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
