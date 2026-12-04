import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { SuperAdminTenant } from '../types/niatra'

export function SuperAdminPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const [tenants, setTenants] = useState<SuperAdminTenant[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Form Buat Vendor Baru
  const [farmName, setFarmName] = useState('')
  const [city, setCity] = useState('')
  const [phoneWa, setPhoneWa] = useState('')
  const [mainBranchName, setMainBranchName] = useState('Cabang Utama')
  const [ownerName, setOwnerName] = useState('')
  const [ownerIdentifier, setOwnerIdentifier] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [subscriptionPlan, setSubscriptionPlan] = useState('BASIC')
  const [durationDays, setDurationDays] = useState('30')
  const [maxBranches, setMaxBranches] = useState('1')

  // State Reset Sandi Inline
  const [resetTargetId, setResetTargetId] = useState<string | null>(null)
  const [newOwnerPassword, setNewOwnerPassword] = useState('')

  const loadTenants = useCallback(async () => {
    setLoading(true)
    try {
      const list = await apiRequest<SuperAdminTenant[]>('/superadmin/tenants')
      setTenants(list)
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat daftar vendor.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTenants()
  }, [loadTenants])

  const summary = useMemo(() => {
    const total = tenants.length
    const active = tenants.filter(
      (t) => t.is_active && t.subscription_status === 'AKTIF' && t.days_remaining > 0,
    ).length
    const warningOrStopped = tenants.filter(
      (t) => !t.is_active || t.subscription_status !== 'AKTIF' || t.days_remaining <= 7,
    ).length
    return { total, active, warningOrStopped }
  }, [tenants])

  async function handleCreateVendor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      await apiRequest<SuperAdminTenant>('/superadmin/tenants', {
        method: 'POST',
        body: JSON.stringify({
          farm_name: farmName,
          city: city || null,
          phone_wa: phoneWa || null,
          main_branch_name: mainBranchName,
          owner_name: ownerName,
          owner_identifier: ownerIdentifier,
          owner_password: ownerPassword,
          subscription_plan: subscriptionPlan,
          duration_days: Number(durationDays) || 30,
          max_branches: Number(maxBranches) || 1,
        }),
      })
      setFeedback({ type: 'ok', text: `Vendor "${farmName}" berhasil dibuat.` })
      setFarmName('')
      setCity('')
      setPhoneWa('')
      setMainBranchName('Cabang Utama')
      setOwnerName('')
      setOwnerIdentifier('')
      setOwnerPassword('')
      setDurationDays('30')
      setMaxBranches('1')
      setShowCreateForm(false)
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal membuat vendor.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleExtend30Days(tenant: SuperAdminTenant) {
    setFeedback(null)
    try {
      await apiRequest<SuperAdminTenant>(`/superadmin/tenants/${tenant.public_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          extend_days: 30,
          subscription_status: 'AKTIF',
          is_active: true,
        }),
      })
      setFeedback({ type: 'ok', text: `Masa sewa "${tenant.name}" diperpanjang +30 hari.` })
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memperpanjang sewa.'
      setFeedback({ type: 'err', text: msg })
    }
  }

  async function handleToggleSuspend(tenant: SuperAdminTenant) {
    setFeedback(null)
    const willSuspend = tenant.subscription_status === 'AKTIF' && tenant.is_active
    try {
      await apiRequest<SuperAdminTenant>(`/superadmin/tenants/${tenant.public_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          subscription_status: willSuspend ? 'SUSPENDED' : 'AKTIF',
          is_active: !willSuspend,
        }),
      })
      setFeedback({
        type: 'ok',
        text: willSuspend
          ? `Akun "${tenant.name}" berhasil di-suspend.`
          : `Akun "${tenant.name}" diaktifkan kembali.`,
      })
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengubah status vendor.'
      setFeedback({ type: 'err', text: msg })
    }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>, tenantId: string) {
    event.preventDefault()
    setFeedback(null)
    try {
      await apiRequest<{ status: string; message: string }>(
        `/superadmin/tenants/${tenantId}/reset-owner-password`,
        {
          method: 'POST',
          body: JSON.stringify({ new_password: newOwnerPassword }),
        },
      )
      setFeedback({ type: 'ok', text: 'Kata sandi owner berhasil direset.' })
      setResetTargetId(null)
      setNewOwnerPassword('')
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mereset sandi.'
      setFeedback({ type: 'err', text: msg })
    }
  }

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <main className="min-h-dvh bg-stone-50 px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-stone-900 p-5 text-white">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              Panel Super Admin SaaS
            </p>
            <h1 className="text-xl font-bold">{user?.full_name || 'Super Admin Niatra'}</h1>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="min-h-12 rounded-2xl bg-stone-700 px-4 py-2 text-base font-bold text-white hover:bg-stone-600"
          >
            Keluar
          </button>
        </header>

        <section className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 text-center">
            <p className="text-xs font-semibold text-stone-500">Total Vendor</p>
            <p className="mt-1 text-2xl font-bold text-stone-900">{summary.total}</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <p className="text-xs font-semibold text-emerald-700">Aktif</p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">{summary.active}</p>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center">
            <p className="text-xs font-semibold text-rose-700">Hampir/Habis</p>
            <p className="mt-1 text-2xl font-bold text-rose-900">{summary.warningOrStopped}</p>
          </div>
        </section>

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

        <button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
          aria-expanded={showCreateForm}
          className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-lg font-bold text-white hover:bg-teal-800"
        >
          {showCreateForm ? 'Tutup Form Vendor' : '+ Tambah Vendor Baru'}
        </button>

        {showCreateForm && (
          <form
            onSubmit={(e) => void handleCreateVendor(e)}
            method="POST"
            className="space-y-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-bold text-stone-900">Buat Akun Farm &amp; Sewa Baru</h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="farm_name" className="text-sm font-semibold text-stone-800">
                  Nama Farm Koi *
                </label>
                <input
                  id="farm_name"
                  name="farm_name"
                  type="text"
                  required
                  value={farmName}
                  onChange={(e) => setFarmName(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="city" className="text-sm font-semibold text-stone-800">
                  Kota
                </label>
                <input
                  id="city"
                  name="city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="phone_wa" className="text-sm font-semibold text-stone-800">
                  No. WhatsApp
                </label>
                <input
                  id="phone_wa"
                  name="phone_wa"
                  type="tel"
                  value={phoneWa}
                  onChange={(e) => setPhoneWa(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="main_branch_name" className="text-sm font-semibold text-stone-800">
                  Nama Cabang Utama *
                </label>
                <input
                  id="main_branch_name"
                  name="main_branch_name"
                  type="text"
                  required
                  value={mainBranchName}
                  onChange={(e) => setMainBranchName(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="owner_name" className="text-sm font-semibold text-stone-800">
                  Nama Pemilik (Owner) *
                </label>
                <input
                  id="owner_name"
                  name="owner_name"
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="owner_identifier" className="text-sm font-semibold text-stone-800">
                  Email / HP Login Owner *
                </label>
                <input
                  id="owner_identifier"
                  name="owner_identifier"
                  type="text"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={ownerIdentifier}
                  onChange={(e) => setOwnerIdentifier(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="owner_password" className="text-sm font-semibold text-stone-800">
                  Kata Sandi Awal (min 8 karakter) *
                </label>
                <input
                  id="owner_password"
                  name="owner_password"
                  type="password"
                  minLength={8}
                  required
                  autoComplete="new-password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="subscription_plan" className="text-sm font-semibold text-stone-800">
                  Paket
                </label>
                <input
                  id="subscription_plan"
                  name="subscription_plan"
                  type="text"
                  required
                  value={subscriptionPlan}
                  onChange={(e) => setSubscriptionPlan(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="duration_days" className="text-sm font-semibold text-stone-800">
                  Durasi Sewa (Hari) *
                </label>
                <input
                  id="duration_days"
                  name="duration_days"
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="max_branches" className="text-sm font-semibold text-stone-800">
                  Maksimal Cabang *
                </label>
                <input
                  id="max_branches"
                  name="max_branches"
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={maxBranches}
                  onChange={(e) => setMaxBranches(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Vendor Baru'}
            </button>
          </form>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-stone-900">Daftar Vendor / Farm Koi</h2>
          {loading ? (
            <p className="text-base text-stone-600">Memuat daftar vendor...</p>
          ) : tenants.length === 0 ? (
            <p className="rounded-2xl border border-stone-200 bg-white p-5 text-base text-stone-600">
              Belum ada vendor terdaftar.
            </p>
          ) : (
            tenants.map((tenant) => {
              const isHealthy =
                tenant.is_active && tenant.subscription_status === 'AKTIF' && tenant.days_remaining > 0
              return (
                <article
                  key={tenant.public_id}
                  className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-stone-900">{tenant.name}</h3>
                      <p className="text-sm text-stone-600">
                        Owner: {tenant.owner_name || '-'} ({tenant.owner_identifier || '-'})
                      </p>
                      <p className="text-sm text-stone-600">
                        Paket: {tenant.subscription_plan} &bull; Cabang: {tenant.branch_count}/
                        {tenant.max_branches} &bull; Sisa sewa: {tenant.days_remaining} hari
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        isHealthy
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {tenant.subscription_status}
                      {!tenant.is_active ? ' (Nonaktif)' : ''}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExtend30Days(tenant)}
                      className="min-h-11 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
                    >
                      +30 Hari
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSuspend(tenant)}
                      className={`min-h-11 rounded-xl px-4 py-2 text-sm font-bold ${
                        tenant.subscription_status === 'AKTIF' && tenant.is_active
                          ? 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                          : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      }`}
                    >
                      {tenant.subscription_status === 'AKTIF' && tenant.is_active
                        ? 'Suspend'
                        : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTargetId((prev) =>
                          prev === tenant.public_id ? null : tenant.public_id,
                        )
                        setNewOwnerPassword('')
                      }}
                      className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-stone-800 hover:bg-stone-100"
                    >
                      Reset Sandi
                    </button>
                  </div>

                  {resetTargetId === tenant.public_id && (
                    <form
                      onSubmit={(e) => void handleResetPassword(e, tenant.public_id)}
                      method="POST"
                      className="mt-4 flex flex-col gap-2 rounded-2xl bg-stone-100 p-4 sm:flex-row"
                    >
                      <label htmlFor={`reset-${tenant.public_id}`} className="sr-only">
                        Sandi baru owner
                      </label>
                      <input
                        id={`reset-${tenant.public_id}`}
                        name="new_password"
                        type="password"
                        minLength={8}
                        required
                        placeholder="Sandi baru (min 8 karakter)"
                        value={newOwnerPassword}
                        onChange={(e) => setNewOwnerPassword(e.target.value)}
                        className="min-h-12 flex-1 rounded-xl border border-stone-400 bg-white px-3 py-2 text-base"
                      />
                      <button
                        type="submit"
                        className="min-h-12 rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white hover:bg-stone-800"
                      >
                        Simpan Sandi
                      </button>
                    </form>
                  )}
                </article>
              )
            })
          )}
        </section>
      </div>
    </main>
  )
}
