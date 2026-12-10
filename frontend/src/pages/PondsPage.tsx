import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { VoiceMicButton } from '../components/VoiceMicButton'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type {
  BranchItem,
  PondWarehouseItem,
  PondWarehouseStatus,
  PondWarehouseType,
} from '../types/niatra'
import { useAccess } from '../utils/access'
import { getStaggerStyle } from '../utils/staggerAnimation'

export function PondsPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const pondAddonActive = hasAddon('pond_management')
  const canViewPonds = canAccess('ponds', 'view')
  const canEdit = canAccess('ponds', 'create_edit') || user?.role === 'owner'

  const [branches, setBranches] = useState<BranchItem[]>([])
  const [items, setItems] = useState<PondWarehouseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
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
    if (!pondAddonActive || !canViewPonds) {
      setLoading(false)
      return
    }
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
  }, [canViewPonds, filterBranchId, filterType, pondAddonActive])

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
      setShowModal(false)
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
  const pondCount = items.filter((i) => i.type === 'KOLAM').length
  const warehouseCount = items.filter((i) => i.type === 'GUDANG').length

  if (!pondAddonActive || !canViewPonds) {
    return (
      <AppShell title="Kolam & Gudang">
        <AccessGuardNotice
          badgeText={!pondAddonActive ? 'Add-On Diperlukan' : 'Akses Terbatas'}
          title={!pondAddonActive ? 'Add-On Manajemen Kolam Belum Aktif' : 'Akses Kolam Terbatas'}
          message={
            !pondAddonActive
              ? 'Modul Manajemen Kolam & Budidaya merupakan Add-On berbayar. Pengelolaan gudang fallback POS tetap tersedia di Pengaturan.'
              : 'Peran Anda belum memiliki izin untuk melihat halaman Kolam & Gudang.'
          }
        />
      </AppShell>
    )
  }

  return (
    <AppShell title="Kolam & Gudang" subtitle={`${pondCount} Kolam • ${warehouseCount} Gudang`}>
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <section className="anim-panel-enter grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Kolam Koi</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-pond)]">{pondCount}</p>
          </div>
          <div className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Gudang Pakan</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-deep)]">{warehouseCount}</p>
          </div>
          {canEdit && branches.length > 0 && (
            <div className="col-span-2 flex items-center lg:col-span-1">
              <button
                type="button"
                onClick={() => setShowModal(true)}
                className="pond-btn-primary flex w-full items-center justify-center px-4 text-[13px] lg:text-[14px]"
              >
                + Tambah Kolam / Gudang
              </button>
            </div>
          )}
        </section>

        <section className="pond-card p-2.5 lg:p-4">
          <search className="grid grid-cols-2 gap-[6px] lg:gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="filter_branch" className="pond-meta font-bold text-[var(--text-muted)]">
                Cabang
              </label>
              <select
                id="filter_branch"
                value={filterBranchId}
                onChange={(e) => setFilterBranchId(e.target.value)}
                className="pond-input px-2.5 py-1.5"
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
              <label htmlFor="filter_type" className="pond-meta font-bold text-[var(--text-muted)]">
                Tipe
              </label>
              <select
                id="filter_type"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as '' | PondWarehouseType)}
                className="pond-input px-2.5 py-1.5"
              >
                <option value="">Semua Tipe</option>
                <option value="KOLAM">Kolam Koi</option>
                <option value="GUDANG">Gudang Pakan</option>
              </select>
            </div>
          </search>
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
              <CardLoadingSkeleton variant="metric" label="Menyiapkan kolam..." />
              <CardLoadingSkeleton variant="metric" label="Menyiapkan gudang..." />
              <CardLoadingSkeleton variant="metric" label="Menyiapkan kapasitas..." />
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card pond-body p-3 text-[var(--text-muted)]">
              Belum ada kolam atau gudang.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
              {items.map((item, idx) => (
                <article
                  key={item.public_id}
                  style={getStaggerStyle(idx)}
                  className="pond-card anim-stagger-card flex flex-col justify-between p-2.5 lg:p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="pond-chip pond-meta bg-[var(--blue-water-bg-2)] px-2 py-0.5 font-bold text-[var(--blue-deep)]">
                        {item.type}
                      </span>
                      <span
                        className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                          item.status === 'AKTIF'
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : item.status === 'PERBAIKAN'
                              ? 'bg-[var(--warning-bg)] text-[var(--blue-navy-text)]'
                              : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <h2 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">{item.name}</h2>
                    <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                      {branchNameMap.get(item.branch_id) || '-'}
                    </p>
                    {item.capacity_info && (
                      <p className="pond-meta mt-0.5 font-semibold text-[var(--blue-deep)]">
                        {item.capacity_info}
                      </p>
                    )}
                    {item.notes && (
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{item.notes}</p>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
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
        title="Tambah Kolam / Gudang"
        onClose={() => setShowModal(false)}
      >
        <form onSubmit={(e) => void handleCreate(e)} method="POST" className="space-y-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="pond_branch" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Cabang *
            </label>
            <select
              id="pond_branch"
              name="branch_id"
              required
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="pond-input px-3 py-2"
            >
              {branches.map((b) => (
                <option key={b.public_id} value={b.public_id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-1 text-xs font-bold text-[var(--blue-navy-text)]">Tipe *</legend>
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--blue-navy-text)]">
              <input
                type="radio"
                name="type"
                value="KOLAM"
                checked={itemType === 'KOLAM'}
                onChange={() => setItemType('KOLAM')}
                className="h-5 w-5 accent-[var(--blue-pond)]"
              />
              Kolam Koi
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--blue-navy-text)]">
              <input
                type="radio"
                name="type"
                value="GUDANG"
                checked={itemType === 'GUDANG'}
                onChange={() => setItemType('GUDANG')}
                className="h-5 w-5 accent-[var(--blue-pond)]"
              />
              Gudang
            </label>
          </fieldset>

          <div className="flex flex-col gap-1">
            <label htmlFor="pond_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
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
              className="pond-input px-3 py-2"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="capacity_info" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Kapasitas (Opsional)
            </label>
            <input
              id="capacity_info"
              name="capacity_info"
              type="text"
              placeholder="Contoh: 5.000 Liter / 80 ekor"
              value={capacityInfo}
              onChange={(e) => setCapacityInfo(e.target.value)}
              className="pond-input px-3 py-2"
            />
          </div>

          <fieldset className="flex flex-wrap gap-3">
            <legend className="mb-1 text-xs font-bold text-[var(--blue-navy-text)]">Status</legend>
            {(['AKTIF', 'PERBAIKAN', 'NONAKTIF'] as const).map((st) => (
              <label
                key={st}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--blue-navy-text)]"
              >
                <input
                  type="radio"
                  name="status"
                  value={st}
                  checked={status === st}
                  onChange={() => setStatus(st)}
                  className="h-5 w-5 accent-[var(--blue-pond)]"
                />
                {st}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pond_notes" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Catatan
            </label>
            <input
              id="pond_notes"
              name="notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="pond-input px-3 py-2"
            />
            <VoiceMicButton
              value={notes}
              onChange={setNotes}
              label="Dikte Catatan Kolam"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Kolam / Gudang'}
          </button>
        </form>
      </BottomSheetModal>
    </AppShell>
  )
}
