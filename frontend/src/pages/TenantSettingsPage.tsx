import { useEffect, useState, type FormEvent } from 'react'
import { AppShell } from '../components/AppShell'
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
    <AppShell title="Pengaturan Toko" subtitle="Profil farm & privasi marketplace">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-[10px] lg:gap-4">
        <section className="pond-card-lg p-3.5 sm:p-5 lg:p-6">
          <h1 className="text-lg font-extrabold text-[var(--blue-navy-text)] lg:text-2xl">
            Pengaturan Toko &amp; Marketplace
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)] lg:text-sm">
            Atur profil farm koi dan izin tampil di Marketplace Niatra.
          </p>

          {loading ? (
            <p className="mt-4 text-sm text-[var(--text-muted)]">Memuat pengaturan...</p>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} method="POST" className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor="farm_name" className="text-xs font-bold text-[var(--blue-navy-text)] lg:text-sm">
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
                    className="pond-input px-3.5 py-2 disabled:bg-[var(--blue-water-bg-2)]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="phone_wa" className="text-xs font-bold text-[var(--blue-navy-text)] lg:text-sm">
                    No. WhatsApp
                  </label>
                  <input
                    id="phone_wa"
                    name="phone_wa"
                    type="tel"
                    disabled={!isOwner}
                    value={phoneWa}
                    onChange={(e) => setPhoneWa(e.target.value)}
                    className="pond-input px-3.5 py-2 disabled:bg-[var(--blue-water-bg-2)]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="city" className="text-xs font-bold text-[var(--blue-navy-text)] lg:text-sm">
                  Kota / Daerah
                </label>
                <input
                  id="city"
                  name="city"
                  type="text"
                  disabled={!isOwner}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="pond-input px-3.5 py-2 disabled:bg-[var(--blue-water-bg-2)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="address" className="text-xs font-bold text-[var(--blue-navy-text)] lg:text-sm">
                  Alamat Lengkap
                </label>
                <textarea
                  id="address"
                  name="address"
                  rows={3}
                  disabled={!isOwner}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="pond-input px-3.5 py-2.5 disabled:bg-[var(--blue-water-bg-2)]"
                />
              </div>

              <div className="rounded-[14px] border-2 border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] p-3.5">
                <div className="flex items-start gap-3">
                  <input
                    id="is_public_marketplace"
                    name="is_public_marketplace"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={isPublicMarketplace}
                    onChange={(e) => setIsPublicMarketplace(e.target.checked)}
                    className="mt-1 h-6 w-6 accent-[var(--blue-pond)]"
                  />
                  <label
                    htmlFor="is_public_marketplace"
                    className="cursor-pointer text-sm font-bold text-[var(--blue-deep)] lg:text-base"
                  >
                    Tampilkan Farm di Marketplace Publik (Lapis 1)
                    <span className="mt-1 block text-xs font-normal text-[var(--blue-navy-text)] lg:text-sm">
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
                  className={`rounded-[14px] border p-3 text-sm font-semibold ${
                    feedback.type === 'ok'
                      ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                      : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {isOwner ? (
                <button
                  type="submit"
                  disabled={submitting}
                  className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </button>
              ) : (
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Hanya Pemilik (Owner) yang dapat mengubah pengaturan toko.
                </p>
              )}
            </form>
          )}
        </section>
      </div>
    </AppShell>
  )
}
