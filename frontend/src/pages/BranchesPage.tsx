import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { BranchItem } from '../types/niatra'

export function BranchesPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'
  const maxBranches = user?.tenant?.max_branches ?? 1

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

  const quotaFull = branches.length >= maxBranches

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

  return (
    <AppShell title="Cabang Farm" subtitle={`Kuota ${branches.length}/${maxBranches} cabang`}>
      <div className="flex flex-col gap-[10px] lg:gap-4">
        <section className="grid grid-cols-2 gap-2 lg:grid-cols-3 lg:gap-4">
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Cabang Terpakai</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--blue-pond)]">{branches.length}</p>
          </div>
          <div className="pond-card p-3 lg:p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">Kuota Maksimal</p>
            <p className="mt-1 text-xl font-extrabold text-[var(--blue-navy-text)]">
              {maxBranches}
            </p>
          </div>
          {isOwner && (
            <div className="col-span-2 flex items-center lg:col-span-1">
              <button
                type="button"
                disabled={quotaFull}
                onClick={() => setShowModal(true)}
                className="pond-btn-primary flex w-full items-center justify-center px-4 py-3 text-sm disabled:opacity-50 lg:text-base"
              >
                {quotaFull ? 'Kuota Cabang Penuh' : '+ Tambah Cabang'}
              </button>
            </div>
          )}
        </section>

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

        <section>
          {loading ? (
            <div className="pond-card p-4 text-sm text-[var(--text-muted)]">
              Memuat daftar cabang...
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 lg:gap-4">
              {branches.map((branch) => (
                <article
                  key={branch.public_id}
                  className="pond-card flex flex-col justify-between p-3 lg:p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span
                        className={`pond-chip px-2 py-0.5 text-[11px] font-bold ${
                          branch.is_main
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                        }`}
                      >
                        {branch.is_main ? 'Utama' : 'Cabang'}
                      </span>
                    </div>
                    <h2 className="mt-2 text-sm font-extrabold text-[var(--blue-navy-text)] lg:text-base">
                      {branch.name}
                    </h2>
                    {branch.phone && (
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{branch.phone}</p>
                    )}
                    {branch.address && (
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{branch.address}</p>
                    )}
                  </div>
                  {isOwner && !branch.is_main && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBranch(branch)}
                      className="mt-3 min-h-11 w-full rounded-[12px] bg-[var(--danger-bg)] px-3 py-2 text-xs font-bold text-[var(--danger)] hover:brightness-95"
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
          <div className="flex flex-col gap-1">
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
