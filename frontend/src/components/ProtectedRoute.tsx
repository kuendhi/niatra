import { Navigate } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import type { UserRole } from '../types/niatra'
import type { ReactNode } from 'react'

interface ProtectedRouteProps {
  allowedRoles: UserRole[]
  children: ReactNode
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--blue-water-bg)] p-4">
        <div className="pond-card px-5 py-4 text-base font-semibold text-[var(--blue-navy-text)]">
          Memeriksa sesi Anda...
        </div>
      </main>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (!allowedRoles.includes(user.role)) {
    const target = user.role === 'superadmin' ? '/superadmin' : '/app'
    return <Navigate to={target} replace />
  }

  return <>{children}</>
}
