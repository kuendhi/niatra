import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { NiatraBrandMark, NiatraLogoLoader } from '../components/NiatraLogoLoader'
import { ApiError } from '../services/api'
import { buildOfflineSessionSnapshot, useAuth } from '../stores/authStore'
import type { UserRole } from '../types/niatra'
import {
  isAndroidHybridApp,
  isDeviceOffline,
  isNetworkDisconnectError,
  saveAndroidOfflineLoginProfile,
  showNiatraToast,
  verifyAndroidOfflineLogin,
} from '../utils/androidBridge'
import {
  getTenantLocalStorageSummary,
  saveWebOfflineLoginProfile,
  verifyWebOfflineLogin,
} from '../utils/localOfflineStore'

const LAST_LOGIN_STORAGE_KEY = 'niatra_last_login_identity'
const REMEMBER_PREF_STORAGE_KEY = 'niatra_remember_pref'

function readRememberPref(): boolean {
  try {
    return localStorage.getItem(REMEMBER_PREF_STORAGE_KEY) !== 'false'
  } catch {
    return true
  }
}

function writeRememberPref(enabled: boolean): void {
  try {
    localStorage.setItem(REMEMBER_PREF_STORAGE_KEY, enabled ? 'true' : 'false')
  } catch {
    // Abaikan batasan storage
  }
}

function readLastLoginIdentity(): string {
  try {
    const raw = localStorage.getItem(LAST_LOGIN_STORAGE_KEY)
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw) as { identifier?: unknown }
      if (parsed && typeof parsed.identifier === 'string') {
        return parsed.identifier.trim()
      }
    } catch {
      // Fallback string polos bila ada data lama
    }
    return raw.trim()
  } catch {
    return ''
  }
}

function saveLastLoginIdentity(identifier: string): void {
  try {
    // Simpan hanya identifier non-sensitif; dilarang menyimpan password di storage browser
    localStorage.setItem(
      LAST_LOGIN_STORAGE_KEY,
      JSON.stringify({ identifier, remember_me: true }),
    )
    localStorage.setItem(REMEMBER_PREF_STORAGE_KEY, 'true')
  } catch {
    // Abaikan batasan storage
  }
}

function removeLastLoginIdentity(keepPref?: boolean): void {
  try {
    localStorage.removeItem(LAST_LOGIN_STORAGE_KEY)
    if (typeof keepPref === 'boolean') {
      localStorage.setItem(REMEMBER_PREF_STORAGE_KEY, keepPref ? 'true' : 'false')
    }
  } catch {
    // Abaikan batasan storage
  }
}

function extractLocationFrom(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null
  const from = (state as { from?: unknown }).from
  if (typeof from === 'string') return from
  if (from && typeof from === 'object') {
    const pathname = (from as { pathname?: unknown }).pathname
    const search = (from as { search?: unknown }).search
    if (typeof pathname === 'string') {
      return `${pathname}${typeof search === 'string' ? search : ''}`
    }
  }
  return null
}

function resolveSafeRedirect(
  redirectParam: string | null,
  stateFrom: string | null,
  role: UserRole,
): string {
  if (role === 'superadmin') {
    return '/superadmin'
  }
  const candidate = (redirectParam || stateFrom || '').trim()
  const isSafeAppPath =
    candidate.length > 0 &&
    (candidate === '/app' || candidate.startsWith('/app/')) &&
    !candidate.startsWith('//') &&
    !candidate.includes('\\') &&
    !candidate.includes('://') &&
    !candidate.includes('@') &&
    !/[\r\n\t]/.test(candidate)

  return isSafeAppPath ? candidate : '/app/dashboard'
}

