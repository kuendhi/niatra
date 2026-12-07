export type BusinessMode =
  | 'koi_farm'
  | 'nila_farm'
  | 'palawija_farm'
  | 'grocery_store'
  | 'general'

export type BusinessModeModuleKey =
  | 'dashboard'
  | 'pos'
  | 'invoices'
  | 'customers'
  | 'receivables'
  | 'finance'
  | 'ai_recaps'
  | 'analytics'
  | 'warehouse'
  | 'master_items'
  | 'stock_opname'
  | 'koi_catalog'
  | 'ponds'
  | 'pond_management'
  | 'pond_cultivation'
  | 'land_orchard'
  | 'branches'
  | 'marketplace'
  | 'settings'
  | 'core_erp'
  | 'multi_branch'
  | 'public_marketplace'
  | 'ai_assistant'

export interface BusinessMenuLabels {
  entitySingular: string
  posMenu: string
  catalogMenu: string
  pondMenu: string
  branchesAndPondsMenu: string
  warehouseMenu: string
  masterItemsMenu: string
  customerMenu: string
  profileMenu: string
  saleItemPlaceholder: string
}

export interface BusinessModeConfigEntry {
  mode: BusinessMode
  label: string
  shortBadge: string
  description: string
  menuLabels: BusinessMenuLabels
  hiddenModuleKeys: BusinessModeModuleKey[]
  allowedModuleKeys: BusinessModeModuleKey[]
}

export const ALL_MODULE_KEYS: BusinessModeModuleKey[] = [
  'dashboard',
  'pos',
  'invoices',
  'customers',
  'receivables',
  'finance',
  'ai_recaps',
  'analytics',
  'warehouse',
  'master_items',
  'stock_opname',
  'koi_catalog',
  'ponds',
  'pond_management',
  'pond_cultivation',
  'land_orchard',
  'branches',
  'marketplace',
  'settings',
  'core_erp',
  'multi_branch',
  'public_marketplace',
  'ai_assistant',
]

function allowExcept(hidden: BusinessModeModuleKey[]): BusinessModeModuleKey[] {
  const hiddenSet = new Set<BusinessModeModuleKey>(hidden)
  return ALL_MODULE_KEYS.filter((k) => !hiddenSet.has(k))
}

