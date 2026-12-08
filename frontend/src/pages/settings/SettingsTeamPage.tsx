import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { SignatureQrSettingsCard } from '../../components/SignatureQrSettingsCard'
import { WetSignaturePadCard } from '../../components/WetSignaturePadCard'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type {
  BranchItem,
  RbacMatrixResponse,
  RbacRoleItem,
  TeamMemberItem,
  TeamRole,
} from '../../types/niatra'

export function SettingsTeamPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  const [members, setMembers] = useState<TeamMemberItem[]>([])
  const [branches, setBranches] = useState<BranchItem[]>([])
  const [customRoles, setCustomRoles] = useState<RbacRoleItem[]>([])
  const [loading, setLoading] = useState(isOwner)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Inline Form Tambah/Edit Anggota Tim (Halaman Penuh, Non-Modal)
  const [formOpen, setFormOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<TeamMemberItem | null>(null)
  const [fullName, setFullName] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<TeamRole>('staff')
  const [customRoleId, setCustomRoleId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sigRefreshKey, setSigRefreshKey] = useState(0)

  const loadTeam = useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [teamRows, branchRows, rbacRes] = await Promise.all([
        apiRequest<TeamMemberItem[]>('/v1/settings/team'),
        apiRequest<BranchItem[]>('/branches'),
        apiRequest<RbacMatrixResponse>('/v1/settings/rbac/roles'),
      ])
      setMembers(teamRows)
      setBranches(branchRows)
      setCustomRoles(rbacRes.roles.filter((r) => !r.is_system_owner))
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat daftar tim farm.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner])

  useEffect(() => {
    void loadTeam()
  }, [loadTeam])

  function openAddMember() {
    setEditingMember(null)
    setFullName('')
    setIdentifier('')
    setPassword('')
    setRole('staff')
    setCustomRoleId(customRoles[0] ? String(customRoles[0].id) : '')
    setBranchId(branches[0]?.public_id || '')
    setIsActive(true)
    setFormOpen(true)
  }

  function openEditMember(member: TeamMemberItem) {
    setEditingMember(member)
    setFullName(member.full_name)
    setIdentifier(member.identifier)
    setPassword('')
    setRole(member.role)
    setCustomRoleId(member.custom_role_id ? String(member.custom_role_id) : '')
    setBranchId(member.branch_id || '')
    setIsActive(member.is_active)
    setFormOpen(true)
  }

  async function handleSaveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || saving) return
    setSaving(true)
    setFeedback(null)
    try {
      if (editingMember) {
        await apiRequest<TeamMemberItem>(`/v1/settings/team/${editingMember.public_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: fullName.trim(),
            role,
            custom_role_id: customRoleId ? Number(customRoleId) : 0,
            branch_id: branchId || '',
            is_active: isActive,
            ...(password.trim() ? { pin: password.trim() } : {}),
          }),
        })
        setFeedback({ type: 'ok', text: `Akun "${fullName.trim()}" berhasil diperbarui.` })
      } else {
        await apiRequest<TeamMemberItem>('/v1/settings/team', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            identifier: identifier.trim(),
            pin: password.trim(),
            role,
            custom_role_id: customRoleId ? Number(customRoleId) : null,
            branch_id: branchId || null,
          }),
        })
        setFeedback({ type: 'ok', text: `Anggota tim "${fullName.trim()}" berhasil ditambahkan.` })
      }
      setFormOpen(false)
      await loadTeam()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan anggota tim.',
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleQuickToggle(member: TeamMemberItem) {
    if (!isOwner) return
    try {
      await apiRequest<TeamMemberItem>(`/v1/settings/team/${member.public_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !member.is_active }),
      })
      setFeedback({
        type: 'ok',
        text: `${member.full_name} sekarang ${!member.is_active ? 'Aktif' : 'Dinonaktifkan'}.`,
      })
      await loadTeam()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status akun.',
      })
    }
  }

  return (
    <AppShell title="Daftar Tim" subtitle="Akun Staf & Admin Cabang">
      {!isOwner ? (
        <AccessGuardNotice
          badgeText="Khusus Pemilik (Owner)"
          title="Akses Tim Terbatas"
          message="Hanya Pemilik (Owner) yang dapat menambah, mengatur peran RBAC, atau menonaktifkan akun tim Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Daftar Tim & Hak Akses"
            subtitle="Kelola akun staf dan hubungkan ke Peran Kustom RBAC Farm Anda."
            rightSlot={
              <div className="flex flex-wrap gap-1.5">
                <Link
                  to="/app/settings/rbac"
                  className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px]"
                >
                  Atur Peran RBAC
                </Link>
                <button
                  type="button"
                  onClick={openAddMember}
                  className="pond-btn-primary min-h-[38px] px-3 text-[12.5px]"
                >
                  + Tambah Tim
                </button>
              </div>
            }
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {formOpen && (
            <form
              onSubmit={(e) => void handleSaveMember(e)}
              className="pond-card space-y-2.5 border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3 lg:p-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="pond-h2 text-[var(--blue-deep)]">
                  {editingMember ? 'Edit Anggota Tim' : 'Tambah Anggota Tim Baru'}
                </h2>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="pond-meta font-bold text-[var(--text-muted)]"
                >
                  Batal
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-bold">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Pak Slamet"
                    className="pond-input w-full px-3"
                  />
                </div>

                {!editingMember && (
                  <div>
                    <label className="mb-1 block text-[12px] font-bold">
                      Email atau Nomor HP Login
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={150}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="staf@farmkoi.id atau 0812..."
                      className="pond-input w-full px-3"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[12px] font-bold">Peran Kustom (RBAC)</label>
                  <select
                    value={customRoleId}
                    onChange={(e) => setCustomRoleId(e.target.value)}
                    className="pond-input w-full px-2.5"
                  >
                    <option value="">Bawaan Sistem (Tanpa Peran Kustom)</option>
                    {customRoles.map((cr) => (
                      <option key={cr.id} value={String(cr.id)}>
                        {cr.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-bold">Level Dasar</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as TeamRole)}
                    className="pond-input w-full px-2.5"
                  >
                    <option value="staff">Staf</option>
                    <option value="branch_admin">Admin Cabang</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-bold">Cabang Tugas</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="pond-input w-full px-2.5"
                  >
                    <option value="">Semua Cabang</option>
                    {branches.map((b) => (
                      <option key={b.public_id} value={b.public_id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-bold">
                    {editingMember
                      ? 'PIN Baru 6 Angka (Kosongkan jika tetap)'
                      : 'PIN Masuk Awal (6 Angka)'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{6}"
                    required={!editingMember}
                    maxLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Contoh: 123456"
                    className="pond-input w-full px-3 text-[15px] font-bold tracking-[0.2em]"
                  />
                </div>
              </div>

              {editingMember && (
                <label className="flex items-center justify-between rounded-[10px] border border-[var(--border)] bg-white px-3 py-2">
                  <span className="text-[12.5px] font-bold">Akun Aktif Bisa Login</span>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--blue-pond)]"
                  />
                </label>
              )}

              {editingMember && (
                <WetSignaturePadCard
                  dataTestId="team-member-wet-signature-card"
                  title={`Tanda Tangan Basah: ${editingMember.full_name}`}
                  subtitle="Digunakan saat anggota tim ini membuat transaksi/dokumen. Kosong = otomatis mengikuti pengesahan QR utama usaha."
                  signatureUrl={editingMember.signature_url}
                  signerName={editingMember.full_name}
                  signerRoleLabel={
                    editingMember.role === 'branch_admin' ? 'Admin Cabang' : 'Petugas / Staf'
                  }
                  fallbackNote="Anggota tim ini belum punya tanda tangan sendiri — dokumen otomatis memakai Tanda Tangan Basah Owner."
                  onSaveDrawn={async (dataUrl) => {
                    const updated = await apiRequest<TeamMemberItem>(
                      `/v1/settings/team/${encodeURIComponent(editingMember.public_id)}/signature/draw`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ image_data_url: dataUrl }),
                      },
                    )
                    setEditingMember(updated)
                    setSigRefreshKey((k) => k + 1)
                    await loadTeam()
                  }}
                  onUploadFile={async (file) => {
                    const formData = new FormData()
                    formData.append('file', file)
                    const updated = await apiRequest<TeamMemberItem>(
                      `/v1/settings/team/${encodeURIComponent(editingMember.public_id)}/signature`,
                      {
                        method: 'POST',
                        body: formData,
                      },
                    )
                    setEditingMember(updated)
                    setSigRefreshKey((k) => k + 1)
                    await loadTeam()
                  }}
                  onDelete={async () => {
                    const updated = await apiRequest<TeamMemberItem>(
                      `/v1/settings/team/${encodeURIComponent(editingMember.public_id)}/signature`,
                      { method: 'DELETE' },
                    )
                    setEditingMember(updated)
                    setSigRefreshKey((k) => k + 1)
                    await loadTeam()
                  }}
                />
              )}

              <button
                type="submit"
                disabled={saving}
                className="pond-btn-primary w-full min-h-[44px] text-[13.5px] disabled:opacity-60 sm:w-auto sm:px-5"
              >
                {saving ? 'Menyimpan...' : editingMember ? 'Simpan Perubahan' : 'Buat Akun Tim'}
              </button>
            </form>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan daftar tim..." />
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan akses cabang..." />
            </div>
          ) : members.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Belum ada anggota tim yang ditambahkan.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
              {members.map((m) => (
                <article
                  key={m.public_id}
                  className="pond-card flex flex-col justify-between p-2.5 lg:p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span
                        className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                          m.custom_role_name
                            ? 'bg-[var(--blue-pond)] text-white'
                            : m.role === 'branch_admin'
                              ? 'bg-[var(--blue-deep)] text-white'
                              : 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                        }`}
                      >
                        {m.custom_role_name || (m.role === 'branch_admin' ? 'Admin Cabang' : 'Staf')}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleQuickToggle(m)}
                        className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                          m.is_active
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                        }`}
                      >
                        {m.is_active ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </div>
                    <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                      {m.full_name}
                    </p>
                    <p className="pond-meta line-clamp-1 font-medium text-[var(--text-muted)]">
                      {m.identifier}
                    </p>
                    <p className="pond-meta mt-0.5 text-[var(--blue-deep)]">
                      Cabang: {m.branch_name || 'Semua Cabang'}
                    </p>
                    <p className="mt-1 inline-flex items-center rounded-full bg-[#E6F4FB] px-2 py-0.5 text-[10.5px] font-bold text-[#0A6EBD]">
                      {m.signature_url
                        ? 'Tanda Tangan Pribadi (QR)'
                        : 'Ikut Pengesahan Usaha (QR)'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => openEditMember(m)}
                    className="mt-2.5 min-h-[44px] w-full rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                  >
                    Ubah / Atur TTD &amp; PIN
                  </button>
                </article>
              ))}
            </div>
          )}

          <SignatureQrSettingsCard
            refreshTrigger={sigRefreshKey}
            showProfileLink
            onSelectStaffById={(pubId) => {
              const found = members.find((item) => item.public_id === pubId)
              if (found) {
                openEditMember(found)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }
            }}
          />
        </div>
      )}
    </AppShell>
  )
}
