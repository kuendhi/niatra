import { Navigate } from 'react-router-dom'
import { CardLoadingSkeleton } from './CardLoadingSkeleton'
import { NiatraLogoLoader } from './NiatraLogoLoader'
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
        <div className="flex w-full max-w-[380px] flex-col gap-3">
          <div className="pond-card flex flex-col items-center gap-2 p-4 text-center">
            <NiatraLogoLoader size="lg" label="Membuka Aplikasi Niatra..." />
            <p className="pond-meta text-[var(--text-muted)]">
              Menyiapkan data aman &amp; sesi pengguna Anda
            </p>
          </div>
          <CardLoadingSkeleton variant="detail" rows={2} label="Memeriksa sesi Anda..." />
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