export function LoginPage() {
  const { user, login, restoreOfflineSession, sessionNeedsReauth } = useAuth()
  const [savedOfflineVaultCount] = useState<number>(
    () => getTenantLocalStorageSummary().vault_accounts_count,
  )
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const initialSavedIdentifier = readLastLoginIdentity()
  const [identifier, setIdentifier] = useState(initialSavedIdentifier)
  const [hasSavedIdentity, setHasSavedIdentity] = useState(Boolean(initialSavedIdentifier))
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState<boolean>(() => readRememberPref())
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [isHybrid] = useState<boolean>(() => isAndroidHybridApp())
  const [isOffline, setIsOffline] = useState<boolean>(() => isDeviceOffline())

  const redirectParam = searchParams.get('redirect')
  const stateFrom = extractLocationFrom(location.state)

  useEffect(() => {
    const syncNetworkState = () => setIsOffline(isDeviceOffline())
    const handleNetworkChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (typeof detail?.online === 'boolean') {
        setIsOffline(!detail.online)
      } else {
        setIsOffline(isDeviceOffline())
      }
    }
    window.addEventListener('online', syncNetworkState)
    window.addEventListener('offline', syncNetworkState)
    window.addEventListener('niatra-network-change', handleNetworkChange)
    return () => {
      window.removeEventListener('online', syncNetworkState)
      window.removeEventListener('offline', syncNetworkState)
      window.removeEventListener('niatra-network-change', handleNetworkChange)
    }
  }, [])

  useEffect(() => {
    if (user && !sessionNeedsReauth) {
      navigate(resolveSafeRedirect(redirectParam, stateFrom, user.role), { replace: true })
    }
  }, [user, sessionNeedsReauth, navigate, redirectParam, stateFrom])

  function handleRememberChange(checked: boolean) {
    setRememberMe(checked)
    writeRememberPref(checked)
  }

  function handleClearSavedIdentity() {
    removeLastLoginIdentity()
    setIdentifier('')
    setPassword('')
    setHasSavedIdentity(false)
  }

  async function tryOfflineDeviceLogin(
    cleanIdentifier: string,
    passwordAttempt: string,
  ): Promise<boolean> {
    let hybridError = ''
    if (isAndroidHybridApp()) {
      const bridgeResult = verifyAndroidOfflineLogin(cleanIdentifier, passwordAttempt)
      if (bridgeResult.success) {
        const restored = restoreOfflineSession(bridgeResult.session)
        if (!restored) {
          setErrorMessage('Data sesi offline di HP belum lengkap. Hubungkan internet lalu masuk ulang.')
          return true
        }
        if (rememberMe && cleanIdentifier) {
          saveLastLoginIdentity(cleanIdentifier)
          setHasSavedIdentity(true)
        }
        setPassword('')
        showNiatraToast(
          'Masuk dalam Mode Offline — transaksi disimpan di HP dan otomatis dikirim saat online.',
          'info',
        )
        navigate(resolveSafeRedirect(redirectParam, stateFrom, restored.role), { replace: true })
        return true
      }
      hybridError = bridgeResult.message || ''
    }

    const webResult = await verifyWebOfflineLogin(cleanIdentifier, passwordAttempt)
    if (!webResult.success) {
      setErrorMessage(
        webResult.message ||
          hybridError ||
          'Akun ini belum pernah masuk online atau kata sandi offline tidak cocok.',
      )
      return true
    }
    const restored = restoreOfflineSession(webResult.session)
    if (!restored) {
      setErrorMessage('Data sesi offline belum lengkap. Hubungkan ke internet.')
      return true
    }
    if (rememberMe && cleanIdentifier) {
      saveLastLoginIdentity(cleanIdentifier)
      setHasSavedIdentity(true)
    }
    setPassword('')
    showNiatraToast(
      'Masuk dalam Mode Offline — akan disinkronkan otomatis saat internet kembali aktif.',
      'info',
    )
    navigate(resolveSafeRedirect(redirectParam, stateFrom, restored.role), { replace: true })
    return true
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    const cleanIdentifier = identifier.trim()
    const passwordAttempt = password
    setErrorMessage('')
    setSubmitting(true)
    try {
      if (isDeviceOffline()) {
        await tryOfflineDeviceLogin(cleanIdentifier, passwordAttempt)
        return
      }

      const profile = await login(cleanIdentifier, passwordAttempt, rememberMe)
      const snapshot = buildOfflineSessionSnapshot(profile)
      const snapshotJson = JSON.stringify(snapshot)
      const resolvedTenantId =
        profile.tenant?.public_id ||
        profile.tenant_id ||
        (profile.role === 'superadmin' ? 'superadmin' : 'default')

      if (isAndroidHybridApp()) {
        saveAndroidOfflineLoginProfile(cleanIdentifier, passwordAttempt, snapshotJson)
      }
      await saveWebOfflineLoginProfile(
        cleanIdentifier,
        passwordAttempt,
        snapshotJson,
        resolvedTenantId,
      )

      if (rememberMe && cleanIdentifier) {
        saveLastLoginIdentity(cleanIdentifier)
        setHasSavedIdentity(true)
      } else {
        removeLastLoginIdentity(false)
        setHasSavedIdentity(false)
      }
      setPassword('')
      navigate(resolveSafeRedirect(redirectParam, stateFrom, profile.role), { replace: true })
    } catch (err) {
      if (
        !(err instanceof ApiError) &&
        (isDeviceOffline() || isNetworkDisconnectError(err))
      ) {
        await tryOfflineDeviceLogin(cleanIdentifier, passwordAttempt)
        return
      }
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Gagal menghubungi server. Coba lagi.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-dvh bg-[var(--blue-water-bg)] lg:flex">
      {/* Panel Kiri PC (45%) — Tersembunyi di HP agar tanpa ilustrasi besar */}
      <aside className="hidden lg:flex lg:w-[45%] lg:flex-col lg:justify-between lg:p-10 pond-hero">
        <div>
          <div className="flex items-center gap-3">
            <NiatraBrandMark sizeClass="h-11 w-[96px] px-2" />
            <span className="pond-chip inline-block bg-white/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Niatra — Ekosistem Koi
            </span>
          </div>
          <h2 className="mt-5 text-[28px] font-extrabold leading-tight text-white">
            Kelola Kolam, Kasir, dan Pembukuan Koi dalam Satu Layar Biru yang Jernih
          </h2>
          <p className="mt-3 text-[14px] text-[var(--aqua-soft)]">
            Dirancang khusus untuk petani koi: tombol besar, mudah dibaca di pinggir kolam, dan aman untuk setiap cabang farm.
          </p>
        </div>

        <div className="space-y-2 rounded-[16px] bg-white/10 p-5">
          <p className="text-[13.5px] font-bold text-white">Siap langsung dipakai:</p>
          <ul className="space-y-1 text-[13px] text-[var(--aqua-soft)]">
            <li>• Isolasi data antar farm terjamin aman</li>
            <li>• Manajemen cabang, kolam/gudang, &amp; katalog WebP</li>
            <li>• Kontrol privasi Marketplace 2 Lapis</li>
          </ul>
        </div>
      </aside>

      {/* Panel Kanan PC (55%) / Kolom Penuh HP Ultra-Compact */}
      <section className="flex flex-1 flex-col justify-center px-[8px] py-[8px] lg:w-[55%] lg:px-14 lg:py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-[8px]">
          <div className="flex flex-wrap items-center justify-between gap-[6px]">
            <Link
              to="/"
              data-testid="login-back-home"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12px] font-bold text-[var(--blue-deep)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--blue-pond)] hover:text-[var(--blue-pond)] lg:text-[13px]"
            >
              <span aria-hidden="true">&larr;</span>
              <span>Kembali ke Beranda</span>
            </Link>
            <Link
              to="/marketplace"
              className="inline-flex min-h-[44px] items-center rounded-[12px] px-3 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)] lg:text-[13px]"
            >
              Marketplace &rarr;
            </Link>
          </div>

          <div className="pond-card-lg p-3 lg:p-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <NiatraBrandMark sizeClass="h-9 w-[80px] px-1.5" />
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-extrabold text-[var(--blue-pond)]">
                  Niatra Koi ERP
                </span>
              </div>
              {hasSavedIdentity && (
                <button
                  type="button"
                  data-testid="login-clear-saved"
                  onClick={handleClearSavedIdentity}
                  className="inline-flex min-h-[32px] items-center rounded-[10px] px-2 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                >
                  Ganti akun / Hapus tersimpan
                </button>
              )}
            </div>

            <h1 className="pond-h1 mt-2 text-[var(--blue-navy-text)]">Masuk ke Niatra</h1>
            <p className="pond-body mt-0.5 text-[var(--text-muted)]">
              Gunakan akun yang sudah didaftarkan oleh Admin Niatra.
            </p>

            {sessionNeedsReauth && (
              <div
                data-testid="login-reauth-hint"
                className="mt-2 rounded-[12px] border border-[#F59E0B]/70 bg-[#FFFBEB] px-3 py-2 text-[12px] font-semibold text-[#78350F]"
              >
                <p className="font-extrabold">Perbarui Sesi Login Online</p>
                <p className="mt-0.5 text-[11.5px] font-medium">
                  Anda sebelumnya masuk dalam mode offline. Masuk ulang secara online agar antrean data di HP bisa dikirim ke server.
                </p>
              </div>
            )}

            {isOffline && (
              <div
                data-testid="login-offline-hint"
                className="mt-2 rounded-[12px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
              >
                <p className="font-extrabold">Sedang Tidak Ada Internet (Mode Offline)</p>
                <p className="mt-0.5 text-[11.5px] font-medium">
                  {isHybrid || savedOfflineVaultCount > 0
                    ? `Akun yang sudah pernah login online di perangkat ini tetap bisa masuk offline${savedOfflineVaultCount > 0 ? ` (${savedOfflineVaultCount} akun siap offline)` : ''}. Login pertama kali butuh internet.`
                    : 'Login pertama kali wajib tersambung internet agar akun tersimpan aman untuk mode offline.'}
                </p>
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmit(e)}
              method="post"
              autoComplete="on"
              className="mt-3.5 space-y-3"
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="username" className="pond-body font-bold text-[var(--blue-navy-text)]">
                  No. HP / WA atau Email
                </label>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Contoh: 081234567890 atau email"
                  className="pond-input min-h-[44px] w-full px-3 py-2"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="password" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    data-testid="login-toggle-password"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="inline-flex min-h-[38px] items-center rounded-lg px-2.5 text-[11.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                  >
                    {showPassword ? 'Sembunyikan' : 'Lihat Sandi'}
                  </button>
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pond-input min-h-[44px] w-full px-3 py-2"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label
                  htmlFor="remember_me"
                  className="flex min-h-[40px] cursor-pointer items-center gap-2 text-[12px] font-semibold text-[var(--blue-navy-text)] lg:text-[13px]"
                >
                  <input
                    id="remember_me"
                    name="remember_me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => handleRememberChange(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border)] accent-[#0A6EBD]"
                  />
                  <span>Ingat akun saya (tetap masuk)</span>
                </label>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  data-testid="login-error-alert"
                  className="pond-body rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-2.5 font-semibold text-[var(--danger)]"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                data-testid="login-submit-btn"
                disabled={submitting}
                className="pond-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-[14px] disabled:opacity-60 lg:text-[15px]"
              >
                {submitting && <NiatraLogoLoader size="xs" showLabel={false} label="Sedang memeriksa akun..." />}
                <span>{submitting ? 'Memeriksa...' : 'Masuk Sekarang'}</span>
              </button>
            </form>
          </div>

          {/* Tautan Legal Publik Pra-Login (Google Play Compliance) */}
          <footer
            aria-label="Tautan Legal & Dukungan Publik"
            className="pond-card flex flex-col items-center justify-center gap-2.5 px-4 py-3 text-center lg:px-5"
          >
            <div className="space-y-1 text-center">
              <p className="text-[12px] font-extrabold text-[#063A5E] lg:text-[13px]">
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
            <div className="flex w-full flex-wrap items-center justify-center gap-2">
              <Link
                to="/terms-and-conditions"
                data-testid="login-link-tc"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] transition hover:bg-[#D5ECFA]"
              >
                Terms &amp; Conditions
              </Link>
              <Link
                to="/terms-of-service"
                data-testid="login-link-tos"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] transition hover:bg-[#D5ECFA]"
              >
                Terms of Service
              </Link>
            </div>
          </footer>
        </div>
      </section>
    </main>
  )
}
