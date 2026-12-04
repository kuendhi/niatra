import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type {
  BranchItem,
  PondWarehouseItem,
  PondWarehouseStatus,
  PondWarehouseType,
} from '../types/niatra'

export function PondsPage() {
  const { user } = useAuth()
  const canEdit = user?.role === 'owner' || user?.role === 'branch_admin'

  const [branches, setBranches] = useState<BranchItem[]>([])
  const [items, setItems] = useState<PondWarehouseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Filter
  const [filterBranchId, setFilterBranchId] = useState('')
  const [filterType, setFilterType] = useState<'' | PondWarehouseType>('')

  // Form Tambah
  const [branchId, setBranchId] = useState('')
  const [name, setName] = useState('')
  const [itemType, setItemType] = useState<PondWarehouseType>('KOLAM')
  const [capacityInfo, setCapacityInfo] = useState('')
  const [notes, setNotes] = useState('')
  const [status, setStatus] = useState<PondWarehouseStatus>('AKTIF')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (filterBranchId) params.set('branch_id', filterBranchId)
      if (filterType) params.set('type', filterType)
      const query = params.toString() ? `?${params.toString()}` : ''

      const [branchList, pondList] = await Promise.all([
        apiRequest<BranchItem[]>('/branches'),
        apiRequest<PondWarehouseItem[]>(`/ponds-warehouses${query}`),
      ])
      setBranches(branchList)
      setItems(pondList)
      setBranchId((prev) => prev || branchList[0]?.public_id || '')
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat kolam dan gudang.',
      })
    } finally {
      setLoading(false)
    }
  }, [filterBranchId, filterType])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || submitting || !branchId) return
    setSubmitting(true)
    setFeedback(null)

    try {
      await apiRequest<PondWarehouseItem>('/ponds-warehouses', {
        method: 'POST',
        body: JSON.stringify({
          branch_id: branchId,
          name,
          type: itemType,
          capacity_info: capacityInfo || null,
          notes: notes || null,
          status,
        }),
      })
      setName('')
      setCapacityInfo('')
      setNotes('')
      setFeedback({ type: 'ok', text: 'Kolam/Gudang baru berhasil ditambahkan.' })
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menambah data.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(item: PondWarehouseItem) {
    setFeedback(null)
    try {
      await apiRequest<{ status: string }>(`/ponds-warehouses/${item.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `"${item.name}" berhasil dihapus.` })
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus data.',
      })
    }
  }

  const branchNameMap = new Map(branches.map((b) => [b.public_id, b.name]))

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
          <h1 className="text-2xl font-bold text-stone-900">Kolam &amp; Gudang</h1>

          <search className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="filter_branch" className="text-sm font-semibold text-stone-700">
                Filter Cabang
              </label>
              <select
                id="filter_branch"
                value={filterBranchId}
                onChange={(e) => setFilterBranchId(e.target.value)}
                className="min-h-12 rounded-xl border border-stone-400 bg-white px-3 py-2 text-base"
              >
                <option value="">Semua Cabang</option>
                {branches.map((b) => (
                  <option key={b.public_id} value={b.public_id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="filter_type" className="text-sm font-semibold text-stone-700">
                Filter Tipe
              </label>
              <select
                id="filter_type"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as '' | PondWarehouseType)}
                className="min-h-12 rounded-xl border border-stone-400 bg-white px-3 py-2 text-base"
              >
                <option value="">Semua Tipe</option>
                <option value="KOLAM">Kolam Koi</option>
                <option value="GUDANG">Gudang Pakan/Alat</option>
              </select>
            </div>
          </search>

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

          {canEdit && branches.length > 0 && (
            <form onSubmit={(e) => void handleCreate(e)} method="POST" className="mt-5 space-y-4">
              <h2 className="text-base font-bold text-stone-900">Tambah Kolam / Gudang</h2>

              <div className="flex flex-col gap-1">
                <label htmlFor="pond_branch" className="text-sm font-semibold text-stone-800">
                  Cabang *
                </label>
                <select
                  id="pond_branch"
                  name="branch_id"
                  required
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 bg-white px-3 py-2 text-base"
                >
                  {branches.map((b) => (
                    <option key={b.public_id} value={b.public_id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset className="flex flex-wrap gap-4">
                <legend className="mb-1 text-sm font-semibold text-stone-800">Tipe *</legend>
                <label className="inline-flex items-center gap-2 text-base font-medium text-stone-800">
                  <input
                    type="radio"
                    name="type"
                    value="KOLAM"
                    checked={itemType === 'KOLAM'}
                    onChange={() => setItemType('KOLAM')}
                    className="h-5 w-5 accent-teal-700"
                  />
                  Kolam Koi
                </label>
                <label className="inline-flex items-center gap-2 text-base font-medium text-stone-800">
                  <input
                    type="radio"
                    name="type"
                    value="GUDANG"
                    checked={itemType === 'GUDANG'}
                    onChange={() => setItemType('GUDANG')}
                    className="h-5 w-5 accent-teal-700"
                  />
                  Gudang
                </label>
              </fieldset>

              <div className="flex flex-col gap-1">
                <label htmlFor="pond_name" className="text-sm font-semibold text-stone-800">
                  Nama Kolam / Gudang *
                </label>
                <input
                  id="pond_name"
                  name="name"
                  type="text"
                  required
                  placeholder="Contoh: Kolam Karantina 1"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="capacity_info" className="text-sm font-semibold text-stone-800">
                  Kapasitas (Opsional)
                </label>
                <input
                  id="capacity_info"
                  name="capacity_info"
                  type="text"
                  placeholder="Contoh: 5.000 Liter / 80 ekor"
                  value={capacityInfo}
                  onChange={(e) => setCapacityInfo(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>

              <fieldset className="flex flex-wrap gap-4">
                <legend className="mb-1 text-sm font-semibold text-stone-800">Status</legend>
                {(['AKTIF', 'PERBAIKAN', 'NONAKTIF'] as const).map((st) => (
                  <label
                    key={st}
                    className="inline-flex items-center gap-2 text-sm font-medium text-stone-800"
                  >
                    <input
                      type="radio"
                      name="status"
                      value={st}
                      checked={status === st}
                      onChange={() => setStatus(st)}
                      className="h-5 w-5 accent-teal-700"
                    />
                    {st}
                  </label>
                ))}
              </fieldset>

              <div className="flex flex-col gap-1">
                <label htmlFor="pond_notes" className="text-sm font-semibold text-stone-800">
                  Catatan
                </label>
                <input
                  id="pond_notes"
                  name="notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-12 rounded-xl border border-stone-400 px-3 py-2 text-base"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-5 py-3 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {submitting ? 'Menyimpan...' : '+ Simpan Kolam / Gudang'}
              </button>
            </form>
          )}
        </section>

        <section className="space-y-3">
          {loading ? (
            <p className="text-base text-stone-600">Memuat data...</p>
          ) : items.length === 0 ? (
            <p className="rounded-2xl border border-stone-200 bg-white p-5 text-base text-stone-600">
              Belum ada kolam atau gudang.
            </p>
          ) : (
            items.map((item) => (
              <article
                key={item.public_id}
                className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block rounded-lg bg-stone-100 px-2.5 py-0.5 text-xs font-bold text-stone-700">
                      {item.type}
                    </span>
                    <h3 className="mt-1 text-lg font-bold text-stone-900">{item.name}</h3>
                    <p className="text-sm text-stone-600">
                      Cabang: {branchNameMap.get(item.branch_id) || '-'}
                    </p>
                    {item.capacity_info && (
                      <p className="text-sm text-stone-600">Kapasitas: {item.capacity_info}</p>
                    )}
                    {item.notes && <p className="text-sm text-stone-500">{item.notes}</p>}
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      item.status === 'AKTIF'
                        ? 'bg-emerald-100 text-emerald-800'
                        : item.status === 'PERBAIKAN'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    className="mt-3 min-h-11 rounded-xl bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
                  >
                    Hapus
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
