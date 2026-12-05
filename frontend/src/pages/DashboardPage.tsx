import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useAuth } from '../stores/authStore'

export function DashboardPage() {
  const { user } = useAuth()

  const tenant = user?.tenant

  return (
    <AppShell
      title={tenant?.name || 'Dashboard Farm'}
      subtitle={`Halo, ${user?.full_name || 'Petani'}`}
    >
      <div className="flex flex-col gap-[10px] lg:gap-5">
        {/* Hero Banner Biru Kolam */}
        <section className="pond-hero rounded-[16px] p-4 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                Dashboard Petani Koi
              </p>
              <h1 className="mt-0.5 text-xl font-extrabold leading-tight lg:text-2xl">
                {tenant?.name || 'Farm Koi'}
              </h1>
              <p className="mt-0.5 text-xs text-[var(--aqua-soft)] lg:text-sm">
                Masuk sebagai {user?.full_name} ({user?.role})
              </p>
            </div>
            {tenant && (
              <span className="pond-chip bg-white/15 px-3 py-1.5 text-xs font-bold text-white lg:text-sm">
                Sewa {tenant.subscription_plan}: sisa {tenant.days_remaining} hari
              </span>
            )}
          </div>
        </section>

        {/* Grid Statistik 2 Kolom Rapat di HP, 4 Kolom di PC */}
        <section aria-label="Ringkasan Farm" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Status Sewa</p>
            <p className="mt-1 text-base font-extrabold text-[var(--blue-pond)] lg:text-lg">
              {tenant?.subscription_status || 'AKTIF'}
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Sisa Masa Sewa</p>
            <p className="pond-price mt-1 text-base lg:text-lg">
              {tenant?.days_remaining ?? 0} Hari
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Kuota Cabang</p>
            <p className="mt-1 text-base font-extrabold text-[var(--blue-navy-text)] lg:text-lg">
              Maks {tenant?.max_branches ?? 1}
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Marketplace Lapis 1</p>
            <p
              className={`mt-1 text-base font-extrabold lg:text-lg ${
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
        <section aria-label="Menu Utama Farm" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
          <Link
            to="/app/koi"
            className="pond-card flex min-h-24 flex-col justify-between p-3.5 transition hover:shadow-[var(--shadow-card-hover)] lg:p-5"
          >
            <span className="pond-chip w-fit bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--blue-pond)]">
              Katalog &amp; Online
            </span>
            <div className="mt-2">
              <p className="text-sm font-extrabold text-[var(--blue-navy-text)] lg:text-base">
                Katalog Koi
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Foto WebP, harga, &amp; tampil online
              </p>
            </div>
          </Link>

          <Link
            to="/app/ponds"
            className="pond-card flex min-h-24 flex-col justify-between p-3.5 transition hover:shadow-[var(--shadow-card-hover)] lg:p-5"
          >
            <span className="pond-chip w-fit bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--blue-pond)]">
              Operasional
            </span>
            <div className="mt-2">
              <p className="text-sm font-extrabold text-[var(--blue-navy-text)] lg:text-base">
                Kolam &amp; Gudang
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Kelola kolam koi &amp; gudang pakan
              </p>
            </div>
          </Link>

          <Link
            to="/app/branches"
            className="pond-card flex min-h-24 flex-col justify-between p-3.5 transition hover:shadow-[var(--shadow-card-hover)] lg:p-5"
          >
            <span className="pond-chip w-fit bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--blue-pond)]">
              Lokasi Farm
            </span>
            <div className="mt-2">
              <p className="text-sm font-extrabold text-[var(--blue-navy-text)] lg:text-base">
                Cabang Farm
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Kuota {tenant?.max_branches ?? 1} cabang
              </p>
            </div>
          </Link>

          <Link
            to="/app/settings"
            className="pond-card flex min-h-24 flex-col justify-between p-3.5 transition hover:shadow-[var(--shadow-card-hover)] lg:p-5"
          >
            <span className="pond-chip w-fit bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--blue-pond)]">
              Privasi Lapis 1
            </span>
            <div className="mt-2">
              <p className="text-sm font-extrabold text-[var(--blue-navy-text)] lg:text-base">
                Pengaturan Toko &amp; Marketplace
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Profil farm &amp; saklar tampil online
              </p>
            </div>
          </Link>
        </section>
      </div>
    </AppShell>
  )
}
