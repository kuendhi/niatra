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
    <main className="min-h-dvh bg-stone-50 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        <header className="rounded-3xl bg-teal-700 p-6 text-white shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-100">
            Sistem Petani Ikan Koi
          </p>
          <h1 className="mt-1 text-2xl font-bold leading-tight">
            Niatra — POS &amp; ERP Ikan Koi
          </h1>
          <p className="mt-2 text-sm text-teal-50">
            Catat ikan koi, penjualan kolam, pakan, dan keuangan harian dengan mudah.
          </p>
        </header>

        <section className="grid grid-cols-1 gap-3">
          <Link
            to={destination}
            className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-center text-lg font-bold text-white shadow-sm transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            {user ? 'Buka Dashboard' : 'Masuk ke Aplikasi'}
          </Link>
        </section>

        <section
          aria-live="polite"
          className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-stone-900">Status Koneksi Sistem</h2>
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${
                state === 'connected'
                  ? 'bg-emerald-100 text-emerald-800'
                  : state === 'loading'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-rose-100 text-rose-800'
              }`}
            >
              {state === 'connected'
                ? 'Terhubung'
                : state === 'loading'
                  ? 'Memeriksa...'
                  : 'Terputus'}
            </span>
          </div>

          <div className="mt-4 rounded-2xl bg-stone-100 p-4 text-sm text-stone-800">
            {state === 'connected' && health ? (
              <ul className="space-y-1.5">
                <li>
                  <strong>Aplikasi:</strong> {health.app}
                </li>
                <li>
                  <strong>Status API:</strong> {health.status}
                </li>
                <li>
                  <strong>Database MySQL:</strong> {health.database}
                </li>
              </ul>
            ) : state === 'loading' ? (
              <p>Sedang mengecek koneksi ke server dan database...</p>
            ) : (
              <p className="text-rose-700">{errorText}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void checkServer()}
            className="mt-4 flex min-h-14 w-full items-center justify-center rounded-2xl border border-stone-300 bg-white px-5 py-3 text-base font-bold text-stone-800 transition hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            Cek Koneksi Lagi
          </button>
        </section>
      </div>
    </main>
  )
}
