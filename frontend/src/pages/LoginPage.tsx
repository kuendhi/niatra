import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../services/api'
import { useAuth } from '../stores/authStore'

export function LoginPage() {
  const { user, login } = useAuth()
  const navigate = useNavigate()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (user) {
      navigate(user.role === 'superadmin' ? '/superadmin' : '/app', { replace: true })
    }
  }, [user, navigate])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    setErrorMessage('')
    setSubmitting(true)
    try {
      const profile = await login(identifier.trim(), password)
      navigate(profile.role === 'superadmin' ? '/superadmin' : '/app', { replace: true })
    } catch (err) {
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
          <span className="pond-chip inline-block bg-white/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
            Niatra — Ekosistem Koi
          </span>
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
          <div className="flex items-center justify-between gap-2">
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-extrabold text-[var(--blue-pond)]">
              Niatra Koi ERP
            </span>
            <Link
              to="/marketplace"
              className="inline-flex min-h-[36px] items-center rounded-[10px] px-2 text-[11.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)] lg:text-[13px]"
            >
              Lihat Marketplace tanpa login &rarr;
            </Link>
          </div>

          <div className="pond-card-lg p-3 lg:p-7">
            <h1 className="pond-h1 text-[var(--blue-navy-text)]">Masuk ke Niatra</h1>
            <p className="pond-body mt-0.5 text-[var(--text-muted)]">
              Gunakan akun yang sudah didaftarkan oleh Admin Niatra.
            </p>

            <form onSubmit={(e) => void handleSubmit(e)} method="POST" className="mt-3.5 space-y-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="identifier" className="pond-body font-bold text-[var(--blue-navy-text)]">
                  No. HP atau Email
                </label>
                <input
                  id="identifier"
                  name="identifier"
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
                  className="pond-input w-full px-3 py-2"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="password" className="pond-body font-bold text-[var(--blue-navy-text)]">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="inline-flex min-h-[32px] items-center rounded-lg px-2 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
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
                  className="pond-input w-full px-3 py-2"
                />
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="pond-body rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-2.5 font-semibold text-[var(--danger)]"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="pond-btn-primary flex w-full items-center justify-center px-4 text-[14px] disabled:opacity-60 lg:text-[15px]"
              >
                {submitting ? 'Memproses...' : 'Masuk Sekarang'}
              </button>
            </form>
          </div>
        </div>
      </section>
    </main>
  )
}
