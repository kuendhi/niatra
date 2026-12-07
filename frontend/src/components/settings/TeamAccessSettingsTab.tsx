import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../services/api'
import type {
  BranchItem,
  RbacMatrixResponse,
  RbacRoleItem,
  TeamMemberItem,
  TeamRole,
} from '../../types/niatra'
import { BottomSheetModal } from '../BottomSheetModal'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import { RbacAutoSavePanel } from './RbacAutoSavePanel'
import { getStaggerStyle } from '../../utils/staggerAnimation'

type TeamSubTab = 'members' | 'rbac'

interface TeamAccessSettingsTabProps {
  isOwner: boolean
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function TeamAccessSettingsTab({ isOwner, onFeedback }: TeamAccessSettingsTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<TeamSubTab>('members')
  const [members, setMembers] = useState<TeamMemberItem[]>([])
  const [branches, setBranches] = useState<BranchItem[]>([])
  const [customRoles, setCustomRoles] = useState<RbacRoleItem[]>([])
  const [loading, setLoading] = useState(true)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<TeamMemberItem | null>(null)
  const [fullName, setFullName] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<TeamRole>('staff')
  const [customRoleId, setCustomRoleId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)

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
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat daftar tim farm.',
      )
    } finally {
      setLoading(false)
    }
  }, [isOwner, onFeedback])

  useEffect(() => {
    void loadTeam()
  }, [loadTeam])

  const handleRolesChanged = useCallback((nextRoles: RbacRoleItem[]) => {
    setCustomRoles(nextRoles.filter((r) => !r.is_system_owner))
  }, [])

  function openAddMember() {
    setEditingMember(null)
    setFullName('')
    setIdentifier('')
    setPassword('')
    setRole('staff')
    setCustomRoleId(customRoles[0] ? String(customRoles[0].id) : '')
    setBranchId(branches[0]?.public_id || '')
    setIsActive(true)
    setModalOpen(true)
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
    setModalOpen(true)
  }

  async function handleSaveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || saving) return
    setSaving(true)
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
            ...(password.trim() ? { password: password.trim() } : {}),
          }),
        })
        onFeedback('ok', `Akun "${fullName.trim()}" berhasil diperbarui.`)
      } else {
        await apiRequest<TeamMemberItem>('/v1/settings/team', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            identifier: identifier.trim(),
            password,
            role,
            custom_role_id: customRoleId ? Number(customRoleId) : null,
            branch_id: branchId || null,
          }),
        })
        onFeedback('ok', `Anggota tim "${fullName.trim()}" berhasil ditambahkan.`)
      }
      setModalOpen(false)
      await loadTeam()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan anggota tim.',
      )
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
      onFeedback(
        'ok',
        `${member.full_name} sekarang ${!member.is_active ? 'Aktif' : 'Dinonaktifkan'}.`,
      )
      await loadTeam()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal mengubah status akun.',
      )
    }
  }

  if (!isOwner) {
    return (
      <section className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-4">
        <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
          Khusus Pemilik (Owner)
        </span>
        <h2 className="pond-h2 mt-2 text-[var(--blue-navy-text)]">Akses Tim Terbatas</h2>
        <p className="pond-body mt-1 text-[var(--blue-deep)]">
          Hanya Pemilik (Owner) yang dapat menambah, mengatur peran RBAC, atau menonaktifkan akun
          tim Farm.
        </p>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-[8px] lg:gap-4">
      {/* 2 Sub-Pill Horizontal Compact: Daftar Tim & Peran & Akses (RBAC) */}
      <div
        role="tablist"
        aria-label="Submenu Tim dan RBAC"
        className="no-scrollbar flex items-center gap-[6px] overflow-x-auto pb-0.5"
      >
        {(
          [
            { id: 'members', label: 'Daftar Tim' },
            { id: 'rbac', label: 'Peran & Akses (RBAC)' },
          ] as const
        ).map((pill) => {
          const active = activeSubTab === pill.id
          return (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(pill.id)}
              className={`relative flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold whitespace-nowrap transition ${
                active
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                  : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)] hover:border-[var(--blue-pond)]/40'
              }`}
            >
              {active && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white" />}
              {pill.label}
            </button>
          )
        })}
      </div>

      {activeSubTab === 'rbac' ? (
        <RbacAutoSavePanel onFeedback={onFeedback} onRolesChanged={handleRolesChanged} />
      ) : (
        <section className="pond-card p-3 lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">Tim &amp; Hak Akses Cabang</h2>
              <p className="pond-meta text-[var(--text-muted)]">
                Kelola akun staf dan hubungkan ke Peran Kustom RBAC Farm Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddMember}
              className="pond-btn-primary px-3 text-[12.5px]"
            >
              + Tambah Tim
            </button>
          </div>

          {loading ? (
            <div className="mt-3 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan daftar tim..." />
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan akses cabang..." />
            </div>
          ) : members.length === 0 ? (
            <div className="mt-3 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--blue-water-bg-2)] p-4 text-center">
              <p className="pond-body text-[var(--text-muted)]">
                Belum ada anggota tim yang ditambahkan.
              </p>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
              {members.map((m, idx) => (
                <article
                  key={m.public_id}
                  style={getStaggerStyle(idx)}
                  className="anim-stagger-card flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {m.custom_role_name ? (
                          <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
                            {m.custom_role_name}
                          </span>
                        ) : (
                          <span
                            className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                              m.role === 'branch_admin'
                                ? 'bg-[var(--blue-deep)] text-white'
                                : 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            }`}
                          >
                            {m.role === 'branch_admin' ? 'Admin Cabang' : 'Staf'}
                          </span>
                        )}
                      </div>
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
                  </div>

                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditMember(m)}
                      className="h-[32px] flex-1 rounded-[10px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
                    >
                      Edit / Reset Sandi
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <BottomSheetModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingMember ? 'Edit Anggota Tim' : 'Tambah Anggota Tim Baru'}
      >
        <form onSubmit={(e) => void handleSaveMember(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nama Lengkap
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={150}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Pak Slamet"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>

          {!editingMember && (
            <div>
              <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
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
                className="pond-input w-full px-3 text-[14px]"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Peran Kustom (RBAC)
            </label>
            <select
              value={customRoleId}
              onChange={(e) => setCustomRoleId(e.target.value)}
              className="pond-input w-full px-2.5 text-[14px]"
            >
              <option value="">Bawaan Sistem (Tanpa Peran Kustom)</option>
              {customRoles.map((cr) => (
                <option key={cr.id} value={String(cr.id)}>
                  {cr.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Level Dasar
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as TeamRole)}
                className="pond-input w-full px-2.5 text-[14px]"
              >
                <option value="staff">Staf</option>
                <option value="branch_admin">Admin Cabang</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Cabang Tugas
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="pond-input w-full px-2.5 text-[14px]"
              >
                <option value="">Semua Cabang</option>
                {branches.map((b) => (
                  <option key={b.public_id} value={b.public_id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              {editingMember ? 'Sandi Baru (Kosongkan jika tetap)' : 'Password Awal (Min. 8 karakter)'}
            </label>
            <input
              type="password"
              required={!editingMember}
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>

          {editingMember && (
            <label className="flex items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
              <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
                Akun Aktif Bisa Login
              </span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-[var(--blue-pond)]"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={saving}
            className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : editingMember ? 'Simpan Perubahan' : 'Buat Akun Tim'}
          </button>
        </form>
      </BottomSheetModal>
    </div>
  )
}
