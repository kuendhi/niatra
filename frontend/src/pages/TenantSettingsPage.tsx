import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { TenantSettings } from '../types/niatra'

export function TenantSettingsPage() {
  const { user, refreshUser } = useAuth()
  const isOwner = user?.role === 'owner'

  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [name, setName] = useState('')
  const [phoneWa, setPhoneWa] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [isPublicMarketplace, setIsPublicMarketplace] = useState(false)

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const data = await apiRequest<TenantSettings>('/tenant/settings')
        if (!active) return
        setName(data.name)
        setPhoneWa(data.phone_wa || '')
        setCity(data.city || '')
        setAddress(data.address || '')
        setIsPublicMarketplace(data.is_public_marketplace)
      } catch (err) {
        if (!active) return
        setFeedback({
          type: 'err',
          text: err instanceof ApiError ? err.message : 'Gagal memuat pengaturan toko.',
        })
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      await apiRequest<TenantSettings>('/tenant/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          phone_wa: phoneWa,
          city,
          address,
          is_public_marketplace: isPublicMarketplace,
        }),
      })
      await refreshUser()
      setFeedback({ type: 'ok', text: 'Pengaturan toko & marketplace berhasil disimpan.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-dvh bg-stone-50 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        <div className="flex items-center justify-between">
          <Link
            to="/app"
            className="inline-flex min-h-11 items-center rounded-xl px-3 text-base font-semibold text-teal-800 hover:bg-teal-50"
          >
            &larr; Kembali ke Dashboard
          </Link>
        </div>

        <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-stone-900">Pengaturan Toko &amp; Marketplace</h1>
          <p className="mt-1 text-sm text-stone-600">
            Atur profil farm koi dan izin tampil di Marketplace Niatra.
          </p>

          {loading ? (
            <p className="mt-6 text-base text-stone-600">Memuat pengaturan...</p>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} method="POST" className="mt-5 space-y-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="farm_name" className="text-base font-semibold text-stone-800">
                  Nama Farm
                </label>
                <input
                  id="farm_name"
                  name="name"
                  type="text"
                  required
                  disabled={!isOwner}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base disabled:bg-stone-100"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="phone_wa" className="text-base font-semibold text-stone-800">
                  No. WhatsApp
                </label>
                <input
                  id="phone_wa"
                  name="phone_wa"
                  type="tel"
                  disabled={!isOwner}
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base disabled:bg-stone-100"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="city" className="text-base font-semibold text-stone-800">
                  Kota / Daerah
                </label>
                <input
                  id="city"
                  name="city"
                  type="text"
                  disabled={!isOwner}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base disabled:bg-stone-100"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="address" className="text-base font-semibold text-stone-800">
                  Alamat Lengkap
                </label>
                <textarea
                  id="address"
                  name="address"
                  rows={3}
                  disabled={!isOwner}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="rounded-2xl border border-stone-400 px-4 py-3 text-base disabled:bg-stone-100"
                />
              </div>

              <div className="rounded-2xl border-2 border-teal-200 bg-teal-50 p-4">
                <div className="flex items-start gap-3">
                  <input
                    id="is_public_marketplace"
                    name="is_public_marketplace"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={isPublicMarketplace}
                    onChange={(e) => setIsPublicMarketplace(e.target.checked)}
                    className="mt-1 h-6 w-6 accent-teal-700"
                  />
                  <label
                    htmlFor="is_public_marketplace"
                    className="cursor-pointer text-base font-bold text-stone-900"
                  >
                    Tampilkan Farm di Marketplace Publik (Lapis 1)
                    <span className="mt-1 block text-sm font-normal text-stone-700">
                      Status sekarang:{' '}
                      <strong>{isPublicMarketplace ? 'AKTIF (Terbuka)' : 'MATI (Privat)'}</strong>.
                      Harga modal/HPP tidak pernah tampil ke pembeli.
                    </span>
                  </label>
                </div>
              </div>

              {feedback && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`rounded-2xl border p-4 text-base font-medium ${
                    feedback.type === 'ok'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-rose-300 bg-rose-50 text-rose-800'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {isOwner ? (
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-lg font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              ) : (
                <p className="text-sm text-stone-600">
                  Hanya Pemilik (Owner) yang dapat mengubah pengaturan toko.
                </p>
              )}
            </form>
          )}
        </section>
      </div>
    </main>
  )
}
