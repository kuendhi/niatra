import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../stores/authStore'
import { useAccess } from '../utils/access'

export function DashboardPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon, maxBranches } = useAccess()
  const tenant = user?.tenant

  return (
    <AppShell
      title={tenant?.name || 'Dashboard Farm'}
      subtitle={`Halo, ${user?.full_name || 'Petani'}`}
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* Hero Banner Biru Kolam Ultra-Compact */}
        <section className="pond-hero rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                Dashboard Petani Koi
              </p>
              <h1 className="pond-h1 mt-0.5 truncate text-white">
                {tenant?.name || 'Farm Koi'}
              </h1>
              <p className="pond-meta mt-0.5 text-[var(--aqua-soft)]">
                {user?.full_name} ({user?.custom_role_name || user?.role})
              </p>
            </div>
            {tenant && (
              <span className="pond-chip pond-meta bg-white/15 px-2.5 py-1 font-bold text-white">
                Sewa {tenant.subscription_plan}: {tenant.days_remaining} hari
              </span>
            )}
          </div>
        </section>

        {/* Grid Statistik 2 Kolom Rapat (gap 6px) di HP, 4 Kolom di PC */}
        <section aria-label="Ringkasan Farm" className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Status Sewa</p>
            <p className="pond-h2 mt-0.5 font-extrabold text-[var(--blue-pond)]">
              {tenant?.subscription_status || 'AKTIF'}
            </p>
          </div>
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Sisa Masa Sewa</p>
            <p className="pond-price mt-0.5">{tenant?.days_remaining ?? 0} Hari</p>
          </div>
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Kuota Cabang</p>
            <p className="pond-h2 mt-0.5 font-extrabold text-[var(--blue-navy-text)]">
              Maks {tenant?.max_branches ?? 1}
            </p>
          </div>
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Marketplace Lapis 1</p>
            <p
              className={`pond-h2 mt-0.5 font-extrabold ${
                tenant?.is_public_marketplace
                  ? 'text-[var(--blue-pond)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {tenant?.is_public_marketplace ? 'Publik ON' : 'Privat OFF'}
            </p>
          </div>
        </section>

        {/* Menu Aksi Utama: 2 Kolom Rapat di HP, 4 Kolom di PC */}
        <section aria-label="Menu Utama Farm" className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
          {canAccess('inventory', 'view') && (
            <Link
              to="/app/koi"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Katalog &amp; Online
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Katalog Koi</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Foto WebP &amp; tampil online
                </p>
              </div>
            </Link>
          )}

          {canAccess('ponds', 'view') && hasAddon('pond_management') && (
            <Link
              to="/app/ponds"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Add-On Kolam
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Kolam &amp; Gudang</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Kolam koi &amp; gudang pakan
                </p>
              </div>
            </Link>
          )}

          {canAccess('branches', 'view') && hasAddon('multi_branch') && (
            <Link
              to="/app/branches"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Add-On Cabang
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Cabang Farm</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Kuota {maxBranches} cabang
                </p>
              </div>
            </Link>
          )}

          {canAccess('settings', 'view') && (
            <Link
              to="/app/settings"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Pengaturan Farm
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Pengaturan Farm</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Profil, pajak PKP, RBAC &amp; integrasi
                </p>
              </div>
            </Link>
          )}
        </section>
      </div>
    </AppShell>
  )
}
