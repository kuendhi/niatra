import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { DevicePermissionsCard } from '../components/DevicePermissionsCard'
import {
  deleteAccountAvatar,
  updateAccountPin,
  updateAccountProfile,
  uploadAccountAvatar,
} from '../services/accountService'
import { getOutletAddonStore } from '../services/addonStoreService'
import { ApiError, apiRequest } from '../services/api'
import { buildOfflineSessionSnapshot, useAuth } from '../stores/authStore'
import type { AddonPurchaseOrder } from '../types/niatra'
import { MARKETPLACE_ADDON_CODE, matchesAddonCode, useAccess } from '../utils/access'
import {
  canUseAndroidBiometric,
  getAndroidBiometricDeviceId,
  isAndroidHybridApp,
  isDeviceOffline,
  saveAndroidBiometricBinding,
  saveAndroidOfflineLoginProfile,
} from '../utils/androidBridge'
import {
  readFingerprintLoginEnabled,
  writeFingerprintLoginEnabled,
} from '../utils/fingerprintPreference'
import { saveWebOfflineLoginProfile } from '../utils/localOfflineStore'
import { resolveMediaUrl } from '../utils/media'

const LAST_LOGIN_STORAGE_KEY = 'niatra_last_login_identity'

function normalizePhoneCompare(raw?: string | null): string {
  if (!raw) return ''
  let cleaned = raw.trim().replace(/[\s\-().]+/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+62')) {
    cleaned = `0${cleaned.slice(3)}`
  } else if (cleaned.startsWith('62') && cleaned.length >= 10) {
    cleaned = `0${cleaned.slice(2)}`
  }
  return cleaned
}

function getInitials(name?: string): string {
  const clean = (name || 'NP').trim()
  if (!clean) return 'NP'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
}

function syncLastLoginIdentifier(newIdentifier: string): void {
  try {
    const raw = localStorage.getItem(LAST_LOGIN_STORAGE_KEY)
    if (!raw) return
    const clean = newIdentifier.trim()
    if (!clean) return
    localStorage.setItem(
      LAST_LOGIN_STORAGE_KEY,
      JSON.stringify({ identifier: clean, remember_me: true }),
    )
  } catch {
    // Abaikan batasan storage
  }
}

