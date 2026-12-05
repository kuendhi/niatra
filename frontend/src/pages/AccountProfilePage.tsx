import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  deleteAccountAvatar,
  updateAccountPassword,
  updateAccountProfile,
  uploadAccountAvatar,
} from '../services/accountService'
import { ApiError } from '../services/api'
import { useAuth } from '../stores/authStore'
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

function evaluatePasswordStrength(pw: string): {
  level: number
  label: string
} {
  if (!pw) return { level: 0, label: 'Belum diisi' }
  let score = 0
  if (pw.length >= 8) score += 1
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1
  if (/\d/.test(pw)) score += 1
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1

  if (pw.length < 8 || score <= 1) {
    return { level: 1, label: 'Lemah' }
  }
  if (score <= 2) {
    return { level: 2, label: 'Cukup' }
  }
  return { level: 3, label: 'Kuat' }
}

export function AccountProfilePage() {
  const { user, refreshUser } = useAuth()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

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
  const [profilePassword, setProfilePassword] = useState('')
  const [showProfilePassword, setShowProfilePassword] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPw, setShowCurrentPw] = useState(false)
  const [showNewPw, setShowNewPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)

  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [profileBusy, setProfileBusy] = useState(false)
  const [passwordBusy, setPasswordBusy] = useState(false)

  const [toastMsg, setToastMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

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
        (user?.identifier && !user.identifier.includes('@') ? user.identifier : ''),
    )
    setEmail(nextEmail)
    setPhone(nextPhone)
    setAvatarBroken(false)
  }, [user?.full_name, user?.email, user?.phone, user?.identifier, user?.avatar_url])

  const backTarget = user?.role === 'superadmin' ? '/superadmin' : '/app/dashboard'
  const avatarSrc = resolveMediaUrl(user?.avatar_url)
  const showAvatarImage = Boolean(avatarSrc) && !avatarBroken

  const emailChanged = email.trim().toLowerCase() !== initialEmail
  const phoneChanged = normalizePhoneCompare(phone) !== initialPhone
  const credentialsChanged = emailChanged || phoneChanged

  const pwStrength = evaluatePasswordStrength(newPassword)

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
        current_password: credentialsChanged ? profilePassword : undefined,
      })
      await refreshUser()
      syncLastLoginIdentifier(updated.email || updated.identifier)
      setProfilePassword('')
      showSuccessToast('Identitas login akun berhasil disimpan.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal menyimpan identitas akun.',
      )
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (passwordBusy) return

    setErrorMsg('')
    setToastMsg('')
    if (newPassword.length < 8) {
      setErrorMsg('Kata sandi baru minimal 8 karakter.')
      return
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Ulangi kata sandi baru harus sama persis.')
      return
    }

    setPasswordBusy(true)
    try {
      const res = await updateAccountPassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      showSuccessToast(res.message || 'Kata sandi baru berhasil disimpan.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal memperbarui kata sandi.',
      )
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <AppShell
      title="Akun & Keamanan Login"
      subtitle="Foto profil, email, No. HP/WA & kata sandi pribadi"
    >
      <div className="flex flex-col gap-[6px] lg:gap-3">
        {/* Header Halaman Ringkas */}
        <div className="pond-card flex items-center justify-between gap-2 p-2.5 lg:p-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to={backTarget}
              data-testid="account-back-btn"
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)] lg:px-3 lg:text-[13px]"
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
                  className="inline-flex min-h-[40px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#0E7CC7] disabled:opacity-60 lg:text-[13px]"
                >
                  {avatarBusy ? 'Mengunggah...' : 'Ganti Foto'}
                </button>
                {user?.avatar_url && (
                  <button
                    type="button"
                    data-testid="account-avatar-delete-btn"
                    disabled={avatarBusy}
                    onClick={() => void handleDeleteAvatar()}
                    className="inline-flex min-h-[40px] items-center rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 text-[12px] font-bold text-[var(--danger)] hover:brightness-95 disabled:opacity-60"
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

            {credentialsChanged && (
              <div className="rounded-[12px] border border-[#0A6EBD]/30 bg-[var(--blue-water-bg-2)] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="acc_profile_pw"
                    className="pond-body font-bold text-[var(--blue-deep)]"
                  >
                    Konfirmasi Kata Sandi Saat Ini
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowProfilePassword((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showProfilePassword ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <p className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                  Masukkan kata sandi saat ini untuk keamanan perubahan email/No. WA.
                </p>
                <input
                  id="acc_profile_pw"
                  data-testid="account-profile-current-password"
                  type={showProfilePassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={profilePassword}
                  onChange={(e) => setProfilePassword(e.target.value)}
                  className="pond-input mt-1.5 min-h-[40px] w-full px-3 py-2"
                />
              </div>
            )}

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

        {/* Kartu 3 — Ubah Kata Sandi (Custom Password) */}
        <section className="pond-card p-3 lg:p-5">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Ubah Kata Sandi</h2>
          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
            Gunakan minimal 8 karakter campuran huruf dan angka agar akun kolam aman.
          </p>

          <form onSubmit={(e) => void handleChangePassword(e)} className="mt-3 space-y-2.5">
            <div className="grid gap-2.5 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pw_current" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Kata Sandi Saat Ini
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showCurrentPw ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <input
                  id="pw_current"
                  data-testid="account-pw-current"
                  type={showCurrentPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pw_new" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Kata Sandi Baru
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewPw((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showNewPw ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <input
                  id="pw_new"
                  data-testid="account-pw-new"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
                {newPassword.length > 0 && (
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="flex flex-1 gap-1">
                      <span
                        className={`h-1.5 flex-1 rounded-full ${
                          pwStrength.level >= 1 ? 'bg-[#F59E0B]' : 'bg-[#D6EBF7]'
                        }`}
                      />
                      <span
                        className={`h-1.5 flex-1 rounded-full ${
                          pwStrength.level >= 2 ? 'bg-[#2EC5E6]' : 'bg-[#D6EBF7]'
                        }`}
                      />
                      <span
                        className={`h-1.5 flex-1 rounded-full ${
                          pwStrength.level >= 3 ? 'bg-[#0A6EBD]' : 'bg-[#D6EBF7]'
                        }`}
                      />
                    </div>
                    <span className="text-[10.5px] font-bold text-[var(--blue-deep)]">
                      {pwStrength.label}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="pw_confirm" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Ulangi Kata Sandi Baru
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((prev) => !prev)}
                    className="text-[11px] font-bold text-[var(--blue-pond)]"
                  >
                    {showConfirmPw ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
                <input
                  id="pw_confirm"
                  data-testid="account-pw-confirm"
                  type={showConfirmPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="pond-input min-h-[40px] w-full px-3 py-2"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="account-save-password-btn"
              disabled={passwordBusy}
              className="flex min-h-[44px] w-full items-center justify-center rounded-[14px] bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] px-4 text-[13.5px] font-bold text-white shadow-[var(--shadow-card)] hover:brightness-105 disabled:opacity-60 lg:w-auto lg:min-w-[220px]"
            >
              {passwordBusy ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  )
}
