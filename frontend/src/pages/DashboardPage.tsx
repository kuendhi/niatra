import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../stores/authStore'

export function DashboardPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="min-h-dvh bg-stone-50 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        <header className="rounded-3xl bg-teal-700 p-6 text-white shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-100">
            Dashboard Petani Koi
          </p>
          <h1 className="mt-1 text-2xl font-bold leading-tight">
            {user?.tenant?.name || 'Farm Koi'}
          </h1>
          <p className="mt-1 text-sm text-teal-50">
            Halo, {user?.full_name} ({user?.role})
          </p>
          {user?.tenant && (
            <div className="mt-4 inline-flex items-center rounded-full bg-teal-800/80 px-3.5 py-1.5 text-sm font-semibold text-white">
              Sewa {user.tenant.subscription_plan}: sisa {user.tenant.days_remaining} hari
            </div>
          )}
        </header>

        <nav aria-label="Menu Utama Farm" className="grid grid-cols-1 gap-3">
          <Link
            to="/app/settings"
            className="flex min-h-16 w-full items-center justify-between rounded-2xl border border-stone-200 bg-white px-5 py-4 shadow-sm hover:bg-stone-100"
          >
            <div>
              <p className="text-lg font-bold text-stone-900">Pengaturan Toko &amp; Marketplace</p>
              <p className="text-sm text-stone-600">
                Profil farm &amp; saklar tampil online (Lapis 1)
              </p>
            </div>
            <span aria-hidden="true" className="text-xl font-bold text-teal-700">
              &rarr;
            </span>
          </Link>

          <Link
            to="/app/branches"
            className="flex min-h-16 w-full items-center justify-between rounded-2xl border border-stone-200 bg-white px-5 py-4 shadow-sm hover:bg-stone-100"
          >
            <div>
              <p className="text-lg font-bold text-stone-900">Cabang Farm</p>
              <p className="text-sm text-stone-600">
                Kelola lokasi farm (maksimal {user?.tenant?.max_branches ?? 1} cabang)
              </p>
            </div>
            <span aria-hidden="true" className="text-xl font-bold text-teal-700">
              &rarr;
            </span>
          </Link>

          <Link
            to="/app/ponds"
            className="flex min-h-16 w-full items-center justify-between rounded-2xl border border-stone-200 bg-white px-5 py-4 shadow-sm hover:bg-stone-100"
          >
            <div>
              <p className="text-lg font-bold text-stone-900">Kolam &amp; Gudang</p>
              <p className="text-sm text-stone-600">Daftar kolam ikan koi &amp; gudang pakan</p>
            </div>
            <span aria-hidden="true" className="text-xl font-bold text-teal-700">
              &rarr;
            </span>
          </Link>
        </nav>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-2 flex min-h-14 w-full items-center justify-center rounded-2xl border border-rose-300 bg-rose-50 px-5 py-3 text-base font-bold text-rose-800 hover:bg-rose-100"
        >
          Keluar dari Aplikasi
        </button>
      </div>
    </main>
  )
}
