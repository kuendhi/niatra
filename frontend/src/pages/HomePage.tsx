import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { NiatraBrandMark, NiatraLogoLoader } from '../components/NiatraLogoLoader'
import { apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import { getBrowserPlatformInfo, isBrowserVisitor } from '../utils/androidBridge'

interface HealthResponse {
  status: string
  service?: string
  app?: string
}

type ConnectionState = 'loading' | 'connected' | 'error'

const APK_DOWNLOAD_URL = `${(import.meta.env.BASE_URL || '/niatra/').replace(/\/$/, '')}/downloads/niatra.apk`
const APK_DISMISS_STORAGE_KEY = 'niatra_apk_prompt_dismissed'
const HEALTH_TIMEOUT_MS = 8000
const HEALTH_RETRY_DELAY_MS = 1500

async function fetchHealthOnce(outerSignal?: AbortSignal): Promise<HealthResponse> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS)
  const onOuterAbort = () => controller.abort()
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true })

  try {
    return await apiRequest<HealthResponse>(
      '/v1/health',
      { method: 'GET', signal: controller.signal },
      false,
    )
  } finally {
    window.clearTimeout(timer)
    outerSignal?.removeEventListener('abort', onOuterAbort)
  }
}

export function HomePage() {
  const { user } = useAuth()
  const [state, setState] = useState<ConnectionState>('loading')
  const [isBrowser, setIsBrowser] = useState<boolean>(() => isBrowserVisitor())
  const [apkDismissed, setApkDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem(APK_DISMISS_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })
  const platform = getBrowserPlatformInfo()
  const activeAbortRef = useRef<AbortController | null>(null)

  const checkServer = useCallback(async () => {
    activeAbortRef.current?.abort()
    const runController = new AbortController()
    activeAbortRef.current = runController

    setState('loading')

    for (let attempt = 0; attempt < 2; attempt++) {
      if (runController.signal.aborted) return
      try {
        const data = await fetchHealthOnce(runController.signal)
        if (runController.signal.aborted) return
        if (data?.status === 'ok') {
          setState('connected')
          return
        }
      } catch {
        if (runController.signal.aborted) return
      }

      if (attempt === 0) {
        await new Promise<void>((resolve) => {
          const retryTimer = window.setTimeout(() => resolve(), HEALTH_RETRY_DELAY_MS)
          runController.signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(retryTimer)
              resolve()
            },
            { once: true },
          )
        })
      }
    }

    if (!runController.signal.aborted) {
      setState('error')
    }
  }, [])

  useEffect(() => {
    setIsBrowser(isBrowserVisitor())
    void checkServer()
    return () => {
      activeAbortRef.current?.abort()
    }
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="pond-chip pond-meta inline-block bg-white/15 px-2.5 py-0.5 font-bold uppercase tracking-wide text-[var(--aqua-soft)]">
              Sistem Petani Ikan Koi
            </span>
            {state === 'connected' && (
              <span
                data-testid="landing-health-pill"
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#0A6EBD] shadow-sm"
              >
                <span className="h-2 w-2 rounded-full bg-[#0A6EBD]" aria-hidden="true" />
                <span>Sistem Aktif</span>
              </span>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <NiatraBrandMark sizeClass="h-10 w-10 lg:h-12 lg:w-12" />
            <h1 className="pond-h1 text-white">Niatra — POS &amp; ERP Ikan Koi</h1>
          </div>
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

        {/* Status Layanan Ringkas & Ramah Pengunjung */}
        <section
          id="status-sistem"
          aria-live="polite"
          className="pond-card flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 lg:px-4"
        >
          {state === 'connected' ? (
            <>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0A6EBD]" aria-hidden="true" />
                <span className="text-[12.5px] font-bold text-[#0B2A3F]">
                  Sistem Aktif — Kasir, pembukuan SAK, &amp; katalog siap digunakan.
                </span>
              </div>
              <span className="pond-chip bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0A6EBD]">
                Sistem Aktif
              </span>
            </>
          ) : state === 'loading' ? (
            <div className="flex w-full items-center justify-between gap-2">
              <NiatraLogoLoader size="sm" label="Menghubungkan layanan..." />
              <span className="pond-shimmer rounded-full px-3 py-1 text-[11px] font-bold text-[#063A5E]">
                Memeriksa
              </span>
            </div>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#0B2A3F]">
                Layanan sedang disiapkan, coba muat ulang sebentar lagi.
              </span>
              <button
                type="button"
                onClick={() => void checkServer()}
                className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-bold text-white hover:bg-[#085A9C]"
              >
                Coba Lagi
              </button>
            </div>
          )}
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

        {/* Card Footer Kecil Rata Tengah (Terbuka Tanpa Login — Google Play Store) */}
        <footer
          aria-label="Informasi Legal Publik Niatra"
          className="pond-card mx-auto mt-1 flex w-full max-w-xl flex-col items-center justify-center gap-2.5 px-4 py-3.5 text-center lg:px-5 lg:py-4"
        >
          <div className="space-y-1 text-center">
            <p className="text-[12.5px] font-extrabold text-[#063A5E] lg:text-[13.5px]">
              Ketentuan Resmi &amp; Dukungan Niatra
            </p>
            <p className="text-[11px] leading-relaxed font-medium text-[var(--text-muted)] lg:text-[12px]">
              Dikembangkan oleh AI Lab Blitar / Abadi Innovation Lab Blitar &bull; Support:{' '}
              <a
                href="mailto:quendhi@gmail.com"
                className="font-bold text-[#0A6EBD] underline hover:text-[#063A5E]"
              >
                quendhi@gmail.com
              </a>{' '}
              &bull; Website:{' '}
              <a
                href="https://www.aplikasi.cv"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0A6EBD] underline hover:text-[#063A5E]"
              >
                www.aplikasi.cv
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link
              to="/terms-and-conditions"
              data-testid="home-link-tc"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] transition hover:bg-[#D5ECFA]"
            >
              Terms &amp; Conditions
            </Link>
            <Link
              to="/terms-of-service"
              data-testid="home-link-tos"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] transition hover:bg-[#D5ECFA]"
            >
              Terms of Service
            </Link>
          </div>
        </footer>
      </div>
    </main>
  )
}
