import { apiRequest } from './api'

export type BridgeAddonCode = 'core' | 'warehouse' | 'pond_cultivation' | 'land_orchard'

export interface BridgeAddonItemDto {
  code: BridgeAddonCode | string
  name: string
  short_label: string
  source_badge: string
  description: string
  default_active: boolean
  is_active: boolean
  legacy_addon_code?: string | null
}

export interface AddonRegistryResponseDto {
  active_modules: string[]
  modules: BridgeAddonItemDto[]
}

export const BRIDGE_ADDON_METADATA: Record<
  BridgeAddonCode,
  { name: string; shortLabel: string; sourceBadge: string }
> = {
  core: {
    name: 'Core ERP & Keuangan SAK',
    shortLabel: 'Inti / Langsung',
    sourceBadge: 'Input Langsung',
  },
  warehouse: {
    name: 'Gudang & Stok Barang',
    shortLabel: 'Gudang / Stok',
    sourceBadge: 'Gudang',
  },
  pond_cultivation: {
    name: 'Pengolahan Kolam & Budidaya',
    shortLabel: 'Kolam / Panen',
    sourceBadge: 'Hasil Panen Kolam',
  },
  land_orchard: {
    name: 'Pengolahan Lahan & Kebun',
    shortLabel: 'Lahan / Kebun',
    sourceBadge: 'Hasil Kebun / Lahan',
  },
}

export const DEFAULT_ACTIVE_BRIDGE_MODULES: string[] = ['core', 'warehouse']

export function isBridgeModuleActive(
  activeModules: readonly string[] | null | undefined,
  code: BridgeAddonCode,
): boolean {
  if (code === 'core' || code === 'warehouse') return true
  if (!activeModules || activeModules.length === 0) return false
  return activeModules.includes(code)
}

export function getSourceModuleBadge(code: string | null | undefined): string {
  if (!code) return BRIDGE_ADDON_METADATA.core.sourceBadge
  const norm = code.trim().toLowerCase() as BridgeAddonCode
  return BRIDGE_ADDON_METADATA[norm]?.sourceBadge || BRIDGE_ADDON_METADATA.core.sourceBadge
}

export async function fetchTenantAddonRegistry(): Promise<AddonRegistryResponseDto> {
  try {
    return await apiRequest<AddonRegistryResponseDto>('/v1/addons/registry')
  } catch {
    return {
      active_modules: [...DEFAULT_ACTIVE_BRIDGE_MODULES],
      modules: Object.entries(BRIDGE_ADDON_METADATA).map(([code, meta]) => ({
        code,
        name: meta.name,
        short_label: meta.shortLabel,
        source_badge: meta.sourceBadge,
        description: meta.name,
        default_active: code === 'core' || code === 'warehouse',
        is_active: code === 'core' || code === 'warehouse',
        legacy_addon_code: code === 'core' ? 'core_erp' : null,
      })),
    }
  }
}
