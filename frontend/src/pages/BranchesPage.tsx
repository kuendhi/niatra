import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { BranchItem } from '../types/niatra'

export function BranchesPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'
  const maxBranches = user?.tenant?.max_branches ?? 1

  const [branches, setBranches] = useState<BranchItem[]>([])
  const [loading, setLoading] = useState(true)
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

        <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-2xl font-bold text-stone-900">Cabang Farm</h1>
            <span className="rounded-full bg-teal-100 px-3 py-1 text-sm font-bold text-teal-900">
              {branches.length} / {maxBranches} Cabang
            </span>
          </div>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-4 rounded-2xl border p-4 text-base font-medium ${
                feedback.type === 'ok'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {isOwner && (
            <form onSubmit={(e) => void handleCreateBranch(e)} method="POST" className="mt-5 space-y-3">
              <h2 className="text-base font-bold text-stone-800">Tambah Cabang Baru</h2>
              <div className="flex flex-col gap-1">
                <label htmlFor="branch_name" className="text-sm font-semibold text-stone-800">
                  Nama Cabang *
                </label>
                <input
                  id="branch_name"
                  name="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="branch_phone" className="text-sm font-semibold text-stone-800">
                  No. Telepon / WA
                </label>
                <input
                  id="branch_phone"
                  name="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="branch_address" className="text-sm font-semibold text-stone-800">
                  Alamat Cabang
                </label>
                <input
                  id="branch_address"
                  name="address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="min-h-12 rounded-2xl border border-stone-400 px-4 py-2 text-base"
                />
              </div>
              {quotaFull && (
                <p className="text-sm font-medium text-amber-800">
                  Kuota cabang penuh. Hubungi Admin Niatra untuk menambah kuota cabang.
                </p>
              )}
              <button
                type="submit"
                disabled={submitting || quotaFull}
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {submitting ? 'Menyimpan...' : '+ Tambah Cabang'}
              </button>
            </form>
          )}
        </section>

        <section className="space-y-3">
          {loading ? (
            <p className="text-base text-stone-600">Memuat daftar cabang...</p>
          ) : (
            branches.map((branch) => (
              <article
                key={branch.public_id}
                className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-stone-900">{branch.name}</h3>
                    {branch.phone && <p className="text-sm text-stone-600">Telp: {branch.phone}</p>}
                    {branch.address && <p className="text-sm text-stone-600">{branch.address}</p>}
                  </div>
                  {branch.is_main && (
                    <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-900">
                      Cabang Utama
                    </span>
                  )}
                </div>
                {isOwner && !branch.is_main && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteBranch(branch)}
                    className="mt-3 min-h-11 rounded-xl bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
                  >
                    Hapus Cabang
                  </button>
                )}
              </article>
            ))
          )}
        </section>
      </div>
    </main>
  )
}
