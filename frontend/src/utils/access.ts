import { useCallback } from 'react'
import { useAuth } from '../stores/authStore'
import type { ModulePermissionSet, UserProfile } from '../types/niatra'
import { isModuleVisibleForBusinessMode } from './businessModeConfig'

export type PermissionAction = 'view' | 'create_edit' | 'delete' | 'view_cost'

export const MARKETPLACE_ADDON_CODE = 'public_marketplace'

const ADDON_CODE_ALIASES: Record<string, string> = {
  core_erp: 'core_erp',
  core: 'core_erp',
  finance_sak_reports: 'core_erp',
  team_rbac: 'core_erp',
  multi_branch: 'multi_branch',
  multi_cabang: 'multi_branch',
  pond_management: 'pond_management',
  ponds: 'pond_management',
  pond_cultivation: 'pond_management',
  fish_keeping: 'pond_management',
  fish_cultivation: 'pond_management',
  manajemen_kolam: 'pond_management',
  public_marketplace: 'public_marketplace',
  marketplace: 'public_marketplace',
  marketplace_publik: 'public_marketplace',
  marketplace_public: 'public_marketplace',
  toko_online: 'public_marketplace',
  toko_online_publik: 'public_marketplace',
  etalase_online: 'public_marketplace',
  etalase_toko_online: 'public_marketplace',
  online_store: 'public_marketplace',
  storefront: 'public_marketplace',
  public_store: 'public_marketplace',
  ai_assistant: 'ai_assistant',
  ai_asisten: 'ai_assistant',
  asisten_ai: 'ai_assistant',
  catat_suara: 'ai_assistant',
  proposal: 'proposal',
  proposal_penawaran: 'proposal',
}

export function normalizeAddonCode(rawCode?: string | null): string {
  const cleaned = (rawCode || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!cleaned) return ''
  return ADDON_CODE_ALIASES[cleaned] || cleaned
}

export function matchesAddonCode(
  candidate?: string | null,
  expected?: string | null,
): boolean {
  const left = normalizeAddonCode(candidate)
  const right = normalizeAddonCode(expected)
  return Boolean(left && right && left === right)
}

export function checkHasAddon(user: UserProfile | null, addonCode: string): boolean {
  if (!user) return false
  if (user.role === 'superadmin') return true
  const canonical = normalizeAddonCode(addonCode)
  if (!canonical) return false
  if (canonical === 'core_erp') return true
  if (!isModuleVisibleForBusinessMode(user.tenant?.business_mode, canonical as never)) {
    return false
  }
  const normalizedList = (user.active_addons ?? ['core_erp']).map((item) =>
    normalizeAddonCode(item),
  )
  return normalizedList.includes(canonical)
}

export function checkCanAccess(
  user: UserProfile | null,
  moduleCode: string,
  action: PermissionAction = 'view',
): boolean {
  if (!user) return false
  if (user.role === 'superadmin' || user.role === 'owner') return true
  const modPerms = user.effective_permissions?.[moduleCode]
  if (!modPerms) return false
  const key = `can_${action}` as keyof ModulePermissionSet
  return Boolean(modPerms[key])
}

export function useAccess() {
  const { user } = useAuth()

  const hasAddon = useCallback(
    (addonCode: string) => checkHasAddon(user, addonCode),
    [user],
  )

  const canAccess = useCallback(
    (moduleCode: string, action: PermissionAction = 'view') =>
      checkCanAccess(user, moduleCode, action),
    [user],
  )

  const activeAddons = (user?.active_addons ?? ['core_erp']).map((item) =>
    normalizeAddonCode(item) || item,
  )

  return {
    hasAddon,
    canAccess,
    activeAddons,
    maxBranches: user?.effective_max_branches ?? user?.tenant?.max_branches ?? 1,
  }
}
