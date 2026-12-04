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
      <main className="flex min-h-dvh items-center justify-center bg-stone-50 p-6">
        <p className="text-base font-semibold text-stone-700">Memeriksa sesi Anda...</p>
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
