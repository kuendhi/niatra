import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type {
  BranchItem,
  PondWarehouseItem,
  PondWarehouseStatus,
  PondWarehouseType,
} from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import { getBrandInitials, resolveOutletOrVendorLogoUrl } from '../../utils/media'

export function SettingsBranchesPage() {
  const { user, refreshUser } = useAuth()
  const { canAccess, hasAddon, maxBranches: accessMaxBranches } = useAccess()
  const canViewSettings = canAccess('settings', 'view')
  const isOwner = user?.role === 'owner'
  const canEditPonds = canAccess('settings', 'create_edit') || user?.role === 'branch_admin'
  const multiBranchActive = hasAddon('multi_branch')
  const maxBranches = accessMaxBranches || user?.tenant?.max_branches || 1

  const [branches, setBranches] = useState<BranchItem[]>([])
  const [ponds, setPonds] = useState<PondWarehouseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('')
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'' | PondWarehouseType>('')

  // Form Inline Cabang
  const [branchFormOpen, setBranchFormOpen] = useState(false)
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null)
  const [branchName, setBranchName] = useState('')
  const [branchPhone, setBranchPhone] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchActive, setBranchActive] = useState(true)
  const [branchBiometricMode, setBranchBiometricMode] = useState<'inherit' | 'enabled' | 'disabled'>('inherit')
  const [branchLogoUrl, setBranchLogoUrl] = useState<string | null>(null)
  const [uploadingBranchLogo, setUploadingBranchLogo] = useState(false)
  const [savingBranch, setSavingBranch] = useState(false)

  // Form Inline Kolam/Gudang
  const [pondFormOpen, setPondFormOpen] = useState(false)
  const [editingPond, setEditingPond] = useState<PondWarehouseItem | null>(null)
  const [pondBranchId, setPondBranchId] = useState('')
  const [pondName, setPondName] = useState('')
  const [pondType, setPondType] = useState<PondWarehouseType>('KOLAM')
  const [pondCapacity, setPondCapacity] = useState('')
  const [pondNotes, setPondNotes] = useState('')
  const [pondStatus, setPondStatus] = useState<PondWarehouseStatus>('AKTIF')
  const [savingPond, setSavingPond] = useState(false)

  const loadData = useCallback(async () => {
    if (!canViewSettings) {
      setLoading(false)
      return
    }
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
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat cabang & kolam.',
      })
    } finally {
      setLoading(false)
    }
  }, [canViewSettings])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function openAddBranch() {
    setEditingBranch(null)
    setBranchName('')
    setBranchPhone('')
    setBranchAddress('')
    setBranchActive(true)
    setBranchBiometricMode('inherit')
    setBranchLogoUrl(null)
    setBranchFormOpen(true)
  }

  function openEditBranch(branch: BranchItem) {
    setEditingBranch(branch)
    setBranchName(branch.name)
    setBranchPhone(branch.phone || '')
    setBranchAddress(branch.address || '')
    setBranchActive(branch.is_active)
    setBranchLogoUrl(branch.logo_url || null)
    setBranchBiometricMode(
      branch.biometric_login_enabled === true
        ? 'enabled'
        : branch.biometric_login_enabled === false
          ? 'disabled'
          : 'inherit',
    )
    setBranchFormOpen(true)
  }

  async function handleSaveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || savingBranch) return
    setSavingBranch(true)
    setFeedback(null)
    try {
      if (editingBranch) {
        const bioVal =
          branchBiometricMode === 'enabled'
            ? true
            : branchBiometricMode === 'disabled'
              ? false
              : null
        await apiRequest<BranchItem>(`/branches/${editingBranch.public_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: branchName.trim(),
            phone: branchPhone.trim() || null,
            address: branchAddress.trim() || null,
            is_active: branchActive,
            biometric_login_enabled: bioVal,
          }),
        })
        await refreshUser(true)
        setFeedback({ type: 'ok', text: `Cabang "${branchName.trim()}" berhasil diperbarui.` })
      } else {
        await apiRequest<BranchItem>('/branches', {
          method: 'POST',
          body: JSON.stringify({
            name: branchName.trim(),
            phone: branchPhone.trim() || null,
            address: branchAddress.trim() || null,
          }),
        })
        setFeedback({ type: 'ok', text: `Cabang "${branchName.trim()}" berhasil ditambahkan.` })
      }
      setBranchFormOpen(false)
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan cabang.',
      })
    } finally {
      setSavingBranch(false)
    }
  }

  async function handleDeleteBranch(branch: BranchItem) {
    try {
      await apiRequest<{ status: string }>(`/branches/${branch.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `Cabang "${branch.name}" dihapus.` })
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus cabang.',
      })
    }
  }

  async function handleBranchLogoUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !isOwner || !editingBranch || uploadingBranchLogo) return
    setUploadingBranchLogo(true)
    setFeedback({ type: 'ok', text: 'Mengompresi & menyimpan logo outlet...' })
    try {
      const fd = new FormData()
      fd.append('file', file)
      const updated = await apiRequest<BranchItem>(
        `/branches/${editingBranch.public_id}/logo`,
        {
          method: 'POST',
          body: fd,
        },
      )
      const busted = updated.logo_url
        ? `${updated.logo_url}${updated.logo_url.includes('?') ? '&' : '?'}t=${Date.now()}`
        : null
      setBranchLogoUrl(busted)
      setEditingBranch((prev) => (prev ? { ...prev, logo_url: busted } : prev))
      await Promise.all([loadData(), refreshUser(true)])
      setFeedback({ type: 'ok', text: `Logo outlet "${editingBranch.name}" berhasil disimpan.` })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengunggah logo outlet.',
      })
    } finally {
      setUploadingBranchLogo(false)
    }
  }

  async function handleBranchLogoReset() {
    if (!isOwner || !editingBranch || uploadingBranchLogo) return
    setUploadingBranchLogo(true)
    try {
      await apiRequest<BranchItem>(`/branches/${editingBranch.public_id}/logo`, {
        method: 'DELETE',
      })
      setBranchLogoUrl(null)
      setEditingBranch((prev) => (prev ? { ...prev, logo_url: null } : prev))
      await Promise.all([loadData(), refreshUser(true)])
      setFeedback({
        type: 'ok',
        text: `Logo outlet "${editingBranch.name}" dikembalikan ke Logo Farm Utama.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengatur ulang logo outlet.',
      })
    } finally {
      setUploadingBranchLogo(false)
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
    setPondFormOpen(true)
  }

  function openEditPond(item: PondWarehouseItem) {
    setEditingPond(item)
    setPondBranchId(item.branch_id)
    setPondName(item.name)
    setPondType(item.type)
    setPondCapacity(item.capacity_info || '')
    setPondNotes(item.notes || '')
    setPondStatus(item.status)
    setPondFormOpen(true)
  }

  async function handleSavePond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEditPonds || savingPond || !pondBranchId) return
    setSavingPond(true)
    setFeedback(null)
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
        setFeedback({ type: 'ok', text: `"${pondName.trim()}" berhasil diperbarui.` })
      } else {
        await apiRequest<PondWarehouseItem>('/ponds-warehouses', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setFeedback({ type: 'ok', text: `"${pondName.trim()}" berhasil ditambahkan.` })
      }
      setPondFormOpen(false)
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan kolam/gudang.',
      })
    } finally {
      setSavingPond(false)
    }
  }

  async function handleDeletePond(item: PondWarehouseItem) {
    try {
      await apiRequest<{ status: string }>(`/ponds-warehouses/${item.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `"${item.name}" berhasil dihapus.` })
      await loadData()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus kolam/gudang.',
      })
    }
  }

  const branchNameMap = new Map(branches.map((b) => [b.public_id, b.name]))
  const filteredPonds = ponds.filter((item) => {
    if (selectedBranchFilter && item.branch_id !== selectedBranchFilter) return false
    if (selectedTypeFilter && item.type !== selectedTypeFilter) return false
    return true
  })
  const quotaFull = branches.length >= maxBranches || (!multiBranchActive && branches.length >= 1)
  const modeLabels = getBusinessModeConfig(user?.tenant?.business_mode).menuLabels

  return (
    <AppShell title={modeLabels.branchesAndPondsMenu} subtitle={`Lokasi Usaha & ${modeLabels.warehouseMenu}`}>
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title={`Pengaturan ${modeLabels.branchesAndPondsMenu} Terkunci`}
          message="Peran Anda belum memiliki izin untuk membuka Pengaturan Usaha."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title={modeLabels.branchesAndPondsMenu}
            subtitle={`Kelola cabang sesuai kuota paket dan daftar ${modeLabels.pondMenu.toLowerCase()} serta ${modeLabels.warehouseMenu.toLowerCase()}.`}
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan daftar cabang..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan kolam & gudang..." />
            </div>
          ) : (
            <>
              {/* Cabang Farm */}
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
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={quotaFull}
                        onClick={openAddBranch}
                        className="pond-btn-primary min-h-[44px] px-3 text-[12.5px] disabled:opacity-50"
                      >
                        {quotaFull
                          ? multiBranchActive
                            ? 'Kuota Penuh'
                            : 'Butuh Add-On Multi-Cabang'
                          : '+ Tambah Cabang'}
                      </button>
                      {(!multiBranchActive || quotaFull) && (
                        <Link
                          to="/app/settings/addons"
                          className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                        >
                          Belanja Add-On
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                {/* Form Inline Cabang (Halaman Penuh, Non-Modal) */}
                {branchFormOpen && (
                  <form
                    onSubmit={(e) => void handleSaveBranch(e)}
                    className="mt-3 rounded-[14px] border border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="pond-h2 text-[var(--blue-deep)]">
                        {editingBranch ? 'Edit Cabang Farm' : 'Tambah Cabang Baru'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setBranchFormOpen(false)}
                        className="pond-meta font-bold text-[var(--text-muted)]"
                      >
                        Batal
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Nama Cabang</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={150}
                          value={branchName}
                          onChange={(e) => setBranchName(e.target.value)}
                          placeholder="Cabang Blitar Selatan"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">No. Telepon / WA</label>
                        <input
                          type="text"
                          maxLength={30}
                          value={branchPhone}
                          onChange={(e) => setBranchPhone(e.target.value)}
                          placeholder="08123456789"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <label className="block text-[12px] font-bold">Alamat Cabang</label>
                        <textarea
                          rows={2}
                          maxLength={500}
                          value={branchAddress}
                          onChange={(e) => setBranchAddress(e.target.value.slice(0, 500))}
                          className="w-full rounded-[12px] border border-[var(--border)] bg-white px-3 py-2 text-[13px]"
                        />
                        <GpsAddressCaptureButton
                          value={branchAddress}
                          onChange={(nextAddr) => setBranchAddress(nextAddr.slice(0, 500))}
                          label="Ambil Alamat GPS"
                        />
                      </div>
                    </div>
                    {editingBranch && (
                      <div className="space-y-2 rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            {resolveOutletOrVendorLogoUrl({
                              branchLogoUrl,
                              tenantLogoUrl: user?.tenant?.logo_url,
                            }) ? (
                              <img
                                src={resolveOutletOrVendorLogoUrl({
                                  branchLogoUrl,
                                  tenantLogoUrl: user?.tenant?.logo_url,
                                })}
                                alt={branchName || editingBranch.name}
                                className="h-12 w-12 shrink-0 rounded-[8px] border border-[#D6EBF7] bg-white p-0.5 object-contain"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[8px] bg-[#063A5E] text-[14px] font-extrabold text-white">
                                {getBrandInitials(branchName || editingBranch.name)}
                              </div>
                            )}
                            <div>
                              <p className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                                Logo Outlet / Cabang Ini (Kop A4 &amp; Nota)
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {branchLogoUrl
                                  ? 'Memakai logo khusus outlet ini.'
                                  : 'Belum ada logo khusus — otomatis pakai Logo Farm Utama.'}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D5ECFA]">
                              {uploadingBranchLogo ? 'Mengunggah...' : branchLogoUrl ? 'Ganti Logo' : '+ Upload Logo'}
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/*"
                                onChange={(e) => void handleBranchLogoUpload(e)}
                                disabled={uploadingBranchLogo}
                                className="hidden"
                              />
                            </label>
                            {branchLogoUrl && (
                              <button
                                type="button"
                                onClick={() => void handleBranchLogoReset()}
                                disabled={uploadingBranchLogo}
                                className="min-h-[40px] rounded-[10px] border border-[#B91C1C]/30 bg-[#FEF2F2] px-2.5 text-[11.5px] font-bold text-[#991B1B]"
                              >
                                Pakai Logo Utama
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                    {editingBranch && (
                      <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                        <label
                          htmlFor="branch-biometric-select"
                          className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]"
                        >
                          Login Sidik Jari Android (Outlet Ini)
                        </label>
                        <select
                          id="branch-biometric-select"
                          value={branchBiometricMode}
                          onChange={(e) =>
                            setBranchBiometricMode(
                              e.target.value as 'inherit' | 'enabled' | 'disabled',
                            )
                          }
                          className="pond-input min-h-[42px] w-full px-2.5 text-[12.5px] font-semibold"
                        >
                          <option value="inherit">Ikut Pengaturan Farm Utama (Owner)</option>
                          <option value="enabled">Aktifkan Sidik Jari di Outlet Ini</option>
                          <option value="disabled">Nonaktifkan Sidik Jari di Outlet Ini</option>
                        </select>
                      </div>
                    )}
                    {editingBranch && !editingBranch.is_main && (
                      <label className="flex items-center justify-between rounded-[10px] border border-[var(--border)] bg-white px-3 py-2">
                        <span className="text-[12.5px] font-bold">Status Cabang Aktif</span>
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
                      className="pond-btn-primary w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
                    >
                      {savingBranch ? 'Menyimpan...' : editingBranch ? 'Simpan Perubahan' : 'Simpan Cabang'}
                    </button>
                  </form>
                )}

                <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
                  {branches.map((branch) => (
                    <article
                      key={branch.public_id}
                      className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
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
                          {resolveOutletOrVendorLogoUrl({
                            branchLogoUrl: branch.logo_url,
                            tenantLogoUrl: user?.tenant?.logo_url,
                          }) && (
                            <img
                              src={resolveOutletOrVendorLogoUrl({
                                branchLogoUrl: branch.logo_url,
                                tenantLogoUrl: user?.tenant?.logo_url,
                              })}
                              alt={branch.name}
                              className="h-8 w-8 shrink-0 rounded-[6px] border border-[#D6EBF7] bg-white p-0.5 object-contain"
                            />
                          )}
                        </div>
                        <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                          {branch.name}
                        </p>
                        <p className="pond-meta mt-0.5 line-clamp-1 text-[var(--text-muted)]">
                          {branch.phone || 'Tanpa telepon'}
                        </p>
                        <p className="pond-meta mt-0.5 text-[var(--blue-pond)]">
                          Sidik Jari:{' '}
                          {branch.biometric_login_enabled === true
                            ? 'Aktif Khusus Outlet'
                            : branch.biometric_login_enabled === false
                              ? 'Nonaktif di Outlet'
                              : 'Ikut Pengaturan Farm'}
                        </p>
                      </div>

                      {isOwner && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditBranch(branch)}
                            className="h-[32px] flex-1 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                          >
                            Edit
                          </button>
                          {!branch.is_main && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteBranch(branch)}
                              className="h-[32px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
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

              {/* Kolam & Gudang */}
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

                {/* Form Inline Kolam/Gudang (Halaman Penuh, Non-Modal) */}
                {pondFormOpen && (
                  <form
                    onSubmit={(e) => void handleSavePond(e)}
                    className="mt-3 rounded-[14px] border border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="pond-h2 text-[var(--blue-deep)]">
                        {editingPond ? 'Edit Kolam / Gudang' : 'Tambah Kolam / Gudang'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setPondFormOpen(false)}
                        className="pond-meta font-bold text-[var(--text-muted)]"
                      >
                        Batal
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Cabang Lokasi</label>
                        <select
                          required
                          value={pondBranchId}
                          onChange={(e) => setPondBranchId(e.target.value)}
                          className="pond-input w-full px-3"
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
                          <label className="mb-1 block text-[12px] font-bold">Tipe Unit</label>
                          <select
                            value={pondType}
                            onChange={(e) => setPondType(e.target.value as PondWarehouseType)}
                            className="pond-input w-full px-2.5"
                          >
                            <option value="KOLAM">KOLAM</option>
                            <option value="GUDANG">GUDANG</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-bold">Status</label>
                          <select
                            value={pondStatus}
                            onChange={(e) => setPondStatus(e.target.value as PondWarehouseStatus)}
                            className="pond-input w-full px-2.5"
                          >
                            <option value="AKTIF">AKTIF</option>
                            <option value="PERBAIKAN">PERBAIKAN</option>
                            <option value="NONAKTIF">NONAKTIF</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Nama Kolam / Gudang</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={150}
                          value={pondName}
                          onChange={(e) => setPondName(e.target.value)}
                          placeholder="Kolam Karantina A1"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Kapasitas (Opsional)</label>
                        <input
                          type="text"
                          maxLength={150}
                          value={pondCapacity}
                          onChange={(e) => setPondCapacity(e.target.value)}
                          placeholder="4x6m / 12.000 Liter"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5 sm:col-span-2">
                        <label className="block text-[12px] font-bold">Catatan (Opsional)</label>
                        <input
                          type="text"
                          maxLength={500}
                          value={pondNotes}
                          onChange={(e) => setPondNotes(e.target.value.slice(0, 500))}
                          placeholder="Filter vortex, siap tebar bibit"
                          className="pond-input w-full px-3"
                        />
                        <VoiceMicButton
                          value={pondNotes}
                          onChange={(nextVal) => setPondNotes(nextVal.slice(0, 500))}
                          label="Dikte Catatan Unit"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={savingPond}
                      className="pond-btn-primary w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
                    >
                      {savingPond ? 'Menyimpan...' : editingPond ? 'Simpan Perubahan' : 'Simpan Unit'}
                    </button>
                  </form>
                )}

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
                              className="h-[32px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[12px] font-bold text-[var(--blue-pond)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePond(item)}
                              className="h-[32px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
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
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