export function AccountProfilePage() {
  const { user, refreshUser } = useAuth()
  const { hasAddon } = useAccess()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [pendingAddonOrders, setPendingAddonOrders] = useState<AddonPurchaseOrder[]>([])

  const initialEmail = (
    user?.email ||
    (user?.identifier && user.identifier.includes('@') ? user.identifier : '')
  )
    .trim()
    .toLowerCase()
  const initialPhone = normalizePhoneCompare(
    user?.phone ||
      (user?.identifier && !user.identifier.includes('@') ? user.identifier : ''),
  )

  const [fullName, setFullName] = useState(user?.full_name || '')
  const [email, setEmail] = useState(initialEmail)
  const [phone, setPhone] = useState(initialPhone)

  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [showNewPin, setShowNewPin] = useState(false)
  const [showConfirmPin, setShowConfirmPin] = useState(false)

  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [profileBusy, setProfileBusy] = useState(false)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [fingerprintBusy, setFingerprintBusy] = useState(false)
  const [fingerprintEnabled, setFingerprintEnabled] = useState<boolean>(() =>
    readFingerprintLoginEnabled(
      [user?.identifier, user?.email, user?.phone],
      user?.biometric_login_enabled ?? null,
    ),
  )

  const [toastMsg, setToastMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const isHybrid = isAndroidHybridApp()
  const deviceCanBiometric = canUseAndroidBiometric()

  useEffect(() => {
    setFullName(user?.full_name || '')
    const nextEmail = (
      user?.email ||
      (user?.identifier && user.identifier.includes('@') ? user.identifier : '')
    )
      .trim()
      .toLowerCase()
    const nextPhone = normalizePhoneCompare(
      user?.phone ||
        (user?.identifier && !user?.identifier.includes('@') ? user.identifier : ''),
    )
    setEmail(nextEmail)
    setPhone(nextPhone)
    setAvatarBroken(false)
    setFingerprintEnabled(
      readFingerprintLoginEnabled(
        [user?.identifier, user?.email, user?.phone],
        user?.biometric_login_enabled ?? null,
      ),
    )
  }, [
    user?.full_name,
    user?.email,
    user?.phone,
    user?.identifier,
    user?.avatar_url,
    user?.biometric_login_enabled,
  ])

  useEffect(() => {
    if (!user || user.role !== 'owner' || isDeviceOffline()) {
      setPendingAddonOrders([])
      return
    }
    let active = true
    void getOutletAddonStore()
      .then((res) => {
        if (!active) return
        setPendingAddonOrders(res.recent_orders || [])
      })
      .catch(() => {
        if (active) setPendingAddonOrders([])
      })
    return () => {
      active = false
    }
  }, [user])

  const backTarget = user?.role === 'superadmin' ? '/superadmin' : '/app/dashboard'
  const avatarSrc = resolveMediaUrl(user?.avatar_url)
  const showAvatarImage = Boolean(avatarSrc) && !avatarBroken

  const pinValid = /^\d{6}$/.test(newPin)

  function showSuccessToast(message: string) {
    setErrorMsg('')
    setToastMsg(message)
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === message ? '' : curr))
    }, 4500)
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setErrorMsg('')
    setToastMsg('')
    setAvatarBusy(true)
    try {
      await uploadAccountAvatar(file)
      setAvatarBroken(false)
      await refreshUser()
      showSuccessToast('Foto profil akun berhasil diperbarui & dikompres ke WebP.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal mengunggah foto profil.',
      )
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleDeleteAvatar() {
    if (avatarBusy) return
    setErrorMsg('')
    setToastMsg('')
    setAvatarBusy(true)
    try {
      await deleteAccountAvatar()
      setAvatarBroken(false)
      await refreshUser()
      showSuccessToast('Foto profil dikembalikan ke inisial default.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal menghapus foto profil.',
      )
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (profileBusy) return

    setErrorMsg('')
    setToastMsg('')
    setProfileBusy(true)
    try {
      const updated = await updateAccountProfile({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() ? phone.trim() : null,
      })
      await refreshUser()
      syncLastLoginIdentifier(updated.email || updated.identifier)
      showSuccessToast('Identitas login akun berhasil disimpan.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal menyimpan identitas akun.',
      )
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleChangePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (passwordBusy) return

    setErrorMsg('')
    setToastMsg('')
    if (!/^\d{6}$/.test(newPin)) {
      setErrorMsg('PIN baru wajib berupa tepat 6 angka (0-9).')
      return
    }
    if (newPin !== confirmPin) {
      setErrorMsg('Ulangi PIN 6 angka baru harus sama persis.')
      return
    }

    setPasswordBusy(true)
    try {
      const res = await updateAccountPin({
        new_pin: newPin,
        confirm_pin: confirmPin,
      })
      if (user) {
        const snapshotJson = JSON.stringify(buildOfflineSessionSnapshot(user))
        const targetId = (user.email || user.identifier || user.phone || '').trim()
        const tid = user.tenant?.public_id || user.tenant_id || (user.role === 'superadmin' ? 'superadmin' : 'default')
        if (targetId) {
          if (isAndroidHybridApp()) {
            saveAndroidOfflineLoginProfile(targetId, newPin, snapshotJson)
          }
          await saveWebOfflineLoginProfile(targetId, newPin, snapshotJson, tid)
        }
      }
      setNewPin('')
      setConfirmPin('')
      showSuccessToast(res.message || 'PIN 6 angka baru berhasil disimpan.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal memperbarui PIN 6 angka.',
      )
    } finally {
      setPasswordBusy(false)
    }
  }

  async function handleToggleFingerprintLogin() {
    if (fingerprintBusy) return
    const nextEnabled = !fingerprintEnabled
    setFingerprintBusy(true)
    setErrorMsg('')
    try {
      const idList = [user?.identifier, user?.email, user?.phone]
      writeFingerprintLoginEnabled(nextEnabled, idList)
      setFingerprintEnabled(nextEnabled)

      if (nextEnabled && !isDeviceOffline()) {
        if (user?.role === 'owner' && !user.tenant_biometric_enabled) {
          try {
            await apiRequest('/v1/settings/profile', {
              method: 'PUT',
              body: JSON.stringify({ biometric_login_enabled: true }),
            })
            await refreshUser(true)
          } catch {
            // Tetap simpan preferensi perangkat walau sinkronisasi profil usaha dilewati
          }
        }
        if (isHybrid && deviceCanBiometric) {
          const deviceId = getAndroidBiometricDeviceId()
          const targetIdent = (user?.identifier || user?.email || user?.phone || '').trim()
          if (deviceId && targetIdent) {
            try {
              const reg = await apiRequest<{
                biometric_login_enabled: boolean
                biometric_token: string
              }>(
                '/v1/auth/biometric/register',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    device_id: deviceId,
                    device_label: 'Niatra Android',
                  }),
                },
                false,
              )
              if (reg.biometric_login_enabled && reg.biometric_token) {
                saveAndroidBiometricBinding(targetIdent, reg.biometric_token, true)
              }
            } catch {
              // Non-blocking bila perangkat belum mendaftar ulang
            }
          }
        }
      }

      showSuccessToast(
        nextEnabled
          ? 'Login dengan Fingerprint (Sidik Jari) DIAKTIFKAN. Ikon fingerprint kini aktif di halaman Login.'
          : 'Login dengan Fingerprint (Sidik Jari) DINONAKTIFKAN. Ikon fingerprint di halaman Login akan tampil redup.',
      )
    } finally {
      setFingerprintBusy(false)
    }
  }

  return (
    <AppShell
      title="Akun & PIN Login"
      subtitle="Foto profil, email, No. HP/WA & PIN 6 angka pribadi"
    >
      <div className="flex flex-col gap-[6px] lg:gap-3">
        {/* Header Halaman Ringkas */}
        <div className="pond-card anim-panel-enter flex items-center justify-between gap-2 p-2.5 lg:p-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to={backTarget}
              data-testid="account-back-btn"
              className="anim-bounce-btn inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)] lg:px-3 lg:text-[13px]"
            >
              <span aria-hidden="true">&larr;</span>
              <span>Kembali</span>
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-[16px] font-extrabold leading-tight text-[var(--blue-navy-text)] lg:text-[22px]">
                Akun &amp; Keamanan Login
              </h1>
              <p className="truncate text-[10.5px] font-medium text-[var(--text-muted)] lg:text-[12.5px]">
                Atur data login personal tanpa mengubah Profil Farm
              </p>
            </div>
          </div>
          <span className="pond-chip shrink-0 bg-[var(--aqua-soft)] px-2.5 py-1 text-[10.5px] font-bold uppercase text-[var(--blue-deep)]">
            {user?.custom_role_name || user?.role || 'Akun'}
          </span>
        </div>

        {toastMsg && (
          <div
            role="status"
            data-testid="account-toast-success"
            className="rounded-[12px] border border-[#0A6EBD]/30 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-bold text-[var(--blue-deep)] lg:text-[13px]"
          >
            {toastMsg}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            data-testid="account-error-alert"
            className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)] lg:text-[13px]"
          >
            {errorMsg}
          </div>
        )}

        {/* Kartu 1 — Foto Profil Akun */}
        <section className="pond-card p-3 lg:p-5">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Foto Profil Akun</h2>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-full border-2 border-[var(--border)] bg-[#0A6EBD] text-white shadow-[var(--shadow-card)]">
              {showAvatarImage ? (
                <img
                  src={avatarSrc}
                  alt={user?.full_name || 'Foto Profil'}
                  data-testid="account-avatar-img"
                  onError={() => setAvatarBroken(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  data-testid="account-avatar-initials"
                  className="flex h-full w-full items-center justify-center text-[22px] font-extrabold tracking-tight"
                >
                  {getInitials(user?.full_name)}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-extrabold text-[var(--blue-navy-text)] lg:text-[16px]">
                {user?.full_name || 'Pengguna Niatra'}
              </p>
              <p className="truncate text-[11.5px] font-semibold text-[var(--text-muted)] lg:text-[12.5px]">
                {user?.custom_role_name || user?.role} &bull; {user?.email || user?.identifier}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  data-testid="account-avatar-input"
                  onChange={(e) => void handleAvatarChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="account-avatar-upload-btn"
                  disabled={avatarBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="anim-bounce-btn inline-flex min-h-[40px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#0E7CC7] disabled:opacity-60 lg:text-[13px]"
                >
                  {avatarBusy ? 'Mengunggah...' : 'Ganti Foto'}
                </button>
                {user?.avatar_url && (
                  <button
                    type="button"
                    data-testid="account-avatar-delete-btn"
                    disabled={avatarBusy}
                    onClick={() => void handleDeleteAvatar()}
                    className="anim-bounce-btn inline-flex min-h-[40px] items-center rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 text-[12px] font-bold text-[var(--danger)] hover:brightness-95 disabled:opacity-60"
                  >
                    Hapus Foto
                  </button>
                )}
              </div>
              <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                Otomatis dikompres ke WebP (&lt; 150 KB, maks 512x512px).
              </p>
            </div>
          </div>
        </section>

        {/* Kartu 2 — Identitas Login (Nama, Email & No. HP/WA) */}
        <section className="pond-card p-3 lg:p-5">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">
            Identitas Login (Nama, Email &amp; No. HP/WA)
          </h2>
          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
            Anda bisa masuk memakai Email maupun No. HP/WhatsApp yang terdaftar di sini.
          </p>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-3 space-y-2.5">
            <div className="grid gap-2.5 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="acc_full_name" className="pond-body font-bold text-[var(--blue-navy-text)]">
                  Nama Lengkap
                </label>
                <input
                  id="acc_full_name"
                  data-testid="account-full-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="acc_email" className="pond-body font-bold text-[var(--blue-navy-text)]">
                  Email Login
                </label>
                <input
                  id="acc_email"
                  data-testid="account-email"
                  type="email"
                  required
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@farmkoi.id"
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="acc_phone" className="pond-body font-bold text-[var(--blue-navy-text)]">
                  No. HP / WhatsApp
                </label>
                <input
                  id="acc_phone"
                  data-testid="account-phone"
                  type="tel"
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="081234567890"
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="account-save-profile-btn"
              disabled={profileBusy}
              className="pond-btn-primary flex min-h-[44px] w-full items-center justify-center px-4 text-[13.5px] disabled:opacity-60 lg:w-auto lg:min-w-[200px]"
            >
              {profileBusy ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </form>
        </section>

        {/* Kartu 3 — Ubah PIN Masuk 6 Angka */}
        <section className="pond-card p-3 lg:p-5">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Ubah PIN Masuk (6 Angka)</h2>
          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
            Gunakan tepat 6 digit angka yang mudah Anda ingat untuk masuk ke Niatra.
          </p>

          <form onSubmit={(e) => void handleChangePin(e)} className="mt-3 space-y-2.5">
            <div className="grid gap-2.5 lg:grid-cols-2">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pw_new" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    PIN Baru (6 Angka)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewPin((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showNewPin ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <input
                  id="pw_new"
                  data-testid="account-pw-new"
                  type={showNewPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  autoComplete="new-password"
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Contoh: 123456"
                  className="pond-input min-h-[44px] w-full px-3 py-2 text-[16px] font-bold tracking-[0.25em]"
                />
                {newPin.length > 0 && (
                  <p className={`text-[11px] font-bold ${pinValid ? 'text-[#0A6EBD]' : 'text-[#B45309]'}`}>
                    {pinValid ? 'Format PIN 6 angka siap disimpan' : `${newPin.length}/6 angka`}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pw_confirm" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Ulangi PIN Baru (6 Angka)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPin((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showConfirmPin ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <input
                  id="pw_confirm"
                  data-testid="account-pw-confirm"
                  type={showConfirmPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  autoComplete="new-password"
                  required
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Ketik ulang 6 angka"
                  className="pond-input min-h-[44px] w-full px-3 py-2 text-[16px] font-bold tracking-[0.25em]"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="account-save-password-btn"
              disabled={passwordBusy}
              className="flex min-h-[44px] w-full items-center justify-center rounded-[14px] bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] px-4 text-[13.5px] font-bold text-white shadow-[var(--shadow-card)] hover:brightness-105 disabled:opacity-60 lg:w-auto lg:min-w-[220px]"
            >
              {passwordBusy ? 'Menyimpan...' : 'Simpan PIN 6 Angka'}
            </button>
          </form>
        </section>

        {/* Kartu 4 — Login Fingerprint (Sidik Jari) */}
        <section
          data-testid="account-fingerprint-card"
          className="pond-card border-[#0A6EBD]/25 p-3 lg:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-bold text-[var(--blue-pond)]">
                  Keamanan Perangkat
                </span>
                <span
                  data-testid="account-fingerprint-status-pill"
                  className={`pond-chip pond-meta px-2.5 py-0.5 font-extrabold ${
                    fingerprintEnabled
                      ? 'bg-[#D9F0FB] text-[#0A6EBD]'
                      : 'bg-[#EFF8FD] text-[#5B7A8C]'
                  }`}
                >
                  {fingerprintEnabled ? 'Aktif (ON)' : 'Nonaktif (OFF)'}
                </span>
              </div>

              <h2 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">
                Login dengan Fingerprint (Sidik Jari)
              </h2>
              <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                Aktifkan untuk menyalakan tombol fingerprint di halaman Login dan menghubungkan fitur sidik jari HP Anda. Jika dimatikan, ikon fingerprint di halaman Login akan tampak redup dan nonaktif.
              </p>

              <p className="mt-1.5 text-[11px] font-semibold text-[#355E78]">
                {isHybrid && deviceCanBiometric
                  ? user?.biometric_login_enabled || user?.role === 'owner'
                    ? 'Sensor sidik jari Android terdeteksi dan siap dipakai pada perangkat ini.'
                    : 'Sensor sidik jari Android terdeteksi. Pastikan Owner mengizinkan sidik jari di Pengaturan Profil Farm agar bisa dipakai masuk.'
                  : isHybrid
                    ? 'HP Android ini belum memiliki sidik jari terdaftar di pengaturan perangkat.'
                    : 'Pengaturan ini tersimpan untuk halaman Login. Untuk pemindaian sidik jari langsung, gunakan Aplikasi Android Niatra.'}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={fingerprintEnabled}
              aria-label="Aktifkan atau nonaktifkan login fingerprint"
              data-testid="account-fingerprint-switch"
              disabled={fingerprintBusy}
              onClick={() => void handleToggleFingerprintLogin()}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-[14px] border px-3.5 text-[12.5px] font-extrabold transition disabled:opacity-60 ${
                fingerprintEnabled
                  ? 'border-[#0A6EBD] bg-[#E6F4FB] text-[#063A5E]'
                  : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#5B7A8C]'
              }`}
            >
              <span
                className={`relative inline-flex h-[26px] w-[48px] items-center rounded-full p-0.5 transition ${
                  fingerprintEnabled ? 'bg-[#0A6EBD]' : 'bg-[#BCD8EA]'
                }`}
              >
                <span
                  className={`inline-block h-[22px] w-[22px] rounded-full bg-white shadow transition-transform ${
                    fingerprintEnabled ? 'translate-x-[22px]' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>{fingerprintEnabled ? 'ON • Aktif' : 'OFF • Nonaktif'}</span>
            </button>
          </div>
        </section>

        {user?.role !== 'superadmin' && user?.tenant && (
          <section
            data-testid="account-addon-status-card"
            className="pond-card border-[#0A6EBD]/25 p-3 lg:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-bold text-[var(--blue-pond)]">
                    Paket &amp; Add-On Usaha
                  </span>
                  <span className="pond-chip pond-meta bg-[#E6F4FB] px-2.5 py-0.5 font-extrabold text-[#063A5E]">
                    {user.tenant.subscription_plan || 'BASIC'}
                  </span>
                </div>
                <h2 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">
                  Status Akses Add-On &amp; Kunci API
                </h2>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Input kunci API (seperti Asisten AI) hanya terbuka bila add-on terkait sudah dipesan dan aktif pada usaha Anda.
                </p>
              </div>
              {user.role === 'owner' && (
                <Link
                  to="/app/settings/addons"
                  data-testid="account-goto-addons-btn"
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-3.5 text-[12px] font-extrabold"
                >
                  Pesan &amp; Kelola Add-On
                </Link>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { code: 'ai_assistant', label: 'Asisten AI & Catat Suara', settingTo: '/app/settings/integrations/ai' },
                { code: 'proposal', label: 'Proposal / Penawaran', settingTo: '/app/proposals' },
                { code: MARKETPLACE_ADDON_CODE, label: 'Etalase Toko Online', settingTo: '/app/settings/profile' },
                { code: 'multi_branch', label: 'Multi-Cabang Usaha', settingTo: '/app/settings/branches' },
                { code: 'pond_management', label: 'Manajemen Kolam & Koi', settingTo: '/app/settings/branches' },
              ].map((item) => {
                const active = hasAddon(item.code)
                const pending =
                  !active &&
                  pendingAddonOrders.some(
                    (ord) =>
                      matchesAddonCode(ord.runtime_addon_code || ord.addon_code, item.code) &&
                      ['pending', 'waiting_verification', 'paid'].includes(ord.payment_status),
                  )
                return (
                  <div
                    key={item.code}
                    className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-bold text-[#063A5E]">{item.label}</p>
                      <p className="text-[11px] font-medium text-[#5B7A8C]">
                        {active ? 'Siap dipakai' : pending ? 'Menunggu ACC Super Admin' : 'Belum dipesan / belum aktif'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                        active
                          ? 'bg-[#0A6EBD] text-white'
                          : pending
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'border border-[#2EC5E6]/70 bg-white text-[#063A5E]'
                      }`}
                    >
                      {active ? 'Aktif' : pending ? 'Pending ACC' : 'Terkunci'}
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        <DevicePermissionsCard />
      </div>
    </AppShell>
  )
}
