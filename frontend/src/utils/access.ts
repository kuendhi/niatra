import { useCallback } from 'react'
import { useAuth } from '../stores/authStore'
import type { ModulePermissionSet, UserProfile } from '../types/niatra'
import { isModuleVisibleForBusinessMode } from './businessModeConfig'

export type PermissionAction = 'view' | 'create_edit' | 'delete' | 'view_cost'

export function checkHasAddon(user: UserProfile | null, addonCode: string): boolean {
  if (!user) return false
  if (user.role === 'superadmin') return true
  if (addonCode === 'core_erp') return true
  if (!isModuleVisibleForBusinessMode(user.tenant?.business_mode, addonCode)) {
    return false
  }
  const list = user.active_addons ?? ['core_erp']
  return list.includes(addonCode)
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

  return {
    hasAddon,
    canAccess,
    activeAddons: user?.active_addons ?? ['core_erp'],
    maxBranches: user?.effective_max_branches ?? user?.tenant?.max_branches ?? 1,
  }
}
