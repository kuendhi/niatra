import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import { getBrowserPlatformInfo, isBrowserVisitor } from '../utils/androidBridge'

interface HealthResponse {
  app: string
  status: string
  database: string
}

type ConnectionState = 'loading' | 'connected' | 'error'

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api'
const APK_DOWNLOAD_URL = `${(import.meta.env.BASE_URL || '/niatra/').replace(/\/$/, '')}/downloads/niatra.apk`
const APK_DISMISS_STORAGE_KEY = 'niatra_apk_prompt_dismissed'

export function HomePage() {
  const { user } = useAuth()
  const [state, setState] = useState<ConnectionState>('loading')
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [errorText, setErrorText] = useState<string>('')
  const [isBrowser, setIsBrowser] = useState<boolean>(() => isBrowserVisitor())
  const [apkDismissed, setApkDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem(APK_DISMISS_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })
  const platform = getBrowserPlatformInfo()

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
    setIsBrowser(isBrowserVisitor())
    void checkServer()
  }, [checkServer])

  const handleDismissApkPrompt = () => {
    setApkDismissed(true)
    try {
      window.sessionStorage.setItem(APK_DISMISS_STORAGE_KEY, '1')
    } catch {
      // Abaikan jika sessionStorage diblokir mode privat
    }
  }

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

        {isBrowser && !apkDismissed && (
          <section
            id="unduh-apk-beta"
            data-testid="apk-beta-banner"
            aria-label="Pasang Aplikasi Android Niatra Beta"
            className="rounded-[16px] border border-[#2EC5E6] bg-gradient-to-br from-[#E6F4FB] to-white p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white">
                  VERSI BETA
                </span>
                <span className="text-[11px] font-bold text-[#0A6EBD]">Android APK • 12,1 MB</span>
              </div>
              <span className="text-[11px] font-semibold text-[#476B84]">
                {platform.isAndroidBrowser ? 'Terdeteksi HP Android' : 'Akses via Browser'}
              </span>
            </div>

            <h2 className="mt-1.5 text-[15px] font-extrabold leading-tight text-[#0B2A3F] lg:text-[17px]">
              Pasang Aplikasi Android Niatra (Versi Beta)
            </h2>
            <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]/85 lg:text-[13px]">
              Akses lebih cepat, bisa cetak struk printer thermal Bluetooth tanpa setting, dan tetap jalan saat sinyal kolam putus. Saat ini tersedia langsung via installer Beta (belum di Google Play Store).
            </p>

            <div className="mt-2.5 flex flex-col gap-[6px] sm:flex-row sm:items-center">
              <a
                href={APK_DOWNLOAD_URL}
                download="niatra.apk"
                data-testid="apk-download-btn"
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-[#0A6EBD] px-4 py-2 text-center text-[13px] font-extrabold text-white shadow-sm transition hover:bg-[#085A9C] lg:text-[14px]"
              >
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v12" />
                  <path d="m7 10 5 5 5-5" />
                  <path d="M5 21h14" />
                </svg>
                <span>Unduh Installer APK (Beta)</span>
              </a>
              <button
                type="button"
                data-testid="apk-dismiss-btn"
                onClick={handleDismissApkPrompt}
                className="inline-flex min-h-[42px] items-center justify-center rounded-[14px] border border-[#0A6EBD]/30 bg-white px-3.5 py-2 text-center text-[12px] font-bold text-[#063A5E] transition hover:bg-[#D9F0FB] lg:min-h-[44px] lg:text-[13px]"
              >
                Lanjut via Browser
              </button>
            </div>

            <p className="mt-2 text-[11px] leading-tight text-[#476B84]">
              Jika Android meminta izin saat instal, pilih Setelan → Izinkan dari browser ini{platform.isChromeBrowser ? ' (Chrome)' : ''}.
            </p>
          </section>
        )}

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

        {isBrowser && apkDismissed && (
          <footer
            data-testid="apk-fallback-footer"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#2EC5E6]/70 bg-white px-3 py-2 shadow-sm"
          >
            <span className="text-[12px] font-semibold text-[#0B2A3F]">
              Aplikasi Android Niatra (Beta) tersedia untuk cetak thermal Bluetooth &amp; mode offline kolam.
            </span>
            <a
              href={APK_DOWNLOAD_URL}
              download="niatra.apk"
              data-testid="apk-fallback-link"
              className="inline-flex min-h-[36px] items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 py-1.5 text-[12px] font-extrabold text-white transition hover:bg-[#085A9C]"
            >
              Unduh APK Beta
            </a>
          </footer>
        )}
      </div>
    </main>
  )
}
