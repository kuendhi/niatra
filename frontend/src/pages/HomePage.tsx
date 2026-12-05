import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../stores/authStore'

interface HealthResponse {
  app: string
  status: string
  database: string
}

type ConnectionState = 'loading' | 'connected' | 'error'

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api'

export function HomePage() {
  const { user } = useAuth()
  const [state, setState] = useState<ConnectionState>('loading')
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [errorText, setErrorText] = useState<string>('')

  const checkServer = useCallback(async () => {
    setState('loading')
    setErrorText('')

    try {
      const response = await fetch(`${API_BASE}/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })

      if (!response.ok) {
        throw new Error(`Server merespons status ${response.status}`)
      }

      const data: HealthResponse = await response.json()
      setHealth(data)
      setState(data.status === 'ok' && data.database === 'connected' ? 'connected' : 'error')
    } catch {
      setHealth(null)
      setState('error')
      setErrorText('Server belum terhubung. Pastikan backend lokal sedang berjalan.')
    }
  }, [])

  useEffect(() => {
    void checkServer()
  }, [checkServer])

  const destination = user ? (user.role === 'superadmin' ? '/superadmin' : '/app') : '/login'

  return (
    <main className="min-h-dvh bg-[var(--blue-water-bg)] px-[10px] py-[12px] sm:px-[12px] lg:px-7 lg:py-8">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-[10px] lg:max-w-3xl lg:gap-5">
        <header className="pond-hero rounded-[20px] p-4 shadow-[var(--shadow-card)] lg:p-7">
          <span className="pond-chip inline-block bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-[var(--aqua-soft)]">
            Sistem Petani Ikan Koi
          </span>
          <h1 className="mt-2 text-2xl font-extrabold leading-tight lg:text-3xl">
            Niatra — POS &amp; ERP Ikan Koi
          </h1>
          <p className="mt-1.5 text-sm text-[var(--aqua-soft)] lg:text-base">
            Catat ikan koi, penjualan kolam, pakan, dan pembukuan harian dalam satu tempat yang jelas.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Link
              to={destination}
              className="flex min-h-12 items-center justify-center rounded-[14px] bg-[var(--white)] px-5 py-3 text-center text-base font-extrabold text-[var(--blue-pond)] shadow-sm transition hover:bg-[var(--aqua-soft)]"
            >
              {user ? 'Buka Dashboard' : 'Masuk ke Aplikasi'}
            </Link>
            <Link
              to="/marketplace"
              className="flex min-h-12 items-center justify-center rounded-[14px] border border-white/35 bg-white/10 px-5 py-3 text-center text-sm font-bold text-white transition hover:bg-white/20"
            >
              Lihat Marketplace Koi
            </Link>
          </div>
        </header>

        <section
          id="status-sistem"
          aria-live="polite"
          className="pond-card p-3.5 lg:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--blue-navy-text)] lg:text-lg">
              Status Koneksi Sistem
            </h2>
            <span
              className={`pond-chip inline-flex items-center px-3 py-1 text-xs font-bold ${
                state === 'connected'
                  ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                  : state === 'loading'
                    ? 'bg-[var(--warning-bg)] text-[var(--blue-navy-text)]'
                    : 'bg-[var(--danger-bg)] text-[var(--danger)]'
              }`}
            >
              {state === 'connected'
                ? 'Terhubung'
                : state === 'loading'
                  ? 'Memeriksa...'
                  : 'Terputus'}
            </span>
          </div>

          {state === 'connected' && health ? (
            <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-3">
              <div className="rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-3">
                <p className="text-xs font-medium text-[var(--text-muted)]">Aplikasi</p>
                <p className="mt-0.5 text-sm font-extrabold text-[var(--blue-navy-text)]">
                  {health.app}
                </p>
              </div>
              <div className="rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-3">
                <p className="text-xs font-medium text-[var(--text-muted)]">Status API</p>
                <p className="mt-0.5 text-sm font-extrabold text-[var(--blue-pond)]">
                  {health.status}
                </p>
              </div>
              <div className="col-span-2 rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-3 lg:col-span-1">
                <p className="text-xs font-medium text-[var(--text-muted)]">Database MySQL</p>
                <p className="mt-0.5 text-sm font-extrabold text-[var(--blue-pond)]">
                  {health.database}
                </p>
              </div>
            </div>
          ) : state === 'loading' ? (
            <div className="mt-3 rounded-[12px] bg-[var(--blue-water-bg-2)] p-3 text-sm text-[var(--text-muted)]">
              Sedang mengecek koneksi ke server dan database...
            </div>
          ) : (
            <div className="mt-3 rounded-[12px] bg-[var(--danger-bg)] p-3 text-sm font-semibold text-[var(--danger)]">
              {errorText}
            </div>
          )}

          <button
            type="button"
            onClick={() => void checkServer()}
            className="pond-btn-primary mt-3 flex w-full items-center justify-center px-5 py-3 text-base"
          >
            Cek Koneksi Lagi
          </button>
        </section>
      </div>
    </main>
  )
}
