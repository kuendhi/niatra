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
    <main className="min-h-dvh bg-[var(--blue-water-bg)] px-[8px] py-[8px] lg:px-[24px] lg:py-[24px]">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-[8px] lg:max-w-3xl lg:gap-4">
        <header className="pond-hero rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-6">
          <span className="pond-chip pond-meta inline-block bg-white/15 px-2.5 py-0.5 font-bold uppercase tracking-wide text-[var(--aqua-soft)]">
            Sistem Petani Ikan Koi
          </span>
          <h1 className="pond-h1 mt-1.5 text-white">Niatra — POS &amp; ERP Ikan Koi</h1>
          <p className="pond-body mt-1 text-[var(--aqua-soft)]">
            Catat ikan koi, penjualan kolam, pakan, dan pembukuan harian dalam satu tempat yang jelas.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-[6px] lg:gap-3">
            <Link
              to={destination}
              className="flex min-h-[42px] items-center justify-center rounded-[14px] bg-[var(--white)] px-3 py-2 text-center text-[12px] font-extrabold text-[var(--blue-pond)] shadow-sm transition hover:bg-[var(--aqua-soft)] lg:min-h-[44px] lg:text-[14px]"
            >
              {user ? 'Buka Dashboard' : 'Masuk Aplikasi'}
            </Link>
            <Link
              to="/marketplace"
              className="flex min-h-[42px] items-center justify-center rounded-[14px] border border-white/35 bg-white/10 px-3 py-2 text-center text-[12px] font-bold text-white transition hover:bg-white/20 lg:min-h-[44px] lg:text-[14px]"
            >
              Lihat Marketplace
            </Link>
          </div>
        </header>

        <section id="status-sistem" aria-live="polite" className="pond-card p-2.5 lg:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Status Koneksi Sistem</h2>
            <span
              className={`pond-chip pond-meta inline-flex items-center px-2.5 py-0.5 font-bold ${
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
            <div className="mt-2 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
              <div className="rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-2">
                <p className="pond-meta font-medium text-[var(--text-muted)]">Aplikasi</p>
                <p className="pond-body mt-0.5 font-extrabold text-[var(--blue-navy-text)]">
                  {health.app}
                </p>
              </div>
              <div className="rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-2">
                <p className="pond-meta font-medium text-[var(--text-muted)]">Status API</p>
                <p className="pond-body mt-0.5 font-extrabold text-[var(--blue-pond)]">
                  {health.status}
                </p>
              </div>
              <div className="col-span-2 rounded-[12px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-2 lg:col-span-1">
                <p className="pond-meta font-medium text-[var(--text-muted)]">Database MySQL</p>
                <p className="pond-body mt-0.5 font-extrabold text-[var(--blue-pond)]">
                  {health.database}
                </p>
              </div>
            </div>
          ) : state === 'loading' ? (
            <div className="pond-body mt-2 rounded-[12px] bg-[var(--blue-water-bg-2)] p-2.5 text-[var(--text-muted)]">
              Sedang mengecek koneksi ke server dan database...
            </div>
          ) : (
            <div className="pond-body mt-2 rounded-[12px] bg-[var(--danger-bg)] p-2.5 font-semibold text-[var(--danger)]">
              {errorText}
            </div>
          )}

          <button
            type="button"
            onClick={() => void checkServer()}
            className="pond-btn-primary mt-2.5 flex w-full items-center justify-center px-4 text-[13px] lg:text-[14px]"
          >
            Cek Koneksi Lagi
          </button>
        </section>
      </div>
    </main>
  )
}
