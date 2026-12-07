import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { NiatraBrandMark, NiatraLogoLoader } from '../components/NiatraLogoLoader'
import { PublicLegalFooter } from '../components/PublicLegalFooter'
import { ApiError, apiRequest } from '../services/api'
import { buildOfflineSessionSnapshot, useAuth } from '../stores/authStore'
import type { UserRole } from '../types/niatra'
import {
  authenticateWithAndroidBiometric,
  canUseAndroidBiometric,
  getAndroidBiometricAccountStatus,
  getAndroidBiometricDeviceId,
  isAndroidHybridApp,
  isDeviceOffline,
  isNetworkDisconnectError,
  saveAndroidOfflineLoginProfile,
  showNiatraToast,
  syncAndroidBiometricPolicy,
  verifyAndroidOfflineLogin,
} from '../utils/androidBridge'
import {
  FINGERPRINT_PREF_EVENT,
  readFingerprintLoginEnabled,
} from '../utils/fingerprintPreference'
import {
  getTenantLocalStorageSummary,
  saveWebOfflineLoginProfile,
  verifyWebOfflineLogin,
} from '../utils/localOfflineStore'
import { resolveMediaUrl } from '../utils/media'
import {
  readSavedLoginProfiles,
  removeSavedLoginProfile,
  saveLoginProfile,
  type SaveLoginProfileInput,
  type SavedLoginProfile,
} from '../utils/savedLoginProfiles'