export const BUSINESS_MODE_CONFIG: Record<BusinessMode, BusinessModeConfigEntry> = {
  koi_farm: {
    mode: 'koi_farm',
    label: 'Petani Koi',
    shortBadge: 'Farm Koi',
    description: 'Fokus pembudidayaan ikan koi, keeping, karantina, kolam, & katalog koi.',
    menuLabels: {
      entitySingular: 'Farm Koi',
      posMenu: 'Kasir POS',
      catalogMenu: 'Koi',
      pondMenu: 'Kolam',
      branchesAndPondsMenu: 'Cabang & Kolam',
      warehouseMenu: 'Gudang',
      masterItemsMenu: 'Master Barang',
      customerMenu: 'Data Pelanggan',
      profileMenu: 'Profil Farm & Toko',
      saleItemPlaceholder: 'Nama koi, pakan, atau jasa...',
    },
    hiddenModuleKeys: ['land_orchard'],
    allowedModuleKeys: allowExcept(['land_orchard']),
  },
  nila_farm: {
    mode: 'nila_farm',
    label: 'Budidaya Nila',
    shortBadge: 'Budidaya Nila',
    description: 'Fokus budidaya ikan nila, tebar bibit, pakan kolam, & penjualan hasil panen.',
    menuLabels: {
      entitySingular: 'Kolam Budidaya Nila',
      posMenu: 'Kasir Panen & Ecer',
      catalogMenu: 'Stok Ikan Nila',
      pondMenu: 'Kolam Nila',
      branchesAndPondsMenu: 'Cabang & Kolam Nila',
      warehouseMenu: 'Gudang Pakan & Panen',
      masterItemsMenu: 'Master Bibit & Pakan',
      customerMenu: 'Pembeli & Toke',
      profileMenu: 'Profil Tambak & Toko',
      saleItemPlaceholder: 'Nila segar, bibit, atau pakan...',
    },
    hiddenModuleKeys: ['land_orchard'],
    allowedModuleKeys: allowExcept(['land_orchard']),
  },
  palawija_farm: {
    mode: 'palawija_farm',
    label: 'Budidaya Palawija',
    shortBadge: 'Lahan Palawija',
    description: 'Fokus budidaya tanaman palawija, pengelolaan kebun/lahan, pupuk, & panen.',
    menuLabels: {
      entitySingular: 'Lahan Palawija',
      posMenu: 'Kasir Hasil Panen',
      catalogMenu: 'Hasil Panen',
      pondMenu: 'Lahan & Kebun',
      branchesAndPondsMenu: 'Cabang & Lahan',
      warehouseMenu: 'Gudang Pupuk & Panen',
      masterItemsMenu: 'Master Benih & Pupuk',
      customerMenu: 'Pembeli & Tengkulak',
      profileMenu: 'Profil Kebun & Usaha',
      saleItemPlaceholder: 'Jagung, kedelai, pupuk, atau benih...',
    },
    hiddenModuleKeys: ['koi_catalog', 'ponds', 'pond_management', 'pond_cultivation'],
    allowedModuleKeys: allowExcept([
      'koi_catalog',
      'ponds',
      'pond_management',
      'pond_cultivation',
    ]),
  },
  grocery_store: {
    mode: 'grocery_store',
    label: 'Toko Kelontong',
    shortBadge: 'Toko Kelontong',
    description: 'Fokus kasir toko kelontong/sembako, daftar barang ritel, & stok gudang.',
    menuLabels: {
      entitySingular: 'Toko Kelontong',
      posMenu: 'Kasir Toko',
      catalogMenu: 'Produk Toko',
      pondMenu: 'Rak / Area',
      branchesAndPondsMenu: 'Cabang Toko',
      warehouseMenu: 'Gudang & Stok',
      masterItemsMenu: 'Daftar Barang Toko',
      customerMenu: 'Pelanggan Toko',
      profileMenu: 'Profil Toko',
      saleItemPlaceholder: 'Nama sembako, minuman, atau barang...',
    },
    hiddenModuleKeys: [
      'koi_catalog',
      'ponds',
      'pond_management',
      'pond_cultivation',
      'land_orchard',
    ],
    allowedModuleKeys: allowExcept([
      'koi_catalog',
      'ponds',
      'pond_management',
      'pond_cultivation',
      'land_orchard',
    ]),
  },
  general: {
    mode: 'general',
    label: 'Usaha Umum',
    shortBadge: 'Usaha Umum',
    description: 'Mode serbaguna untuk jual beli produk/jasa, stok gudang, & akuntansi SAK.',
    menuLabels: {
      entitySingular: 'Usaha',
      posMenu: 'Kasir POS',
      catalogMenu: 'Produk & Katalog',
      pondMenu: 'Unit / Area',
      branchesAndPondsMenu: 'Cabang & Lokasi',
      warehouseMenu: 'Gudang',
      masterItemsMenu: 'Master Barang',
      customerMenu: 'Data Pelanggan',
      profileMenu: 'Profil Usaha & Toko',
      saleItemPlaceholder: 'Nama barang atau jasa...',
    },
    hiddenModuleKeys: [],
    allowedModuleKeys: [...ALL_MODULE_KEYS],
  },
}

export const BUSINESS_MODE_OPTIONS: BusinessModeConfigEntry[] = [
  BUSINESS_MODE_CONFIG.koi_farm,
  BUSINESS_MODE_CONFIG.nila_farm,
  BUSINESS_MODE_CONFIG.palawija_farm,
  BUSINESS_MODE_CONFIG.grocery_store,
  BUSINESS_MODE_CONFIG.general,
]

export function normalizeBusinessMode(raw?: string | null): BusinessMode {
  const clean = (raw || '').trim().toLowerCase()
  if (
    clean === 'koi_farm' ||
    clean === 'nila_farm' ||
    clean === 'palawija_farm' ||
    clean === 'grocery_store' ||
    clean === 'general'
  ) {
    return clean
  }
  return 'koi_farm'
}

export function getBusinessModeConfig(mode?: string | null): BusinessModeConfigEntry {
  return BUSINESS_MODE_CONFIG[normalizeBusinessMode(mode)]
}

export function getBusinessMenuLabel(
  mode: string | null | undefined,
  key: keyof BusinessMenuLabels,
  fallback?: string,
): string {
  const cfg = getBusinessModeConfig(mode)
  return cfg.menuLabels[key] || fallback || ''
}

export function getHiddenModulesForBusinessMode(
  mode?: string | null,
): BusinessModeModuleKey[] {
  return getBusinessModeConfig(mode).hiddenModuleKeys
}

export function isModuleVisibleForBusinessMode(
  mode: string | null | undefined,
  moduleKey: string,
): boolean {
  const cfg = getBusinessModeConfig(mode)
  return !cfg.hiddenModuleKeys.includes(moduleKey as BusinessModeModuleKey)
}
