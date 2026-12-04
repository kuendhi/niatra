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
    <main className="min-h-dvh bg-stone-50 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-xl px-3 text-base font-semibold text-teal-800 hover:bg-teal-50"
          >
            &larr; Kembali
          </Link>
        </div>

        <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-stone-900">Masuk ke Niatra</h1>
          <p className="mt-1 text-base text-stone-600">
            Gunakan akun yang sudah didaftarkan oleh Admin Niatra.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} method="POST" className="mt-6 space-y-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="identifier" className="text-base font-semibold text-stone-800">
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
                className="min-h-12 w-full rounded-2xl border border-stone-400 bg-white px-4 py-3 text-base text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="password" className="text-base font-semibold text-stone-800">
                  Kata Sandi
                </label>
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-teal-800 hover:bg-teal-50"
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
                className="min-h-12 w-full rounded-2xl border border-stone-400 bg-white px-4 py-3 text-base text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                aria-live="polite"
                className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-base font-medium text-rose-800"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-lg font-bold text-white transition hover:bg-teal-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            >
              {submitting ? 'Memproses...' : 'Masuk Sekarang'}
            </button>
          </form>
        </section>
      </div>
    </main>
  )
}
