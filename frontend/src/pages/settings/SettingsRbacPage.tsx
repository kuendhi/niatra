import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type {
  RbacMatrixResponse,
  RbacRoleItem,
  RoleModuleMeta,
  RolePermissionItem,
} from '../../types/niatra'

const COST_MODULES = new Set(['pos', 'inventory', 'finance_sak', 'tax_report', 'ponds'])
type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export function SettingsRbacPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  const [roles, setRoles] = useState<RbacRoleItem[]>([])
  const [modules, setModules] = useState<RoleModuleMeta[]>([])
  const [selectedRoleId, setSelectedRoleId] = useState('')
  const [loading, setLoading] = useState(isOwner)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveErrorText, setSaveErrorText] = useState('')
  const [roleNameDraft, setRoleNameDraft] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Form Inline Buat Peran Baru (Non-Modal)
  const [createOpen, setCreateOpen] = useState(false)
  const [newRoleName, setNewRoleName] = useState('')
  const [newRolePreset, setNewRolePreset] = useState<'blank' | 'accounting' | 'seller'>('seller')
  const [creating, setCreating] = useState(false)

  const debounceTimerRef = useRef<number | null>(null)
  const pendingPatchRef = useRef<{
    rolePublicId: string
    name?: string
    permissions: Record<string, RolePermissionItem>
  } | null>(null)

  const loadRbac = useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const data = await apiRequest<RbacMatrixResponse>('/v1/settings/rbac/roles')
      setRoles(data.roles)
      setModules(data.modules)
      setSelectedRoleId((prev) => {
        if (prev && data.roles.some((r) => r.public_id === prev)) return prev
        const firstCustom = data.roles.find((r) => !r.is_system_owner) || data.roles[0]
        return firstCustom?.public_id || ''
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat matriks RBAC.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner])

  useEffect(() => {
    void loadRbac()
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current)
    }
  }, [loadRbac])

  const selectedRole = roles.find((r) => r.public_id === selectedRoleId) || null

  useEffect(() => {
    setRoleNameDraft(selectedRole?.name || '')
    setConfirmDeleteId(null)
    setSaveState('idle')
    setSaveErrorText('')
  }, [selectedRole?.public_id, selectedRole?.name])

  const flushPendingSave = useCallback(async () => {
    const queued = pendingPatchRef.current
    if (!queued) return
    pendingPatchRef.current = null

    setSaveState('saving')
    setSaveErrorText('')
    try {
      const body: Record<string, unknown> = {}
      if (queued.name !== undefined) {
        body.name = queued.name.trim()
      }
      const permPatches = Object.values(queued.permissions)
      if (permPatches.length > 0) {
        body.permissions = permPatches
      }
      const updated = await apiRequest<RbacRoleItem>(
        `/v1/settings/rbac/roles/${queued.rolePublicId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
        },
      )
      setRoles((prev) => prev.map((r) => (r.public_id === updated.public_id ? updated : r)))
      setSaveState('saved')
    } catch (err) {
      pendingPatchRef.current = queued
      setSaveState('error')
      setSaveErrorText(err instanceof ApiError ? err.message : 'Gagal menyimpan perubahan.')
    }
  }, [])

  function queueAutoSave(
    rolePublicId: string,
    patch: { name?: string; perm?: RolePermissionItem },
  ) {
    const current = pendingPatchRef.current
    if (!current || current.rolePublicId !== rolePublicId) {
      pendingPatchRef.current = {
        rolePublicId,
        name: patch.name,
        permissions: patch.perm ? { [patch.perm.module_code]: patch.perm } : {},
      }
    } else {
      if (patch.name !== undefined) current.name = patch.name
      if (patch.perm) current.permissions[patch.perm.module_code] = patch.perm
    }

    setSaveState('saving')
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current)
    debounceTimerRef.current = window.setTimeout(() => {
      void flushPendingSave()
    }, 500)
  }

  function handlePermissionToggle(
    role: RbacRoleItem,
    moduleCode: string,
    field: keyof Omit<RolePermissionItem, 'module_code'>,
  ) {
    if (role.is_system_owner) return
    const existing = role.permissions.find((p) => p.module_code === moduleCode) || {
      module_code: moduleCode,
      can_view: false,
      can_create_edit: false,
      can_delete: false,
      can_view_cost: false,
    }
    const nextPerm: RolePermissionItem = {
      ...existing,
      [field]: !existing[field],
    }
    if (field !== 'can_view' && nextPerm[field]) {
      nextPerm.can_view = true
    }
    if (field === 'can_view' && !nextPerm.can_view) {
      nextPerm.can_create_edit = false
      nextPerm.can_delete = false
      nextPerm.can_view_cost = false
    }

    setRoles((prev) =>
      prev.map((r) =>
        r.public_id === role.public_id
          ? {
              ...r,
              permissions: r.permissions.map((p) =>
                p.module_code === moduleCode ? nextPerm : p,
              ),
            }
          : r,
      ),
    )
    queueAutoSave(role.public_id, { perm: nextPerm })
  }

  function handleNameChange(role: RbacRoleItem, nextName: string) {
    setRoleNameDraft(nextName)
    if (role.is_system_owner || nextName.trim().length < 2) return
    queueAutoSave(role.public_id, { name: nextName })
  }

  async function handleCreateRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (creating || newRoleName.trim().length < 2) return
    setCreating(true)
    setFeedback(null)
    try {
      const created = await apiRequest<RbacRoleItem>('/v1/settings/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({
          name: newRoleName.trim(),
          preset: newRolePreset,
        }),
      })
      setRoles((prev) => [...prev, created])
      setSelectedRoleId(created.public_id)
      setNewRoleName('')
      setCreateOpen(false)
      setFeedback({ type: 'ok', text: `Peran "${created.name}" berhasil dibuat.` })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal membuat peran kustom.',
      })
    } finally {
      setCreating(false)
    }
  }

  async function handleDeleteRole(role: RbacRoleItem) {
    if (role.is_system_owner) return
    try {
      await apiRequest<{ status: string }>(`/v1/settings/rbac/roles/${role.public_id}`, {
        method: 'DELETE',
      })
      const remaining = roles.filter((r) => r.public_id !== role.public_id)
      setRoles(remaining)
      setSelectedRoleId(
        remaining.find((r) => !r.is_system_owner)?.public_id || remaining[0]?.public_id || '',
      )
      setConfirmDeleteId(null)
      setFeedback({ type: 'ok', text: `Peran "${role.name}" berhasil dihapus.` })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus peran.',
      })
    }
  }

  const saveIndicator = (
    <div role="status" aria-live="polite" className="flex items-center gap-1.5">
      {saveState === 'saving' && (
        <span className="pond-chip pond-meta bg-[var(--blue-water-bg)] px-2.5 py-1 font-bold text-[var(--text-muted)]">
          Menyimpan...
        </span>
      )}
      {saveState === 'saved' && (
        <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-1 font-bold text-[var(--blue-pond)]">
          Tersimpan
        </span>
      )}
      {saveState === 'error' && (
        <button
          type="button"
          title={saveErrorText}
          onClick={() => void flushPendingSave()}
          className="pond-chip pond-meta bg-[var(--danger-bg)] px-2.5 py-1 font-bold text-[var(--danger)]"
        >
          Gagal &bull; Coba lagi
        </button>
      )}
    </div>
  )

  const visibleModules = modules.filter((m) => m.addon_active)

  return (
    <AppShell title="Peran & RBAC" subtitle="Auto-Save Hak Akses & HPP">
      {!isOwner ? (
        <AccessGuardNotice
          badgeText="Khusus Pemilik (Owner)"
          title="Pengaturan RBAC Terbatas"
          message="Hanya Pemilik (Owner) yang dapat mengatur Peran Kustom & matriks hak akses Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Peran & Akses (RBAC Auto-Save)"
            subtitle="Setiap klik langsung tersimpan otomatis. Matikan Lihat HPP/Modal agar staf kasir tidak melihat modal ikan."
            rightSlot={
              <div className="flex items-center gap-1.5">
                {saveIndicator}
                <button
                  type="button"
                  onClick={() => setCreateOpen((v) => !v)}
                  className="pond-btn-primary min-h-[38px] px-3 text-[12px]"
                >
                  {createOpen ? 'Tutup Form' : '+ Buat Peran'}
                </button>
              </div>
            }
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {/* Form Inline Buat Peran Baru */}
          {createOpen && (
            <form
              onSubmit={(e) => void handleCreateRole(e)}
              className="pond-card space-y-2.5 border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3 lg:p-4"
            >
              <h2 className="pond-h2 text-[var(--blue-deep)]">Buat Peran Kustom Baru</h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-bold">Nama Peran</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="Contoh: Seller Kolam / Admin Keuangan"
                    className="pond-input w-full px-3"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[12px] font-bold">Template Awal Izin</span>
                  <div className="grid grid-cols-3 gap-[6px]">
                    {(
                      [
                        { id: 'blank', label: 'Kosong' },
                        { id: 'accounting', label: 'Accounting' },
                        { id: 'seller', label: 'Seller' },
                      ] as const
                    ).map((tpl) => {
                      const active = newRolePreset === tpl.id
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setNewRolePreset(tpl.id)}
                          className={`h-[40px] rounded-[10px] border text-[12px] font-bold ${
                            active
                              ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                              : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
                          }`}
                        >
                          {tpl.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
              <button
                type="submit"
                disabled={creating}
                className="pond-btn-primary w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
              >
                {creating ? 'Membuat...' : 'Simpan Peran Baru'}
              </button>
            </form>
          )}

          {loading ? (
            <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan matriks RBAC..." />
          ) : (
            <>
              {/* Chip Pilihan Peran */}
              <div className="no-scrollbar flex items-center gap-[6px] overflow-x-auto pb-0.5">
                {roles.map((r) => {
                  const active = r.public_id === selectedRoleId
                  return (
                    <button
                      key={r.public_id}
                      type="button"
                      onClick={() => setSelectedRoleId(r.public_id)}
                      className={`flex h-[34px] shrink-0 items-center gap-1 rounded-full border px-3.5 text-[12px] font-bold whitespace-nowrap transition ${
                        active
                          ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                          : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)] hover:border-[var(--blue-pond)]/40'
                      }`}
                    >
                      {r.is_system_owner && <span aria-hidden="true">🔒</span>}
                      <span>{r.name}</span>
                    </button>
                  )
                })}
              </div>

              {selectedRole && (
                <section className="pond-card p-3 lg:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {selectedRole.is_system_owner ? (
                        <div>
                          <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                            🔒 {selectedRole.name} (Terkunci Penuh)
                          </h2>
                          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                            Akses Owner tidak bisa dimatikan atau dihapus demi keamanan farm.
                          </p>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={roleNameDraft}
                            maxLength={80}
                            aria-label="Ubah nama peran"
                            onChange={(e) => handleNameChange(selectedRole, e.target.value)}
                            className="pond-input h-[38px] min-w-0 flex-1 px-2.5 text-[13.5px] font-bold sm:max-w-[280px]"
                          />
                          {confirmDeleteId === selectedRole.public_id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteRole(selectedRole)}
                                className="h-[36px] rounded-[10px] bg-[var(--danger)] px-2.5 text-[11.5px] font-bold text-white"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-[36px] rounded-[10px] border border-[var(--border)] bg-white px-2 text-[11.5px] font-bold text-[var(--text-muted)]"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(selectedRole.public_id)}
                              className="h-[36px] shrink-0 rounded-[10px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2.5 text-[11.5px] font-bold text-[var(--danger)]"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-2.5">
                    {visibleModules.map((mod) => {
                      const perm = selectedRole.permissions.find(
                        (p) => p.module_code === mod.module_code,
                      ) || {
                        module_code: mod.module_code,
                        can_view: selectedRole.is_system_owner,
                        can_create_edit: selectedRole.is_system_owner,
                        can_delete: selectedRole.is_system_owner,
                        can_view_cost: selectedRole.is_system_owner,
                      }
                      const showCostToggle = COST_MODULES.has(mod.module_code)
                      const toggles: Array<{
                        field: keyof Omit<RolePermissionItem, 'module_code'>
                        label: string
                      }> = [
                        { field: 'can_view', label: 'Lihat' },
                        { field: 'can_create_edit', label: 'Tambah/Edit' },
                        { field: 'can_delete', label: 'Hapus' },
                        ...(showCostToggle
                          ? [{ field: 'can_view_cost' as const, label: 'Lihat HPP/Modal' }]
                          : []),
                      ]

                      return (
                        <div
                          key={mod.module_code}
                          className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-[8px] lg:p-3"
                        >
                          <p className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                            {mod.label}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-[6px]">
                            {toggles.map((tg) => {
                              const on = selectedRole.is_system_owner ? true : perm[tg.field]
                              return (
                                <button
                                  key={tg.field}
                                  type="button"
                                  role="switch"
                                  aria-checked={on}
                                  disabled={selectedRole.is_system_owner}
                                  onClick={() =>
                                    handlePermissionToggle(selectedRole, mod.module_code, tg.field)
                                  }
                                  className={`flex h-[32px] items-center gap-1 rounded-[8px] border px-2 text-[11.5px] font-bold transition disabled:opacity-80 ${
                                    on
                                      ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                                      : 'border-[var(--border)] bg-white text-[var(--text-muted)]'
                                  }`}
                                >
                                  <span>{on ? '✓' : '○'}</span>
                                  <span>{tg.label}</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
