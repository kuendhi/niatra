import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../services/api'
import type {
  BranchItem,
  PondWarehouseItem,
  PondWarehouseStatus,
  PondWarehouseType,
} from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { BottomSheetModal } from '../BottomSheetModal'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../GpsAddressCaptureButton'
import { VoiceMicButton } from '../VoiceMicButton'

interface BranchPondSettingsTabProps {
  isOwner: boolean
  canEditPonds: boolean
  maxBranches: number
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function BranchPondSettingsTab({
  isOwner,
  canEditPonds,
  maxBranches: propMaxBranches,
  onFeedback,
}: BranchPondSettingsTabProps) {
  const { hasAddon, maxBranches: accessMaxBranches } = useAccess()
  const multiBranchActive = hasAddon('multi_branch')
  const maxBranches = accessMaxBranches || propMaxBranches
  const [branches, setBranches] = useState<BranchItem[]>([])
  const [ponds, setPonds] = useState<PondWarehouseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('')
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'' | PondWarehouseType>('')

  // Modal Cabang
  const [branchModalOpen, setBranchModalOpen] = useState(false)
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null)
  const [branchName, setBranchName] = useState('')
  const [branchPhone, setBranchPhone] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchActive, setBranchActive] = useState(true)
  const [savingBranch, setSavingBranch] = useState(false)

  // Modal Kolam/Gudang
  const [pondModalOpen, setPondModalOpen] = useState(false)
  const [editingPond, setEditingPond] = useState<PondWarehouseItem | null>(null)
  const [pondBranchId, setPondBranchId] = useState('')
  const [pondName, setPondName] = useState('')
  const [pondType, setPondType] = useState<PondWarehouseType>('KOLAM')
  const [pondCapacity, setPondCapacity] = useState('')
  const [pondNotes, setPondNotes] = useState('')
  const [pondStatus, setPondStatus] = useState<PondWarehouseStatus>('AKTIF')
  const [savingPond, setSavingPond] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [branchRows, pondRows] = await Promise.all([
        apiRequest<BranchItem[]>('/branches'),
        apiRequest<PondWarehouseItem[]>('/ponds-warehouses'),
      ])
      setBranches(branchRows)
      setPonds(pondRows)
      setPondBranchId((prev) => prev || branchRows[0]?.public_id || '')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat cabang & kolam.',
      )
    } finally {
      setLoading(false)
    }
  }, [onFeedback])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function openAddBranch() {
    setEditingBranch(null)
    setBranchName('')
    setBranchPhone('')
    setBranchAddress('')
    setBranchActive(true)
    setBranchModalOpen(true)
  }

  function openEditBranch(branch: BranchItem) {
    setEditingBranch(branch)
    setBranchName(branch.name)
    setBranchPhone(branch.phone || '')
    setBranchAddress(branch.address || '')
    setBranchActive(branch.is_active)
    setBranchModalOpen(true)
  }

  async function handleSaveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || savingBranch) return
    setSavingBranch(true)
    try {
      if (editingBranch) {
        await apiRequest<BranchItem>(`/branches/${editingBranch.public_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: branchName.trim(),
            phone: branchPhone.trim() || null,
            address: branchAddress.trim() || null,
            is_active: branchActive,
          }),
        })
        onFeedback('ok', `Cabang "${branchName.trim()}" berhasil diperbarui.`)
      } else {
        await apiRequest<BranchItem>('/branches', {
          method: 'POST',
          body: JSON.stringify({
            name: branchName.trim(),
            phone: branchPhone.trim() || null,
            address: branchAddress.trim() || null,
          }),
        })
        onFeedback('ok', `Cabang "${branchName.trim()}" berhasil ditambahkan.`)
      }
      setBranchModalOpen(false)
      await loadData()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan cabang.',
      )
    } finally {
      setSavingBranch(false)
    }
  }

  async function handleDeleteBranch(branch: BranchItem) {
    try {
      await apiRequest<{ status: string }>(`/branches/${branch.public_id}`, {
        method: 'DELETE',
      })
      onFeedback('ok', `Cabang "${branch.name}" dihapus.`)
      await loadData()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menghapus cabang.',
      )
    }
  }

  function openAddPond() {
    setEditingPond(null)
    setPondBranchId(selectedBranchFilter || branches[0]?.public_id || '')
    setPondName('')
    setPondType(selectedTypeFilter || 'KOLAM')
    setPondCapacity('')
    setPondNotes('')
    setPondStatus('AKTIF')
    setPondModalOpen(true)
  }

  function openEditPond(item: PondWarehouseItem) {
    setEditingPond(item)
    setPondBranchId(item.branch_id)
    setPondName(item.name)
    setPondType(item.type)
    setPondCapacity(item.capacity_info || '')
    setPondNotes(item.notes || '')
    setPondStatus(item.status)
    setPondModalOpen(true)
  }

  async function handleSavePond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEditPonds || savingPond || !pondBranchId) return
    setSavingPond(true)
    try {
      const payload = {
        branch_id: pondBranchId,
        name: pondName.trim(),
        type: pondType,
        capacity_info: pondCapacity.trim() || null,
        notes: pondNotes.trim() || null,
        status: pondStatus,
      }
      if (editingPond) {
        await apiRequest<PondWarehouseItem>(`/ponds-warehouses/${editingPond.public_id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        onFeedback('ok', `"${pondName.trim()}" berhasil diperbarui.`)
      } else {
        await apiRequest<PondWarehouseItem>('/ponds-warehouses', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        onFeedback('ok', `"${pondName.trim()}" berhasil ditambahkan.`)
      }
      setPondModalOpen(false)
      await loadData()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan kolam/gudang.',
      )
    } finally {
      setSavingPond(false)
    }
  }

  async function handleDeletePond(item: PondWarehouseItem) {
    try {
      await apiRequest<{ status: string }>(`/ponds-warehouses/${item.public_id}`, {
        method: 'DELETE',
      })
      onFeedback('ok', `"${item.name}" berhasil dihapus.`)
      await loadData()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menghapus kolam/gudang.',
      )
    }
  }

  const branchNameMap = new Map(branches.map((b) => [b.public_id, b.name]))
  const filteredPonds = ponds.filter((item) => {
    if (selectedBranchFilter && item.branch_id !== selectedBranchFilter) return false
    if (selectedTypeFilter && item.type !== selectedTypeFilter) return false
    return true
  })
  const quotaFull = branches.length >= maxBranches || (!multiBranchActive && branches.length >= 1)

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan daftar cabang..." />
        <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan kolam & gudang..." />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-[8px] lg:gap-4">
      {/* Bagian Cabang */}
      <section className="pond-card p-3 lg:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">Cabang Farm</h2>
              <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                {branches.length} / {maxBranches} Cabang
              </span>
            </div>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              {multiBranchActive
                ? `Add-On Multi-Cabang aktif (${branches.length} dari ${maxBranches} kuota).`
                : 'Paket Utama termasuk 1 Cabang Utama. Cabang ke-2 dst. memerlukan Add-On Multi-Cabang.'}
            </p>
          </div>
          {isOwner && (
            <button
              type="button"
              disabled={quotaFull}
              onClick={openAddBranch}
              title={!multiBranchActive ? 'Memerlukan Add-On Multi-Cabang' : undefined}
              className="pond-btn-primary px-3 text-[12.5px] disabled:opacity-50"
            >
              {quotaFull
                ? multiBranchActive
                  ? 'Kuota Penuh'
                  : 'Butuh Add-On Multi-Cabang'
                : '+ Tambah Cabang'}
            </button>
          )}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
          {branches.map((branch) => (
            <article
              key={branch.public_id}
              className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3"
            >
              <div>
                <div className="flex flex-wrap items-center gap-1">
                  {branch.is_main && (
                    <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-1.5 py-0.5 font-bold text-white">
                      Pusat
                    </span>
                  )}
                  <span
                    className={`pond-chip pond-meta px-1.5 py-0.5 font-bold ${
                      branch.is_active
                        ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                        : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                    }`}
                  >
                    {branch.is_active ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
                <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                  {branch.name}
                </p>
                <p className="pond-meta mt-0.5 line-clamp-1 text-[var(--text-muted)]">
                  {branch.phone || 'Tanpa telepon'}
                </p>
              </div>

              {isOwner && (
                <div className="mt-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditBranch(branch)}
                    className="h-[30px] flex-1 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                  >
                    Edit
                  </button>
                  {!branch.is_main && (
                    <button
                      type="button"
                      onClick={() => handleDeleteBranch(branch)}
                      className="h-[30px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* Bagian Kolam & Gudang */}
      <section className="pond-card p-3 lg:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Kolam &amp; Gudang Pakan</h2>
            <p className="pond-meta text-[var(--text-muted)]">
              {filteredPonds.length} unit tercatat
            </p>
          </div>
          {canEditPonds && branches.length > 0 && (
            <button
              type="button"
              onClick={openAddPond}
              className="pond-btn-primary px-3 text-[12.5px]"
            >
              + Tambah Kolam / Gudang
            </button>
          )}
        </div>

        {/* Filter Cabang & Jenis */}
        <div className="no-scrollbar mt-2 flex items-center gap-[6px] overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedBranchFilter('')}
            className={`h-[30px] shrink-0 rounded-full border px-2.5 text-[12px] font-bold whitespace-nowrap ${
              selectedBranchFilter === ''
                ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
            }`}
          >
            Semua Cabang
          </button>
          {branches.map((b) => (
            <button
              key={b.public_id}
              type="button"
              onClick={() => setSelectedBranchFilter(b.public_id)}
              className={`h-[30px] shrink-0 rounded-full border px-2.5 text-[12px] font-bold whitespace-nowrap ${
                selectedBranchFilter === b.public_id
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                  : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
              }`}
            >
              {b.name}
            </button>
          ))}
        </div>

        <div className="mt-1 flex items-center gap-[6px]">
          {(['', 'KOLAM', 'GUDANG'] as const).map((t) => (
            <button
              key={t || 'ALL'}
              type="button"
              onClick={() => setSelectedTypeFilter(t)}
              className={`h-[28px] rounded-[8px] border px-2.5 text-[11.5px] font-bold ${
                selectedTypeFilter === t
                  ? 'border-[var(--blue-deep)] bg-[var(--blue-deep)] text-white'
                  : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
              }`}
            >
              {t === '' ? 'Semua Tipe' : t === 'KOLAM' ? 'Kolam Koi' : 'Gudang Pakan'}
            </button>
          ))}
        </div>

        {filteredPonds.length === 0 ? (
          <div className="mt-2.5 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3 text-center">
            <p className="pond-body text-[var(--text-muted)]">
              Belum ada kolam atau gudang pada filter ini.
            </p>
          </div>
        ) : (
          <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
            {filteredPonds.map((item) => (
              <article
                key={item.public_id}
                className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-white p-2.5 lg:p-3"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-1.5 py-0.5 font-bold text-[var(--blue-pond)]">
                      {item.type}
                    </span>
                    <span
                      className={`pond-chip pond-meta px-1.5 py-0.5 font-bold ${
                        item.status === 'AKTIF'
                          ? 'bg-[var(--blue-pond)] text-white'
                          : item.status === 'PERBAIKAN'
                            ? 'bg-[var(--warning-bg)] text-[var(--blue-navy-text)]'
                            : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                    {item.name}
                  </p>
                  <p className="pond-meta line-clamp-1 text-[var(--text-muted)]">
                    {branchNameMap.get(item.branch_id) || 'Cabang'}
                    {item.capacity_info ? ` • ${item.capacity_info}` : ''}
                  </p>
                </div>

                {canEditPonds && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditPond(item)}
                      className="h-[30px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[12px] font-bold text-[var(--blue-pond)]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePond(item)}
                      className="h-[30px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Modal Tambah/Edit Cabang */}
      <BottomSheetModal
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title={editingBranch ? 'Edit Cabang Farm' : 'Tambah Cabang Baru'}
      >
        <form onSubmit={handleSaveBranch} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nama Cabang
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={150}
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Cabang Blitar Selatan"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              No. Telepon / WA
            </label>
            <input
              type="text"
              maxLength={30}
              value={branchPhone}
              onChange={(e) => setBranchPhone(e.target.value)}
              placeholder="08123456789"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Alamat Cabang
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value.slice(0, 500))}
              placeholder="Alamat lengkap cabang..."
              className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[14px] text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)]"
            />
            <GpsAddressCaptureButton
              value={branchAddress}
              onChange={(nextAddr) => setBranchAddress(nextAddr.slice(0, 500))}
              label="Ambil Alamat GPS"
            />
          </div>
          {editingBranch && !editingBranch.is_main && (
            <label className="flex items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
              <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
                Status Cabang Aktif
              </span>
              <input
                type="checkbox"
                checked={branchActive}
                onChange={(e) => setBranchActive(e.target.checked)}
                className="h-4 w-4 accent-[var(--blue-pond)]"
              />
            </label>
          )}
          <button
            type="submit"
            disabled={savingBranch}
            className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
          >
            {savingBranch ? 'Menyimpan...' : editingBranch ? 'Simpan Perubahan' : 'Simpan Cabang'}
          </button>
        </form>
      </BottomSheetModal>

      {/* Modal Tambah/Edit Kolam/Gudang */}
      <BottomSheetModal
        open={pondModalOpen}
        onClose={() => setPondModalOpen(false)}
        title={editingPond ? 'Edit Kolam / Gudang' : 'Tambah Kolam / Gudang'}
      >
        <form onSubmit={handleSavePond} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Cabang Lokasi
            </label>
            <select
              required
              value={pondBranchId}
              onChange={(e) => setPondBranchId(e.target.value)}
              className="pond-input w-full px-3 text-[14px]"
            >
              {branches.map((b) => (
                <option key={b.public_id} value={b.public_id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Tipe Unit
              </label>
              <select
                value={pondType}
                onChange={(e) => setPondType(e.target.value as PondWarehouseType)}
                className="pond-input w-full px-2.5 text-[14px]"
              >
                <option value="KOLAM">KOLAM</option>
                <option value="GUDANG">GUDANG</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Status
              </label>
              <select
                value={pondStatus}
                onChange={(e) => setPondStatus(e.target.value as PondWarehouseStatus)}
                className="pond-input w-full px-2.5 text-[14px]"
              >
                <option value="AKTIF">AKTIF</option>
                <option value="PERBAIKAN">PERBAIKAN</option>
                <option value="NONAKTIF">NONAKTIF</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nama Kolam / Gudang
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={150}
              value={pondName}
              onChange={(e) => setPondName(e.target.value)}
              placeholder="Kolam Karantina A1"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Kapasitas (Opsional)
            </label>
            <input
              type="text"
              maxLength={150}
              value={pondCapacity}
              onChange={(e) => setPondCapacity(e.target.value)}
              placeholder="4x6m / 12.000 Liter"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              maxLength={500}
              value={pondNotes}
              onChange={(e) => setPondNotes(e.target.value.slice(0, 500))}
              placeholder="Filter vortex, siap tebar bibit"
              className="pond-input w-full px-3 text-[14px]"
            />
            <VoiceMicButton
              value={pondNotes}
              onChange={(nextVal) => setPondNotes(nextVal.slice(0, 500))}
              label="Dikte Catatan Unit"
            />
          </div>
          <button
            type="submit"
            disabled={savingPond}
            className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
          >
            {savingPond ? 'Menyimpan...' : editingPond ? 'Simpan Perubahan' : 'Simpan Unit'}
          </button>
        </form>
      </BottomSheetModal>
    </div>
  )
}
