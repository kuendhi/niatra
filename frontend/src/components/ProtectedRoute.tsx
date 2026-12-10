import { Link, Navigate } from 'react-router-dom'
import { AccessGuardNotice } from './AccessGuardNotice'
import { AppShell } from './AppShell'
import { CardLoadingSkeleton } from './CardLoadingSkeleton'
import { NiatraLogoLoader } from './NiatraLogoLoader'
import { useAuth } from '../stores/authStore'
import type { UserRole } from '../types/niatra'
import { checkHasAddon } from '../utils/access'
import type { ReactNode } from 'react'

interface ProtectedRouteProps {
  allowedRoles: UserRole[]
  requiredAddon?: string
  addonGuardShellTitle?: string
  addonGuardTitle?: string
  addonGuardMessage?: string
  addonFallbackTo?: string
  addonFallbackLabel?: string
  children: ReactNode
}

export function ProtectedRoute({
  allowedRoles,
  requiredAddon,
  addonGuardShellTitle = 'Akses Fitur',
  addonGuardTitle = 'Fitur Belum Aktif di Paket Ini',
  addonGuardMessage = 'Fitur ini membutuhkan Add-On atau paket langganan yang aktif.',
  addonFallbackTo,
  addonFallbackLabel,
  children,
}: ProtectedRouteProps) {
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

  if (requiredAddon && !checkHasAddon(user, requiredAddon)) {
    return (
      <AppShell title={addonGuardShellTitle}>
        <div className="flex flex-col gap-3">
          <AccessGuardNotice
            badgeText="Add-On Diperlukan"
            title={addonGuardTitle}
            message={addonGuardMessage}
          />
          <div className="flex flex-wrap gap-2">
            {addonFallbackTo && addonFallbackLabel && (
              <Link
                to={addonFallbackTo}
                className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-[13px] font-bold"
              >
                {addonFallbackLabel}
              </Link>
            )}
            <Link
              to="/app/settings/addons"
              className="pond-btn-secondary inline-flex min-h-[44px] items-center justify-center px-4 text-[13px] font-bold"
            >
              Lihat Add-On &amp; Paket
            </Link>
          </div>
        </div>
      </AppShell>
    )
  }

  return <>{children}</>
}