const LAST_LOGIN_STORAGE_KEY = 'niatra_last_login_identity'
const REMEMBER_PREF_STORAGE_KEY = 'niatra_remember_pref'
const PIN_LENGTH = 6
const EMPTY_DIGITS = ['', '', '', '', '', '']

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
  const { user, login, biometricLogin, restoreOfflineSession, sessionNeedsReauth } = useAuth()
  const [savedOfflineVaultCount] = useState<number>(
    () => getTenantLocalStorageSummary().vault_accounts_count,
  )
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  const [savedProfiles, setSavedProfiles] = useState<SavedLoginProfile[]>(() =>
    readSavedLoginProfiles(),
  )
  const legacyIdentifier = readLastLoginIdentity()
  const initialSavedIdentifier =
    savedProfiles.find(
      (p) => legacyIdentifier && p.identifier.toLowerCase() === legacyIdentifier.toLowerCase(),
    )?.identifier ||
    savedProfiles[0]?.identifier ||
    legacyIdentifier
  const [identifier, setIdentifier] = useState(initialSavedIdentifier)
  const [hasSavedIdentity, setHasSavedIdentity] = useState(Boolean(initialSavedIdentifier))
  const [useOtherAccount, setUseOtherAccount] = useState(false)
  const profileMode = savedProfiles.length > 0 && !useOtherAccount
  const [pinDigits, setPinDigits] = useState<string[]>(EMPTY_DIGITS)
  const [showPinDigits, setShowPinDigits] = useState(false)
  const [rememberMe, setRememberMe] = useState<boolean>(() => readRememberPref())
  const [submitting, setSubmitting] = useState(false)
  const [biometricBusy, setBiometricBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [isHybrid] = useState<boolean>(() => isAndroidHybridApp())
  const [deviceCanBiometric] = useState<boolean>(() => canUseAndroidBiometric())
  const [biometricPolicyEnabled, setBiometricPolicyEnabled] = useState<boolean>(false)
  const [hasDeviceBiometricBinding, setHasDeviceBiometricBinding] = useState<boolean>(false)
  const [fingerprintEnabled, setFingerprintEnabled] = useState<boolean>(() =>
    readFingerprintLoginEnabled(initialSavedIdentifier, null),
  )
  const [isOffline, setIsOffline] = useState<boolean>(() => isDeviceOffline())

  const pinInputRefs = useRef<Array<HTMLInputElement | null>>([])
  const identifierInputRef = useRef<HTMLInputElement | null>(null)
  const submitLockRef = useRef(false)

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

  // Sinkronkan indikator aktif/redup fingerprint di LoginPage dengan pengaturan Akun & Keamanan Login
  useEffect(() => {
    const recomputeFingerprintState = () => {
      const serverHint = isHybrid && deviceCanBiometric ? biometricPolicyEnabled : null
      setFingerprintEnabled(readFingerprintLoginEnabled(identifier, serverHint))
    }
    recomputeFingerprintState()
    window.addEventListener(FINGERPRINT_PREF_EVENT, recomputeFingerprintState)
    window.addEventListener('storage', recomputeFingerprintState)
    return () => {
      window.removeEventListener(FINGERPRINT_PREF_EVENT, recomputeFingerprintState)
      window.removeEventListener('storage', recomputeFingerprintState)
    }
  }, [biometricPolicyEnabled, deviceCanBiometric, identifier, isHybrid])

  // Cek kesiapan sidik jari Android sesuai pengaturan owner/vendor/outlet
  useEffect(() => {
    const cleanId = identifier.trim()
    if (!isHybrid || !deviceCanBiometric || cleanId.length < 3) {
      setBiometricPolicyEnabled(false)
      setHasDeviceBiometricBinding(false)
      return
    }

    const vaultStatus = getAndroidBiometricAccountStatus(cleanId)
    setHasDeviceBiometricBinding(vaultStatus.has_token || vaultStatus.has_session)

    if (isOffline) {
      setBiometricPolicyEnabled(vaultStatus.enabled && vaultStatus.has_session)
      return
    }

    let active = true
    const timer = window.setTimeout(() => {
      void apiRequest<{ biometric_login_enabled: boolean }>(
        '/v1/auth/biometric-status',
        {
          method: 'POST',
          body: JSON.stringify({ identifier: cleanId }),
        },
        false,
      )
        .then((res) => {
          if (!active) return
          const enabled = Boolean(res.biometric_login_enabled)
          setBiometricPolicyEnabled(enabled)
          syncAndroidBiometricPolicy(cleanId, enabled)
        })
        .catch(() => {
          if (!active) return
          setBiometricPolicyEnabled(vaultStatus.enabled)
        })
    }, 240)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [deviceCanBiometric, identifier, isHybrid, isOffline])

  function handleRememberChange(checked: boolean) {
    setRememberMe(checked)
    writeRememberPref(checked)
  }

  function resetPinBoxes(focusFirst = true) {
    setPinDigits(EMPTY_DIGITS)
    if (focusFirst) {
      window.setTimeout(() => {
        pinInputRefs.current[0]?.focus()
      }, 30)
    }
  }

  function handleClearSavedIdentity() {
    removeLastLoginIdentity()
    setIdentifier('')
    setPinDigits(EMPTY_DIGITS)
    setHasSavedIdentity(false)
    setUseOtherAccount(true)
    setBiometricPolicyEnabled(false)
    setHasDeviceBiometricBinding(false)
    window.setTimeout(() => identifierInputRef.current?.focus(), 30)
  }

  function handleSelectSavedProfile(profile: SavedLoginProfile) {
    setIdentifier(profile.identifier)
    setUseOtherAccount(false)
    setErrorMessage('')
    resetPinBoxes(true)
  }

  function handleUseOtherAccount() {
    setUseOtherAccount(true)
    setIdentifier('')
    setErrorMessage('')
    setPinDigits(EMPTY_DIGITS)
    setBiometricPolicyEnabled(false)
    setHasDeviceBiometricBinding(false)
    window.setTimeout(() => identifierInputRef.current?.focus(), 30)
  }

  function handleBackToSavedProfiles() {
    const first = savedProfiles[0]
    setUseOtherAccount(false)
    setErrorMessage('')
    setPinDigits(EMPTY_DIGITS)
    if (first) setIdentifier(first.identifier)
    window.setTimeout(() => pinInputRefs.current[0]?.focus(), 30)
  }

  function handleForgetSavedProfile(profile: SavedLoginProfile) {
    const next = removeSavedLoginProfile(profile.identifier)
    setSavedProfiles(next)
    setPinDigits(EMPTY_DIGITS)
    if (next.length > 0) {
      setIdentifier(next[0].identifier)
    } else {
      removeLastLoginIdentity()
      setIdentifier('')
      setHasSavedIdentity(false)
      setUseOtherAccount(true)
    }
  }

  function rememberLoginProfile(cleanIdentifier: string, info: Omit<SaveLoginProfileInput, 'identifier'>) {
    setSavedProfiles(saveLoginProfile({ identifier: cleanIdentifier, ...info }))
    setUseOtherAccount(false)
  }

  async function tryOfflineDeviceLogin(
    cleanIdentifier: string,
    pinAttempt: string,
  ): Promise<boolean> {
    let hybridError = ''
    if (isAndroidHybridApp()) {
      const bridgeResult = verifyAndroidOfflineLogin(cleanIdentifier, pinAttempt)
      if (bridgeResult.success) {
        const restored = restoreOfflineSession(bridgeResult.session)
        if (!restored) {
          setErrorMessage('Data sesi offline di HP belum lengkap. Hubungkan internet lalu masuk ulang.')
          resetPinBoxes(true)
          return true
        }
        if (rememberMe && cleanIdentifier) {
          saveLastLoginIdentity(cleanIdentifier)
          rememberLoginProfile(cleanIdentifier, restored)
          setHasSavedIdentity(true)
        }
        setPinDigits(EMPTY_DIGITS)
        showNiatraToast(
          'Masuk dalam Mode Offline — transaksi disimpan di HP dan otomatis dikirim saat online.',
          'info',
        )
        navigate(resolveSafeRedirect(redirectParam, stateFrom, restored.role), { replace: true })
        return true
      }
      hybridError = bridgeResult.message || ''
    }

    const webResult = await verifyWebOfflineLogin(cleanIdentifier, pinAttempt)
    if (!webResult.success) {
      setErrorMessage(
        webResult.message ||
          hybridError ||
          'Akun ini belum pernah masuk online atau PIN 6 angka offline tidak cocok.',
      )
      resetPinBoxes(true)
      return true
    }
    const restored = restoreOfflineSession(webResult.session)
    if (!restored) {
      setErrorMessage('Data sesi offline belum lengkap. Hubungkan ke internet.')
      resetPinBoxes(true)
      return true
    }
    if (rememberMe && cleanIdentifier) {
      saveLastLoginIdentity(cleanIdentifier)
      rememberLoginProfile(cleanIdentifier, restored)
      setHasSavedIdentity(true)
    }
    setPinDigits(EMPTY_DIGITS)
    showNiatraToast(
      'Masuk dalam Mode Offline — akan disinkronkan otomatis saat internet kembali aktif.',
      'info',
    )
    navigate(resolveSafeRedirect(redirectParam, stateFrom, restored.role), { replace: true })
    return true
  }

  async function submitPinLogin(pinCode: string) {
    if (submitLockRef.current || submitting) return
    const cleanIdentifier = identifier.trim()
    if (cleanIdentifier.length < 3) {
      setErrorMessage('Isi No. HP / WA atau Email terlebih dahulu sebelum memasukkan PIN.')
      resetPinBoxes(false)
      identifierInputRef.current?.focus()
      return
    }
    if (!/^\d{6}$/.test(pinCode)) {
      setErrorMessage('PIN harus tepat 6 angka.')
      return
    }

    submitLockRef.current = true
    setErrorMessage('')
    setSubmitting(true)
    try {
      if (isDeviceOffline()) {
        await tryOfflineDeviceLogin(cleanIdentifier, pinCode)
        return
      }

      const profile = await login(cleanIdentifier, pinCode, rememberMe)
      const snapshot = buildOfflineSessionSnapshot(profile)
      const snapshotJson = JSON.stringify(snapshot)
      const resolvedTenantId =
        profile.tenant?.public_id ||
        profile.tenant_id ||
        (profile.role === 'superadmin' ? 'superadmin' : 'default')

      if (isAndroidHybridApp()) {
        saveAndroidOfflineLoginProfile(cleanIdentifier, pinCode, snapshotJson)
      }
      await saveWebOfflineLoginProfile(
        cleanIdentifier,
        pinCode,
        snapshotJson,
        resolvedTenantId,
      )

      if (rememberMe && cleanIdentifier) {
        saveLastLoginIdentity(cleanIdentifier)
        rememberLoginProfile(cleanIdentifier, profile)
        setHasSavedIdentity(true)
      } else {
        removeLastLoginIdentity(false)
        setHasSavedIdentity(false)
      }
      setPinDigits(EMPTY_DIGITS)
      navigate(resolveSafeRedirect(redirectParam, stateFrom, profile.role), { replace: true })
    } catch (err) {
      if (
        !(err instanceof ApiError) &&
        (isDeviceOffline() || isNetworkDisconnectError(err))
      ) {
        await tryOfflineDeviceLogin(cleanIdentifier, pinCode)
        return
      }
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Gagal menghubungi server. Coba lagi.')
      }
      resetPinBoxes(true)
    } finally {
      submitLockRef.current = false
      setSubmitting(false)
    }
  }

  function handlePinDigitChange(index: number, rawValue: string) {
    if (submitting || biometricBusy) return
    const digitsOnly = rawValue.replace(/\D/g, '')

    if (!digitsOnly) {
      const next = [...pinDigits]
      next[index] = ''
      setPinDigits(next)
      return
    }

    // Jika user menempel/mengisi beberapa angka sekaligus (mis. autofill/paste 6 digit)
    if (digitsOnly.length > 1) {
      const next = [...pinDigits]
      let cursor = index
      for (const ch of digitsOnly) {
        if (cursor >= PIN_LENGTH) break
        next[cursor] = ch
        cursor += 1
      }
      setPinDigits(next)
      const joined = next.join('')
      if (/^\d{6}$/.test(joined)) {
        pinInputRefs.current[PIN_LENGTH - 1]?.focus()
        void submitPinLogin(joined)
      } else if (cursor < PIN_LENGTH) {
        pinInputRefs.current[cursor]?.focus()
      }
      return
    }

    const next = [...pinDigits]
    next[index] = digitsOnly
    setPinDigits(next)
    setErrorMessage('')

    if (index < PIN_LENGTH - 1) {
      pinInputRefs.current[index + 1]?.focus()
    } else {
      const fullPin = next.join('')
      if (/^\d{6}$/.test(fullPin)) {
        void submitPinLogin(fullPin)
      }
    }
  }

  function handlePinKeyDown(index: number, ev: KeyboardEvent<HTMLInputElement>) {
    if (ev.key === 'Backspace') {
      if (pinDigits[index]) {
        const next = [...pinDigits]
        next[index] = ''
        setPinDigits(next)
        return
      }
      if (index > 0) {
        ev.preventDefault()
        const next = [...pinDigits]
        next[index - 1] = ''
        setPinDigits(next)
        pinInputRefs.current[index - 1]?.focus()
      }
    } else if (ev.key === 'ArrowLeft' && index > 0) {
      ev.preventDefault()
      pinInputRefs.current[index - 1]?.focus()
    } else if (ev.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      ev.preventDefault()
      pinInputRefs.current[index + 1]?.focus()
    }
  }

  function handlePinPaste(index: number, ev: ClipboardEvent<HTMLInputElement>) {
    const pasted = ev.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    ev.preventDefault()
    handlePinDigitChange(index, pasted)
  }

  async function handleBiometricLoginClick() {
    if (biometricBusy || submitting) return
    if (!fingerprintEnabled) return
    if (!isHybrid || !deviceCanBiometric) {
      setErrorMessage(
        'Pemindai fingerprint hanya berjalan di Aplikasi Android Niatra pada HP yang mendukung sidik jari. Silakan ketik PIN 6 angka di atas.',
      )
      return
    }
    const cleanIdentifier = identifier.trim()
    if (cleanIdentifier.length < 3) {
      setErrorMessage('Isi No. HP / WA atau Email terlebih dahulu.')
      return
    }
    setErrorMessage('')
    setBiometricBusy(true)
    try {
      const result = await authenticateWithAndroidBiometric(
        cleanIdentifier,
        'Masuk Niatra dengan Sidik Jari',
        `Akun: ${cleanIdentifier}`,
      )
      if (!result.success) {
        if (result.error) {
          setErrorMessage(result.error)
        }
        return
      }

      if (isDeviceOffline()) {
        const restored = restoreOfflineSession(result.session)
        if (!restored || !restored.biometric_login_enabled) {
          setErrorMessage('Login sidik jari belum aktif atau data offline belum tersimpan. Gunakan PIN 6 angka.')
          return
        }
        showNiatraToast('Masuk Mode Offline dengan Sidik Jari berhasil.', 'info')
        navigate(resolveSafeRedirect(redirectParam, stateFrom, restored.role), { replace: true })
        return
      }

      const deviceId = getAndroidBiometricDeviceId()
      if (!deviceId || !result.biometricToken) {
        setErrorMessage('Token sidik jari belum terdaftar di perangkat ini. Masuk 1x memakai PIN 6 angka terlebih dahulu.')
        return
      }
      const profile = await biometricLogin(cleanIdentifier, deviceId, result.biometricToken, rememberMe)
      if (rememberMe && cleanIdentifier) {
        saveLastLoginIdentity(cleanIdentifier)
        rememberLoginProfile(cleanIdentifier, profile)
        setHasSavedIdentity(true)
      }
      navigate(resolveSafeRedirect(redirectParam, stateFrom, profile.role), { replace: true })
    } catch (err) {
      if (
        !(err instanceof ApiError) &&
        (isDeviceOffline() || isNetworkDisconnectError(err))
      ) {
        const vaultStatus = getAndroidBiometricAccountStatus(cleanIdentifier)
        if (vaultStatus.enabled && vaultStatus.has_session) {
          const fallbackPrompt = verifyAndroidOfflineLogin(cleanIdentifier, '')
          void fallbackPrompt
        }
      }
      if (err instanceof ApiError) {
        if (err.status === 403) {
          setBiometricPolicyEnabled(false)
          syncAndroidBiometricPolicy(cleanIdentifier, false)
        }
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Gagal masuk dengan sidik jari. Silakan ketik PIN 6 angka.')
      }
    } finally {
      setBiometricBusy(false)
    }
  }

  const fingerprintReadyOnDevice =
    isHybrid &&
    deviceCanBiometric &&
    biometricPolicyEnabled &&
    hasDeviceBiometricBinding &&
    identifier.trim().length >= 3

  return (
    <main className="min-h-dvh bg-[var(--blue-water-bg)] lg:flex">
      <aside className="hidden lg:flex lg:w-[45%] lg:flex-col lg:justify-between lg:p-10 pond-hero">
        <div>
          <div className="flex items-center gap-3">
            <NiatraBrandMark sizeClass="h-11 w-11 p-1.5" />
            <span className="pond-chip inline-block bg-white/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Niatra — Ekosistem Koi
            </span>
          </div>
          <h2 className="mt-5 text-[28px] font-extrabold leading-tight text-white">
            Kelola Kolam, Kasir, dan Pembukuan Koi dalam Satu Layar Biru yang Jernih
          </h2>
          <p className="mt-3 text-[14px] text-[var(--aqua-soft)]">
            Masuk super cepat memakai 6 angka PIN pribadi tanpa perlu mengetik kata sandi panjang di pinggir kolam.
          </p>
        </div>

        <div className="anim-panel-enter space-y-2 rounded-[16px] bg-white/10 p-5">
          <p className="text-[13.5px] font-bold text-white">Siap langsung dipakai:</p>
          <ul className="space-y-1 text-[13px] text-[var(--aqua-soft)]">
            <li>• Login cepat 6 angka PIN otomatis masuk di kotak terakhir</li>
            <li>• Opsional login Sidik Jari Android diatur per Owner &amp; Outlet</li>
            <li>• Isolasi data antar farm terjamin aman</li>
          </ul>
        </div>
      </aside>

      <section className="flex flex-1 flex-col justify-center px-[8px] py-[8px] lg:w-[55%] lg:px-14 lg:py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-[8px]">
          <div className="flex flex-wrap items-center justify-between gap-[6px]">
            <Link
              to="/"
              data-testid="login-back-home"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12px] font-bold text-[var(--blue-deep)] shadow-[var(--shadow-card)] hover:border-[var(--blue-pond)] hover:text-[var(--blue-pond)] lg:text-[13px]"
            >
              <span aria-hidden="true">&larr;</span>
              <span>Kembali ke Beranda</span>
            </Link>
            <Link
              to="/marketplace"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[12px] px-3 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)] lg:text-[13px]"
            >
              Marketplace &rarr;
            </Link>
          </div>

          <div className="pond-card-lg anim-panel-enter p-3.5 lg:p-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <NiatraBrandMark sizeClass="h-9 w-9 p-1" />
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-extrabold text-[var(--blue-pond)]">
                  Niatra Koi ERP
                </span>
              </div>
              {hasSavedIdentity && !profileMode && (
                <button
                  type="button"
                  data-testid="login-clear-saved"
                  onClick={handleClearSavedIdentity}
                  className="anim-bounce-btn inline-flex min-h-[36px] items-center rounded-[10px] px-2 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                >
                  Ganti akun
                </button>
              )}
            </div>

            <h1 className="pond-h1 mt-2 text-[var(--blue-navy-text)]">Masuk dengan PIN 6 Angka</h1>
            <p className="pond-body mt-0.5 text-[var(--text-muted)]">
              {profileMode
                ? 'Ketuk akun Anda lalu ketik 6 angka PIN untuk otomatis masuk.'
                : 'Masukkan No. HP / WA atau Email lalu ketik 6 angka PIN untuk otomatis masuk.'}
            </p>

            {sessionNeedsReauth && (
              <div
                data-testid="login-reauth-hint"
                className="anim-panel-enter mt-2 rounded-[12px] border border-[#F59E0B]/70 bg-[#FFFBEB] px-3 py-2 text-[12px] font-semibold text-[#78350F]"
              >
                <p className="font-extrabold">Perbarui Sesi Login Online</p>
                <p className="mt-0.5 text-[11.5px] font-medium">
                  Anda sebelumnya masuk dalam mode offline. Ketik PIN 6 angka secara online agar antrean data dikirim ke server.
                </p>
              </div>
            )}

            {isOffline && (
              <div
                data-testid="login-offline-hint"
                className="anim-panel-enter mt-2 rounded-[12px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
              >
                <p className="font-extrabold">Sedang Tidak Ada Internet (Mode Offline)</p>
                <p className="mt-0.5 text-[11.5px] font-medium">
                  {isHybrid || savedOfflineVaultCount > 0
                    ? `Akun yang sudah pernah masuk di perangkat ini tetap bisa login offline${savedOfflineVaultCount > 0 ? ` (${savedOfflineVaultCount} akun siap offline)` : ''}.`
                    : 'Login pertama kali wajib tersambung internet agar PIN tersimpan aman untuk mode offline.'}
                </p>
              </div>
            )}

            <div className="mt-3.5 space-y-3">
              {profileMode ? (
                <div data-testid="login-saved-profiles" className="flex flex-col gap-1.5">
                  <span className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Pilih akun Anda lalu ketik PIN
                  </span>
                  <ul className="flex flex-col gap-1.5">
                    {savedProfiles.map((profile) => {
                      const isActive = profile.identifier.toLowerCase() === identifier.trim().toLowerCase()
                      const avatarSrc = resolveMediaUrl(profile.avatar_url)
                      const initial = (profile.full_name || profile.identifier).trim().charAt(0).toUpperCase() || '?'
                      return (
                        <li key={profile.identifier}>
                          <button
                            type="button"
                            data-testid="login-saved-profile"
                            aria-pressed={isActive}
                            onClick={() => handleSelectSavedProfile(profile)}
                            className={`anim-bounce-card flex min-h-[56px] w-full items-center gap-3 rounded-[14px] border-[1.5px] px-3 py-2 text-left ${
                              isActive
                                ? 'border-[#0A6EBD] bg-[#E6F4FB]'
                                : 'border-[var(--border)] bg-white hover:border-[#0A6EBD]'
                            }`}
                          >
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0A6EBD] text-[16px] font-extrabold text-white">
                              {avatarSrc ? (
                                <img
                                  src={avatarSrc}
                                  alt=""
                                  className="h-full w-full object-cover"
                                  onError={(ev) => {
                                    ev.currentTarget.style.display = 'none'
                                  }}
                                />
                              ) : (
                                initial
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[14px] font-extrabold text-[#063A5E]">
                                {profile.full_name}
                              </span>
                              <span className="block truncate text-[12px] font-semibold text-[var(--text-muted)]">
                                {profile.contact}
                              </span>
                            </span>
                            {isActive && (
                              <span aria-hidden="true" className="text-[16px] font-extrabold text-[#0A6EBD]">
                                &#10003;
                              </span>
                            )}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="login-other-account"
                      onClick={handleUseOtherAccount}
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[10px] px-2 text-[12.5px] font-extrabold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
                    >
                      Ganti Akun / Input Akun Lain
                    </button>
                    {savedProfiles
                      .filter((p) => p.identifier.toLowerCase() === identifier.trim().toLowerCase())
                      .map((p) => (
                        <button
                          key={p.identifier}
                          type="button"
                          data-testid="login-forget-profile"
                          onClick={() => handleForgetSavedProfile(p)}
                          className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[10px] px-2 text-[12px] font-bold text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          Hapus dari HP ini
                        </button>
                      ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <label htmlFor="username" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    No. HP / WA atau Email
                  </label>
                  <input
                    ref={identifierInputRef}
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
                    className="pond-input min-h-[46px] w-full px-3 py-2"
                  />
                  {savedProfiles.length > 0 && (
                    <button
                      type="button"
                      data-testid="login-back-saved"
                      onClick={handleBackToSavedProfiles}
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center self-start rounded-[10px] px-2 text-[12.5px] font-extrabold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
                    >
                      Pilih Akun Tersimpan
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="pond-body font-bold text-[var(--blue-navy-text)]">
                    PIN Masuk (6 Angka)
                  </span>
                  <button
                    type="button"
                    data-testid="login-toggle-pin"
                    aria-pressed={showPinDigits}
                    onClick={() => setShowPinDigits((prev) => !prev)}
                    className="anim-bounce-btn inline-flex min-h-[36px] items-center rounded-lg px-2.5 text-[11.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                  >
                    {showPinDigits ? 'Sembunyikan PIN' : 'Lihat PIN'}
                  </button>
                </div>

                <div
                  data-testid="login-pin-grid"
                  className="grid grid-cols-6 gap-1.5 sm:gap-2"
                >
                  {pinDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        pinInputRefs.current[idx] = el
                      }}
                      type={showPinDigits ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Digit PIN ke-${idx + 1}`}
                      data-testid={`login-pin-box-${idx + 1}`}
                      disabled={submitting || biometricBusy}
                      value={digit}
                      onChange={(e) => handlePinDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handlePinKeyDown(idx, e)}
                      onPaste={(e) => handlePinPaste(idx, e)}
                      className={`min-h-[48px] w-full rounded-[12px] border-[1.5px] bg-white text-center text-[20px] font-extrabold text-[var(--blue-navy-text)] outline-none transition ${
                        digit
                          ? 'border-[var(--blue-pond)] bg-[#EFF8FD]'
                          : 'border-[var(--border)] focus:border-[var(--blue-pond)]'
                      } disabled:opacity-60`}
                    />
                  ))}
                </div>
                <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Otomatis masuk begitu angka ke-6 terisi.
                </p>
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

              {submitting && (
                <div className="flex items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] py-2.5">
                  <NiatraLogoLoader size="sm" label="Memeriksa PIN Anda..." />
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  data-testid="login-error-alert"
                  className="anim-panel-enter pond-body rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-2.5 font-semibold text-[var(--danger)]"
                >
                  {errorMessage}
                </div>
              )}

              {fingerprintEnabled ? (
                <div className="space-y-1 pt-0.5">
                  <button
                    type="button"
                    data-testid="login-biometric-btn"
                    disabled={biometricBusy || submitting}
                    onClick={() => void handleBiometricLoginClick()}
                    className="anim-bounce-btn flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[14px] border-[1.5px] border-[#0A6EBD] bg-[#E6F4FB] px-4 text-[13.5px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA] disabled:opacity-60"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-6 w-6 shrink-0 text-[#0A6EBD]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04.054-.09A13.916 13.916 0 0 0 8 11a4 4 0 1 1 8 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0 0 15.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 0 0 8 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4"
                      />
                    </svg>
                    <span>
                      {biometricBusy ? 'Membuka Fingerprint...' : 'Masuk dengan Fingerprint'}
                    </span>
                  </button>
                  <p className="text-center text-[11px] font-semibold text-[#0A6EBD]">
                    {fingerprintReadyOnDevice
                      ? 'Fingerprint aktif — sentuh untuk masuk cepat dengan sidik jari.'
                      : isHybrid && deviceCanBiometric
                        ? 'Fingerprint aktif — masuk 1x pakai PIN jika sidik jari HP belum terhubung.'
                        : 'Fingerprint aktif — pemindaian sidik jari berjalan di Aplikasi Android Niatra.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1 pt-0.5">
                  <div
                    data-testid="login-biometric-disabled"
                    aria-disabled="true"
                    className="flex min-h-[48px] w-full select-none items-center justify-center gap-2.5 rounded-[14px] border border-dashed border-[#D6EBF7] bg-[#EFF8FD]/60 px-4 opacity-50"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-6 w-6 shrink-0 text-[#5B7A8C]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04.054-.09A13.916 13.916 0 0 0 8 11a4 4 0 1 1 8 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0 0 15.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 0 0 8 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4"
                      />
                    </svg>
                    <span className="text-[13px] font-bold text-[#5B7A8C]">
                      Fingerprint Nonaktif
                    </span>
                  </div>
                  <p className="text-center text-[11px] font-semibold text-[#5B7A8C]">
                    Fingerprint nonaktif — atur di menu Akun &amp; Keamanan Login setelah masuk.
                  </p>
                </div>
              )}
            </div>
          </div>

          <PublicLegalFooter
            ariaLabel="Tautan Legal & Dukungan Publik"
            tcTestId="login-link-tc"
            tosTestId="login-link-tos"
          />
        </div>
      </section>
    </main>
  )
}
