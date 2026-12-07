import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../components/GpsAddressCaptureButton'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { BranchItem } from '../types/niatra'
import { useAccess } from '../utils/access'
import { getStaggerStyle } from '../utils/staggerAnimation'

export function BranchesPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon, maxBranches: effectiveMaxBranches } = useAccess()
  const isOwner = user?.role === 'owner'
  const canViewBranches = canAccess('branches', 'view')
  const multiBranchActive = hasAddon('multi_branch')
  const maxBranches = effectiveMaxBranches || user?.tenant?.max_branches || 1

  const [branches, setBranches] = useState<BranchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')

  const loadBranches = useCallback(async () => {
    setLoading(true)
    try {
      const list = await apiRequest<BranchItem[]>('/branches')
      setBranches(list)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat cabang.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBranches()
  }, [loadBranches])

  const quotaFull = branches.length >= maxBranches || (!multiBranchActive && branches.length >= 1)

  async function handleCreateBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      await apiRequest<BranchItem>('/branches', {
        method: 'POST',
        body: JSON.stringify({
          name,
          phone: phone || null,
          address: address || null,
        }),
      })
      setName('')
      setPhone('')
      setAddress('')
      setShowModal(false)
      setFeedback({ type: 'ok', text: 'Cabang baru berhasil ditambahkan.' })
      await loadBranches()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menambah cabang.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDeleteBranch(branch: BranchItem) {
    setFeedback(null)
    try {
      await apiRequest<{ status: string }>(`/branches/${branch.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `Cabang "${branch.name}" dihapus.` })
      await loadBranches()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus cabang.',
      })
    }
  }

  if (!canViewBranches) {
    return (
      <AppShell title="Cabang Farm">
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Halaman Cabang Terbatas"
          message="Peran Anda belum memiliki izin untuk melihat daftar cabang farm."
        />
      </AppShell>
    )
  }

  return (
    <AppShell title="Cabang Farm" subtitle={`Kuota ${branches.length}/${maxBranches} cabang`}>
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <section className="anim-panel-enter grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Cabang Terpakai</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-pond)]">{branches.length}</p>
          </div>
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Kuota Maksimal</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-navy-text)]">{maxBranches}</p>
          </div>
          {isOwner && (
            <div className="col-span-2 flex flex-col justify-center gap-1 lg:col-span-1">
              <button
                type="button"
                disabled={quotaFull}
                onClick={() => setShowModal(true)}
                className="pond-btn-primary flex w-full items-center justify-center px-4 text-[13px] disabled:opacity-50 lg:text-[14px]"
              >
                {quotaFull
                  ? multiBranchActive
                    ? 'Kuota Cabang Penuh'
                    : 'Butuh Add-On Multi-Cabang'
                  : '+ Tambah Cabang'}
              </button>
              {!multiBranchActive && (
                <p className="pond-meta text-center text-[var(--text-muted)]">
                  Cabang ke-2 dst. memerlukan Add-On Multi-Cabang.
                </p>
              )}
            </div>
          )}
        </section>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`pond-body rounded-[14px] border p-2.5 font-semibold ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <section>
          {loading ? (
            <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
              <CardLoadingSkeleton variant="metric" label="Menyiapkan cabang utama..." />
              <CardLoadingSkeleton variant="metric" label="Menyiapkan daftar outlet..." />
              <CardLoadingSkeleton variant="metric" label="Menyiapkan kontak cabang..." />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
              {branches.map((branch, idx) => (
                <article
                  key={branch.public_id}
                  style={getStaggerStyle(idx)}
                  className="pond-card anim-stagger-card flex flex-col justify-between p-2.5 lg:p-4"
                >
                  <div>
                    <span
                      className={`pond-chip pond-meta inline-block px-2 py-0.5 font-bold ${
                        branch.is_main
                          ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                          : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                      }`}
                    >
                      {branch.is_main ? 'Utama' : 'Cabang'}
                    </span>
                    <h2 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">{branch.name}</h2>
                    {branch.phone && (
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{branch.phone}</p>
                    )}
                    {branch.address && (
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{branch.address}</p>
                    )}
                  </div>
                  {isOwner && !branch.is_main && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBranch(branch)}
                      className="mt-2 min-h-[36px] w-full rounded-[10px] bg-[var(--danger-bg)] px-2 py-1 text-[11px] font-bold text-[var(--danger)] hover:brightness-95"
                    >
                      Hapus
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <BottomSheetModal
        open={showModal}
        title="Tambah Cabang Farm"
        onClose={() => setShowModal(false)}
      >
        <form onSubmit={(e) => void handleCreateBranch(e)} method="POST" className="space-y-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="branch_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Nama Cabang *
            </label>
            <input
              id="branch_name"
              name="name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="branch_phone" className="text-xs font-bold text-[var(--blue-navy-text)]">
              No. Telepon / WA
            </label>
            <input
              id="branch_phone"
              name="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="branch_address" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Alamat Cabang
            </label>
            <input
              id="branch_address"
              name="address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
            <GpsAddressCaptureButton
              value={address}
              onChange={(nextAddr) => setAddress(nextAddr)}
              label="Ambil Alamat GPS"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || quotaFull}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-50"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Cabang'}
          </button>
        </form>
      </BottomSheetModal>
    </AppShell>
  )
}
