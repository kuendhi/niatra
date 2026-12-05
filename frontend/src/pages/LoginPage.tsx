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
          <span className="pond-chip inline-block bg-white/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
            Niatra — Ekosistem Koi
          </span>
          <h2 className="mt-5 text-3xl font-extrabold leading-tight text-white">
            Kelola Kolam, Kasir, dan Pembukuan Koi dalam Satu Layar Biru yang Jernih
          </h2>
          <p className="mt-3 text-base text-[var(--aqua-soft)]">
            Dirancang khusus untuk petani koi: tombol besar, mudah dibaca di pinggir kolam, dan aman untuk setiap cabang farm.
          </p>
        </div>

        <div className="space-y-3 rounded-[16px] bg-white/10 p-5 backdrop-blur-xs">
          <p className="text-sm font-bold text-white">Siap langsung dipakai:</p>
          <ul className="space-y-1.5 text-sm text-[var(--aqua-soft)]">
            <li>• Isolasi data antar farm terjamin aman</li>
            <li>• Manajemen cabang &amp; kolam/gudang terstruktur</li>
            <li>• Kontrol privasi Marketplace 2 Lapis</li>
          </ul>
        </div>
      </aside>

      {/* Panel Kanan PC (55%) / Kolom Penuh HP */}
      <section className="flex flex-1 flex-col justify-center px-[10px] py-[12px] sm:px-[12px] lg:w-[55%] lg:px-14 lg:py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-[10px]">
          {/* Header ringkas khusus HP */}
          <div className="flex items-center justify-between lg:mb-1">
            <span className="pond-chip bg-[var(--aqua-soft)] px-3 py-1 text-xs font-extrabold text-[var(--blue-pond)]">
              Niatra Koi ERP
            </span>
            <Link
              to="/marketplace"
              className="inline-flex min-h-11 items-center rounded-[12px] px-2.5 text-sm font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
            >
              Lihat Marketplace tanpa login &rarr;
            </Link>
          </div>

          <div className="pond-card-lg p-4 sm:p-5 lg:p-8">
            <h1 className="text-xl font-extrabold text-[var(--blue-navy-text)] lg:text-2xl">
              Masuk ke Niatra
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)] lg:text-base">
              Gunakan akun yang sudah didaftarkan oleh Admin Niatra.
            </p>

            <form onSubmit={(e) => void handleSubmit(e)} method="POST" className="mt-5 space-y-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="identifier" className="text-sm font-bold text-[var(--blue-navy-text)]">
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
                  className="pond-input w-full px-3.5 py-2.5"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="password" className="text-sm font-bold text-[var(--blue-navy-text)]">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-xs font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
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
                  className="pond-input w-full px-3.5 py-2.5"
                />
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-3 text-sm font-semibold text-[var(--danger)]"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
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
