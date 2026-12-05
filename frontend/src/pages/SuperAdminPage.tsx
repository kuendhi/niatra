import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { SuperAdminTenant } from '../types/niatra'

export function SuperAdminPage() {
  const { user } = useAuth()

  const [tenants, setTenants] = useState<SuperAdminTenant[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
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

  // State Reset Sandi Bottom-Sheet
  const [resetTarget, setResetTarget] = useState<SuperAdminTenant | null>(null)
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
    const marketplaceOn = tenants.filter((t) => t.is_public_marketplace).length
    return { total, active, warningOrStopped, marketplaceOn }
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
      setShowCreateModal(false)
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

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!resetTarget || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      await apiRequest<{ status: string; message: string }>(
        `/superadmin/tenants/${resetTarget.public_id}/reset-owner-password`,
        {
          method: 'POST',
          body: JSON.stringify({ new_password: newOwnerPassword }),
        },
      )
      setFeedback({ type: 'ok', text: `Kata sandi owner "${resetTarget.name}" berhasil direset.` })
      setResetTarget(null)
      setNewOwnerPassword('')
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mereset sandi.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Panel Super Admin" subtitle={user?.full_name || 'Pemilik SaaS Niatra'}>
      <div className="flex flex-col gap-[10px] lg:gap-5">
        <section className="pond-hero rounded-[16px] p-4 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:rounded-[20px] lg:p-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Kontrol Vendor &amp; Masa Sewa SaaS
            </p>
            <h1 className="mt-0.5 text-xl font-extrabold lg:text-2xl">
              Manajemen Farm Koi Niatra
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-3 flex min-h-12 w-full items-center justify-center rounded-[14px] bg-[var(--white)] px-5 py-2.5 text-sm font-extrabold text-[var(--blue-pond)] shadow-sm hover:bg-[var(--aqua-soft)] lg:mt-0 lg:w-auto lg:text-base"
          >
            + Tambah Vendor Baru
          </button>
        </section>

        {/* Grid Statistik 2 Kolom Rapat di HP, 4 Kolom di PC */}
        <section className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Total Vendor</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--blue-navy-text)] lg:text-2xl">
              {summary.total}
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--blue-pond)]">Sewa Aktif</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--blue-pond)] lg:text-2xl">
              {summary.active}
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--danger)]">Hampir / Habis</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--danger)] lg:text-2xl">
              {summary.warningOrStopped}
            </p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Marketplace ON</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--blue-deep)] lg:text-2xl">
              {summary.marketplaceOn}
            </p>
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-[14px] border p-3 text-sm font-semibold lg:p-4 lg:text-base ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <section className="flex flex-col gap-2 lg:gap-3">
          <h2 className="text-base font-extrabold text-[var(--blue-navy-text)] lg:text-lg">
            Daftar Vendor / Farm Koi
          </h2>
          {loading ? (
            <div className="pond-card p-4 text-sm text-[var(--text-muted)]">
              Memuat daftar vendor...
            </div>
          ) : tenants.length === 0 ? (
            <div className="pond-card p-4 text-sm text-[var(--text-muted)]">
              Belum ada vendor terdaftar.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 lg:gap-4">
              {tenants.map((tenant) => {
                const isHealthy =
                  tenant.is_active &&
                  tenant.subscription_status === 'AKTIF' &&
                  tenant.days_remaining > 0
                return (
                  <article key={tenant.public_id} className="pond-card p-3.5 lg:p-5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-extrabold text-[var(--blue-navy-text)] lg:text-lg">
                          {tenant.name}
                        </h3>
                        <p className="truncate text-xs text-[var(--text-muted)] lg:text-sm">
                          Owner: {tenant.owner_name || '-'} ({tenant.owner_identifier || '-'})
                        </p>
                      </div>
                      <span
                        className={`pond-chip shrink-0 px-2.5 py-1 text-[11px] font-bold ${
                          isHealthy
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                        }`}
                      >
                        {tenant.subscription_status}
                        {!tenant.is_active ? ' (Off)' : ''}
                      </span>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-[12px] bg-[var(--blue-water-bg-2)] p-2.5 text-center">
                      <div>
                        <p className="text-[11px] text-[var(--text-muted)]">Paket</p>
                        <p className="text-xs font-extrabold text-[var(--blue-navy-text)]">
                          {tenant.subscription_plan}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--text-muted)]">Cabang</p>
                        <p className="text-xs font-extrabold text-[var(--blue-navy-text)]">
                          {tenant.branch_count}/{tenant.max_branches}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--text-muted)]">Sisa Sewa</p>
                        <p
                          className={`text-xs font-extrabold ${
                            tenant.days_remaining <= 7
                              ? 'text-[var(--warning)]'
                              : 'text-[var(--blue-pond)]'
                          }`}
                        >
                          {tenant.days_remaining} hari
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleExtend30Days(tenant)}
                        className="pond-btn-primary min-h-11 px-2 py-2 text-xs lg:text-sm"
                      >
                        +30 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleSuspend(tenant)}
                        className={`min-h-11 rounded-[14px] px-2 py-2 text-xs font-bold lg:text-sm ${
                          tenant.subscription_status === 'AKTIF' && tenant.is_active
                            ? 'bg-[var(--danger-bg)] text-[var(--danger)] hover:brightness-95'
                            : 'bg-[var(--aqua-soft)] text-[var(--blue-pond)] hover:brightness-95'
                        }`}
                      >
                        {tenant.subscription_status === 'AKTIF' && tenant.is_active
                          ? 'Suspend'
                          : 'Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(tenant)
                          setNewOwnerPassword('')
                        }}
                        className="pond-btn-secondary min-h-11 px-2 py-2 text-xs lg:text-sm"
                      >
                        Reset Sandi
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom-Sheet / Modal Tambah Vendor Baru */}
      <BottomSheetModal
        open={showCreateModal}
        title="Buat Akun Farm & Sewa Baru"
        onClose={() => setShowCreateModal(false)}
      >
        <form onSubmit={(e) => void handleCreateVendor(e)} method="POST" className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="farm_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Farm Koi *
              </label>
              <input
                id="farm_name"
                name="farm_name"
                type="text"
                required
                value={farmName}
                onChange={(e) => setFarmName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="city" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Kota
              </label>
              <input
                id="city"
                name="city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="phone_wa" className="text-xs font-bold text-[var(--blue-navy-text)]">
                No. WhatsApp
              </label>
              <input
                id="phone_wa"
                name="phone_wa"
                type="tel"
                value={phoneWa}
                onChange={(e) => setPhoneWa(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="main_branch_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Cabang Utama *
              </label>
              <input
                id="main_branch_name"
                name="main_branch_name"
                type="text"
                required
                value={mainBranchName}
                onChange={(e) => setMainBranchName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Pemilik (Owner) *
              </label>
              <input
                id="owner_name"
                name="owner_name"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_identifier" className="text-xs font-bold text-[var(--blue-navy-text)]">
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
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_password" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Kata Sandi Awal (min 8) *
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
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="subscription_plan" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Paket
              </label>
              <input
                id="subscription_plan"
                name="subscription_plan"
                type="text"
                required
                value={subscriptionPlan}
                onChange={(e) => setSubscriptionPlan(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="duration_days" className="text-xs font-bold text-[var(--blue-navy-text)]">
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
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="max_branches" className="text-xs font-bold text-[var(--blue-navy-text)]">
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
                className="pond-input px-3 py-2"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Vendor Baru'}
          </button>
        </form>
      </BottomSheetModal>

      {/* Bottom-Sheet / Modal Reset Sandi Owner */}
      <BottomSheetModal
        open={Boolean(resetTarget)}
        title={`Reset Sandi — ${resetTarget?.name || ''}`}
        onClose={() => setResetTarget(null)}
      >
        <form onSubmit={(e) => void handleResetPassword(e)} method="POST" className="space-y-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="reset-owner-pass" className="text-sm font-bold text-[var(--blue-navy-text)]">
              Kata Sandi Baru Owner (min 8 karakter) *
            </label>
            <input
              id="reset-owner-pass"
              name="new_password"
              type="password"
              minLength={8}
              required
              autoComplete="new-password"
              value={newOwnerPassword}
              onChange={(e) => setNewOwnerPassword(e.target.value)}
              className="pond-input w-full px-3.5 py-2.5"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Sandi Baru'}
          </button>
        </form>
      </BottomSheetModal>
    </AppShell>
  )
}
