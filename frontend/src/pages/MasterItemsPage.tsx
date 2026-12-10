import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import {
  createMasterItem,
  deleteMasterItem,
  importMasterItemsExcel,
  listMasterItems,
  updateMasterItem,
  updateMasterItemMarketplace,
  type MasterItemCategorySummaryDto,
  type MasterItemDto,
  type MasterItemImportResultDto,
  type MasterItemLocationSummaryDto,
} from '../services/masterItemService'
import { useAuth } from '../stores/authStore'
import { MARKETPLACE_ADDON_CODE, useAccess } from '../utils/access'
import {
  detectBarcodeFormatClient,
  formatBarcodeLabel,
  normalizeBarcodeInput,
} from '../utils/barcodeFormat'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

const MASTER_PAGE_SIZE = 20

export function MasterItemsPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const canViewInv = canAccess('inventory', 'view')
  const canEditInv = canAccess('inventory', 'create_edit')
  const canDeleteInv = canAccess('inventory', 'delete')
  const isOwner = user?.role === 'owner'
  const marketplaceAddonActive = hasAddon(MARKETPLACE_ADDON_CODE)

  const [items, setItems] = useState<MasterItemDto[]>([])
  const [outletMarketplacePublic, setOutletMarketplacePublic] = useState<boolean>(
    Boolean(user?.tenant?.is_public_marketplace),
  )
  const [togglingMktId, setTogglingMktId] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [canViewCost, setCanViewCost] = useState(false)
  const [missingHppCount, setMissingHppCount] = useState<number>(0)
  const [missingBarcodeCount, setMissingBarcodeCount] = useState<number>(0)
  const [completeMasterCount, setCompleteMasterCount] = useState<number>(0)
  const [totalMasterCount, setTotalMasterCount] = useState<number>(0)
  const [listedOnlineCount, setListedOnlineCount] = useState<number>(0)
  const [hiddenCount, setHiddenCount] = useState<number>(0)
  const [categoriesSummary, setCategoriesSummary] = useState<MasterItemCategorySummaryDto[]>([])
  const [locationsSummary, setLocationsSummary] = useState<MasterItemLocationSummaryDto[]>([])
  const [syncedMissingCount, setSyncedMissingCount] = useState<number>(0)

  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedLocationKey, setSelectedLocationKey] = useState('')
  const [missingHppOnly, setMissingHppOnly] = useState(false)
  const [missingBarcodeOnly, setMissingBarcodeOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Input HPP ringkas bertahap hanya untuk baris yang diketuk
  const [quickHppId, setQuickHppId] = useState<string | null>(null)
  const [quickHppVal, setQuickHppVal] = useState('')
  const [savingQuickHpp, setSavingQuickHpp] = useState(false)

  // Accordion detail per item (tertutup: ringkas, dibuka: lengkap + edit)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editCode, setEditCode] = useState('')
  const [editBarcode, setEditBarcode] = useState('')
  const [editCategory, setEditCategory] = useState('Umum')
  const [editUnit, setEditUnit] = useState('pcs')
  const [editCost, setEditCost] = useState('0')
  const [editSell, setEditSell] = useState('0')
  const [savingEdit, setSavingEdit] = useState(false)

  // Panel Tambah Barang Satuan
  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newCode, setNewCode] = useState('')
  const [newCategory, setNewCategory] = useState('Umum')
  const [newUnit, setNewUnit] = useState('pcs')
  const [newCost, setNewCost] = useState('0')
  const [newSell, setNewSell] = useState('0')
  const [newListedOnline, setNewListedOnline] = useState(true)
  const [savingAdd, setSavingAdd] = useState(false)

  // Panel Impor Excel (.xlsx)
  const [showImportPanel, setShowImportPanel] = useState(false)
  const [excelFile, setExcelFile] = useState<File | null>(null)
  const [dryRun, setDryRun] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importSummary, setImportSummary] = useState<MasterItemImportResultDto | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim())
      setPage(1)
    }, 220)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const loadMasterItems = useCallback(async () => {
    if (!canViewInv) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await listMasterItems({
        q: debouncedQuery || undefined,
        category: selectedCategory || undefined,
        locationKey: selectedLocationKey || undefined,
        missingHpp: missingHppOnly,
        missingBarcode: missingBarcodeOnly,
        page,
        pageSize: MASTER_PAGE_SIZE,
      })
      setItems(res.items)
      setTotal(res.total)
      setTotalPages(Math.max(1, res.total_pages || 1))
      setCanViewCost(res.can_view_cost)
      if (typeof res.outlet_is_public_marketplace === 'boolean') {
        setOutletMarketplacePublic(res.outlet_is_public_marketplace)
      }
      if (typeof res.missing_hpp_count === 'number') {
        setMissingHppCount(res.missing_hpp_count)
      }
      setMissingBarcodeCount(res.missing_barcode_count ?? 0)
      setCompleteMasterCount(res.complete_master_count ?? 0)
      setTotalMasterCount(res.total_master_count ?? res.total)
      setListedOnlineCount(res.listed_online_count ?? 0)
      setHiddenCount(res.hidden_count ?? 0)
      setCategoriesSummary(
        res.categories_summary ??
          res.categories.map((c) => ({ category: c, count: 0 })),
      )
      setLocationsSummary(res.locations_summary ?? [])
      setSyncedMissingCount(res.synced_missing_count ?? 0)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Master Barang.')
    } finally {
      setLoading(false)
    }
  }, [
    canViewInv,
    debouncedQuery,
    missingBarcodeOnly,
    missingHppOnly,
    page,
    selectedCategory,
    selectedLocationKey,
  ])

  useEffect(() => {
    void loadMasterItems()
  }, [loadMasterItems])

  function resetAllFilters() {
    setSearchInput('')
    setDebouncedQuery('')
    setSelectedCategory('')
    setSelectedLocationKey('')
    setMissingHppOnly(false)
    setMissingBarcodeOnly(false)
    setPage(1)
  }

  async function handleCreateItem(e: FormEvent) {
    e.preventDefault()
    if (!newName.trim()) {
      setErrorMsg('Nama barang wajib diisi.')
      return
    }
    setSavingAdd(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const created = await createMasterItem({
        name: newName.trim(),
        item_code: newCode.trim() || null,
        category: newCategory.trim() || 'Umum',
        unit_label: newUnit.trim() || 'pcs',
        default_cost_price: canViewCost ? String(Math.max(0, Number(newCost) || 0)) : '0',
        default_sell_price: String(Math.max(0, Number(newSell) || 0)),
        is_listed_online: newListedOnline,
      })
      setShowAddForm(false)
      setNewName('')
      setNewCode('')
      setNewCost('0')
      setNewSell('0')
      setNewListedOnline(true)
      setSuccessMsg(`Barang "${created.name}" berhasil ditambahkan ke Master Barang.`)
      await loadMasterItems()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah barang.')
    } finally {
      setSavingAdd(false)
    }
  }

  async function handleToggleMasterMarketplace(item: MasterItemDto) {
    if (!canEditInv || togglingMktId) return
    if (!marketplaceAddonActive) {
      setErrorMsg(
        'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.',
      )
      return
    }
    const nextListed = !(item.is_listed_online ?? true)
    setTogglingMktId(item.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateMasterItemMarketplace(item.public_id, nextListed)
      setItems((prev) =>
        prev.map((row) =>
          row.public_id === updated.public_id
            ? {
                ...row,
                is_listed_online: updated.is_listed_online,
                effective_marketplace_visible: updated.effective_marketplace_visible,
              }
            : row,
        ),
      )
      setListedOnlineCount((prev) => (nextListed ? prev + 1 : Math.max(0, prev - 1)))
      setHiddenCount((prev) => (nextListed ? Math.max(0, prev - 1) : prev + 1))
      if (updated.is_listed_online) {
        setSuccessMsg(
          outletMarketplacePublic
            ? `"${updated.name}" sekarang Tampil di Marketplace.`
            : `"${updated.name}" diatur Tampil (toko Marketplace masih privat).`,
        )
      } else {
        setSuccessMsg(`"${updated.name}" disembunyikan dari Marketplace.`)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status tampil marketplace.',
      )
    } finally {
      setTogglingMktId(null)
    }
  }

  async function handleSaveQuickHpp(item: MasterItemDto) {
    const hppNum = Number(quickHppVal) || 0
    if (hppNum <= 0) {
      setErrorMsg(`Nominal HPP '${item.name}' harus lebih dari Rp 0.`)
      return
    }
    setSavingQuickHpp(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateMasterItem(item.public_id, {
        default_cost_price: hppNum.toFixed(2),
      })
      setQuickHppId(null)
      setQuickHppVal('')
      setSuccessMsg(`HPP '${updated.name}' disimpan (${formatRupiah(hppNum)}).`)
      await loadMasterItems()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan HPP barang.')
    } finally {
      setSavingQuickHpp(false)
    }
  }

  function startEditItem(item: MasterItemDto) {
    setEditingId(item.public_id)
    setEditName(item.name)
    setEditCode(item.item_code || '')
    setEditBarcode(item.barcode || '')
    setEditCategory(item.category || 'Umum')
    setEditUnit(item.unit_label || 'pcs')
    setEditCost(item.default_cost_price ?? '0')
    setEditSell(item.default_sell_price || '0')
  }

  async function handleSaveEdit(publicId: string) {
    if (!editName.trim()) {
      setErrorMsg('Nama barang tidak boleh kosong.')
      return
    }
    setSavingEdit(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const cleanBarcode = normalizeBarcodeInput(editBarcode)
      const updated = await updateMasterItem(publicId, {
        name: editName.trim(),
        item_code: editCode.trim() || null,
        barcode: cleanBarcode || '',
        barcode_format: cleanBarcode ? detectBarcodeFormatClient(cleanBarcode) : undefined,
        category: editCategory.trim() || 'Umum',
        unit_label: editUnit.trim() || 'pcs',
        ...(canViewCost
          ? { default_cost_price: String(Math.max(0, Number(editCost) || 0)) }
          : {}),
        default_sell_price: String(Math.max(0, Number(editSell) || 0)),
      })
      setEditingId(null)
      setSuccessMsg(`Data "${updated.name}" disimpan.`)
      await loadMasterItems()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan perubahan barang.')
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleDeleteItem(item: MasterItemDto) {
    if (!window.confirm(`Hapus/nonaktifkan "${item.name}" dari daftar Master Barang?`)) return
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const res = await deleteMasterItem(item.public_id)
      setExpandedId(null)
      setSuccessMsg(res.message)
      await loadMasterItems()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menonaktifkan barang.')
    }
  }

  async function handleImportExcel(e: FormEvent) {
    e.preventDefault()
    if (!excelFile) {
      setErrorMsg('Pilih file Excel (.xlsx) terlebih dahulu.')
      return
    }
    setImporting(true)
    setErrorMsg('')
    setSuccessMsg('')
    setImportSummary(null)
    try {
      const res = await importMasterItemsExcel(excelFile, { dryRun })
      setImportSummary(res)
      setSuccessMsg(res.message)
      if (!res.dry_run) {
        setPage(1)
        await loadMasterItems()
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor file Excel.')
    } finally {
      setImporting(false)
    }
  }

  const rangeStart = total === 0 ? 0 : (page - 1) * MASTER_PAGE_SIZE + 1
  const rangeEnd = total === 0 ? 0 : Math.min(total, rangeStart + items.length - 1)
  const incompleteCount = Math.max(
    missingBarcodeCount,
    canViewCost ? missingHppCount : missingBarcodeCount,
  )

  return (
    <AppShell
      title="Master Barang"
      subtitle={`${totalMasterCount.toLocaleString('id-ID')} Barang Tersinkronisasi`}
    >
      {!canViewInv ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Master Barang Tidak Dibuka"
          message="Peran Anda belum memiliki izin melihat Penggudangan & Master Barang."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-3.5">
          {/* Header Ringkas */}
          <div className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="pond-h1 text-[#0B2A3F]">Master Barang Utama</h1>
                <span className="pond-chip bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E]">
                  {totalMasterCount.toLocaleString('id-ID')} item
                </span>
              </div>
              <p className="pond-meta text-[#5B7A8C]">
                Tersinkronisasi otomatis dengan Gudang, Kasir POS, &amp; Tagihan Kuitansi.
              </p>
            </div>

            <div className="flex flex-wrap gap-[6px]">
              <Link
                to="/app/inventory"
                className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12.5px]"
              >
                Kartu Stok
              </Link>
              {canEditInv && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportPanel((v) => !v)
                      setShowAddForm(false)
                    }}
                    className="pond-btn-secondary min-h-[44px] px-3.5 text-[12.5px]"
                  >
                    Impor Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddForm((v) => !v)
                      setShowImportPanel(false)
                    }}
                    className="pond-btn-primary min-h-[44px] px-4 text-[12.5px]"
                  >
                    + Tambah Barang
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 4 Kartu Analitik Data Master & Pergudangan */}
          <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
            {/* 1. Total Master Item */}
            <button
              type="button"
              data-testid="master-kpi-total"
              onClick={resetAllFilters}
              className="pond-card anim-bounce-btn flex min-h-[78px] flex-col justify-between p-2.5 text-left transition hover:bg-[#EFF8FD] lg:p-3.5"
            >
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                Total Master Item
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-[20px] font-extrabold leading-none text-[#0B2A3F]">
                  {totalMasterCount.toLocaleString('id-ID')}
                </span>
                <span className="pond-meta font-semibold text-[#0A6EBD]">
                  {listedOnlineCount} Tampil · {hiddenCount} Off
                </span>
              </div>
            </button>

            {/* 2. Deteksi Kelengkapan Data (HPP & Barcode) */}
            <div className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 lg:p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                  Kelengkapan Data
                </span>
                <span
                  className={`pond-chip px-1.5 py-0.5 text-[10px] font-extrabold ${
                    incompleteCount > 0
                      ? 'bg-[#FEF3C7] text-[#B45309]'
                      : 'bg-[#D9F0FB] text-[#0A6EBD]'
                  }`}
                >
                  {completeMasterCount} lengkap
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {canViewCost && (
                  <button
                    type="button"
                    data-testid="master-kpi-missing-hpp"
                    onClick={() => {
                      setMissingHppOnly((v) => !v)
                      setMissingBarcodeOnly(false)
                      setPage(1)
                    }}
                    className={`pond-chip min-h-[28px] px-2 text-[10.5px] font-extrabold transition ${
                      missingHppOnly
                        ? 'bg-[#EF4444] text-white'
                        : 'bg-[#FEE2E2] text-[#DC2626] hover:bg-[#FECACA]'
                    }`}
                  >
                    HPP 0: {missingHppCount}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="master-kpi-missing-barcode"
                  onClick={() => {
                    setMissingBarcodeOnly((v) => !v)
                    setMissingHppOnly(false)
                    setPage(1)
                  }}
                  className={`pond-chip min-h-[28px] px-2 text-[10.5px] font-extrabold transition ${
                    missingBarcodeOnly
                      ? 'bg-[#0A6EBD] text-white'
                      : 'bg-[#FEF3C7] text-[#B45309] hover:bg-[#FDE68A]'
                  }`}
                >
                  Tanpa Barcode: {missingBarcodeCount}
                </button>
              </div>
            </div>

            {/* 3. Kelompok / Kategori Item */}
            <div className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 lg:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                Kelompok / Kategori
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-[20px] font-extrabold leading-none text-[#0A6EBD]">
                  {categoriesSummary.length}
                </span>
                <span className="pond-meta truncate font-semibold text-[#5B7A8C]">
                  {categoriesSummary[0]
                    ? `Terbanyak: ${categoriesSummary[0].category}`
                    : 'Belum ada kategori'}
                </span>
              </div>
            </div>

            {/* 4. Sebaran Gudang / Cabang */}
            <div className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 lg:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                Gudang &amp; Cabang
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-[20px] font-extrabold leading-none text-[#063A5E]">
                  {locationsSummary.length}
                </span>
                <span className="pond-meta truncate font-semibold text-[#5B7A8C]">
                  {locationsSummary[0]
                    ? `${locationsSummary[0].location_name} (${locationsSummary[0].count})`
                    : 'Belum ada lokasi'}
                </span>
              </div>
            </div>
          </div>

          {syncedMissingCount > 0 && (
            <div className="rounded-[12px] border border-[#2EC5E6]/45 bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#063A5E]">
              {syncedMissingCount} barang dari Gudang / Transaksi baru saja disinkronkan otomatis ke Master Barang.
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#D9F0FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {successMsg}
            </div>
          )}

          {/* Panel Impor Excel (.xlsx) */}
          {showImportPanel && canEditInv && (
            <form onSubmit={handleImportExcel} className="pond-card flex flex-col gap-2.5 p-3 lg:p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="pond-h2 text-[#0B2A3F]">
                    Impor Ribuan / Puluhan Ribu Barang dari Excel
                  </h2>
                  <p className="pond-meta text-[#5B7A8C]">
                    Mendukung file `.xlsx` 1 kolom nama barang (tanpa header) maupun multi-kolom. Aman dari duplikat &amp; tidak membuat jurnal kas palsu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowImportPanel(false)}
                  className="min-h-[38px] rounded-[10px] border border-[#D6EBF7] px-3 text-[12px] font-bold text-[#5B7A8C]"
                >
                  Tutup
                </button>
              </div>

              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => setExcelFile(e.target.files?.[0] ?? null)}
                className="pond-input min-h-[44px] w-full p-2 text-[12.5px]"
              />

              <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-[#0B2A3F]">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  className="h-4 w-4 accent-[#0A6EBD]"
                />
                <span>Mode Simulasi (Cek isi Excel dulu tanpa menyimpan ke database)</span>
              </label>

              <button
                type="submit"
                disabled={importing || !excelFile}
                className="pond-btn-primary min-h-[44px] w-full px-4 text-[13px] disabled:opacity-55 sm:w-auto sm:self-start"
              >
                {importing
                  ? 'Memproses Data Excel...'
                  : dryRun
                    ? 'Jalankan Simulasi Impor'
                    : 'Mulai Impor ke Master Barang'}
              </button>

              {importSummary && (
                <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-2.5 text-[12px] text-[#0B2A3F]">
                  <p className="font-extrabold">
                    {importSummary.dry_run ? 'Hasil Simulasi' : 'Laporan Impor'} ({importSummary.elapsed_seconds} detik)
                  </p>
                  <p className="mt-1">
                    Dibaca: <strong>{importSummary.total_rows_read.toLocaleString('id-ID')}</strong> ·
                    Masuk Baru: <strong>{importSummary.inserted_count.toLocaleString('id-ID')}</strong> ·
                    Diperbarui: <strong>{importSummary.updated_count.toLocaleString('id-ID')}</strong> ·
                    Sudah Sama: <strong>{(importSummary.unchanged_count ?? 0).toLocaleString('id-ID')}</strong> ·
                    Duplikat Dilewati: <strong>{importSummary.skipped_duplicate_in_file.toLocaleString('id-ID')}</strong>
                  </p>
                </div>
              )}
            </form>
          )}

          {/* Panel Tambah 1 Barang */}
          {showAddForm && canEditInv && (
            <form onSubmit={handleCreateItem} className="pond-card flex flex-col gap-2.5 p-3 lg:p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="pond-h2 text-[#0B2A3F]">Tambah Barang Baru</h2>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="min-h-[38px] rounded-[10px] border border-[#D6EBF7] px-3 text-[12px] font-bold text-[#5B7A8C]"
                >
                  Batal
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="pond-meta font-bold">Nama Barang *</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Contoh: Pelet Koi 5kg"
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  />
                </div>
                <div>
                  <label className="pond-meta font-bold">Kode / SKU (Opsional)</label>
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Contoh: PK-001"
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  />
                </div>
                <div>
                  <label className="pond-meta font-bold">Kategori &amp; Satuan</label>
                  <div className="mt-0.5 grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder="Umum"
                      className="pond-input min-h-[44px] w-full px-2.5"
                    />
                    <input
                      type="text"
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                      placeholder="pcs"
                      className="pond-input min-h-[44px] w-full px-2.5"
                    />
                  </div>
                </div>
                {canViewCost && (
                  <div>
                    <label className="pond-meta font-bold">Harga Modal / HPP (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={newCost}
                      onChange={(e) => setNewCost(e.target.value)}
                      className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                    />
                  </div>
                )}
                <div>
                  <label className="pond-meta font-bold">Harga Jual Standar (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={newSell}
                    onChange={(e) => setNewSell(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  />
                </div>
              </div>
              <label
                className={`flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2 text-[12.5px] font-bold text-[#063A5E] ${
                  marketplaceAddonActive ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!marketplaceAddonActive}
                  checked={marketplaceAddonActive && newListedOnline}
                  onChange={(e) => setNewListedOnline(e.target.checked)}
                  className="h-5 w-5 accent-[#0A6EBD]"
                />
                <span>
                  {marketplaceAddonActive
                    ? 'Tampilkan di Marketplace (bila toko aktif)'
                    : 'Tampilkan di Marketplace (perlu Add-On Toko Online aktif)'}
                </span>
              </label>
              <button
                type="submit"
                disabled={savingAdd}
                className="pond-btn-primary min-h-[44px] w-full px-5 text-[13px] disabled:opacity-55 sm:w-auto sm:self-start"
              >
                {savingAdd ? 'Menyimpan...' : 'Simpan Barang'}
              </button>
            </form>
          )}

          {/* Info Status Toko Marketplace */}
          {!marketplaceAddonActive ? (
            <div
              data-testid="master-marketplace-addon-locked-banner"
              className="flex flex-col gap-2 rounded-[14px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3.5 py-2.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="pond-meta font-semibold text-[#355E78]">
                <strong className="text-[#063A5E]">Add-On Toko Online / Marketplace Belum Aktif:</strong>{' '}
                fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.
              </p>
              {isOwner && (
                <Link
                  to="/app/settings/addons"
                  data-testid="master-goto-addon-store-btn"
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] px-3.5 text-[12px] font-extrabold"
                >
                  Buka Toko Add-On
                </Link>
              )}
            </div>
          ) : !outletMarketplacePublic && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#F59E0B]/55 bg-[#FEF3C7] px-3 py-2 text-[#0B2A3F]">
              <p className="pond-meta font-bold text-[#92400E]">
                Status Toko Marketplace sedang Mati: seluruh barang otomatis disembunyikan sampai toko diaktifkan.
              </p>
              <Link
                to="/app/settings/profile"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white"
              >
                Atur Toko
              </Link>
            </div>
          )}

          {/* Pencarian Cepat + Sebaran Kategori & Gudang/Cabang */}
          <div className="pond-card flex flex-col gap-2 p-2.5 lg:p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <input
                  type="search"
                  data-testid="master-smart-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Smart Search nama barang, kode/SKU, barcode, atau kategori..."
                  className="pond-input min-h-[44px] w-full pl-3 pr-8 text-[13px]"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-[13px] font-bold text-[#5B7A8C] hover:bg-[#E6F4FB]"
                  >
                    ×
                  </button>
                )}
              </div>

              {locationsSummary.length > 0 && (
                <select
                  aria-label="Filter Gudang / Cabang / Lokasi"
                  value={selectedLocationKey}
                  onChange={(e) => {
                    setSelectedLocationKey(e.target.value)
                    setPage(1)
                  }}
                  className="pond-input min-h-[44px] px-2.5 text-[12.5px] font-semibold"
                >
                  <option value="">Semua Gudang / Cabang ({totalMasterCount})</option>
                  {locationsSummary.map((loc) => (
                    <option key={loc.location_key} value={loc.location_key}>
                      {loc.location_name} ({loc.count})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Baris Filter Status & Kelompok Item */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                data-testid="master-filter-all"
                onClick={() => {
                  setSelectedCategory('')
                  setSelectedLocationKey('')
                  setMissingHppOnly(false)
                  setMissingBarcodeOnly(false)
                  setPage(1)
                }}
                className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-bold transition ${
                  selectedCategory === '' &&
                  selectedLocationKey === '' &&
                  !missingHppOnly &&
                  !missingBarcodeOnly
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                }`}
              >
                Semua ({totalMasterCount})
              </button>
              {canViewCost && (
                <button
                  type="button"
                  data-testid="master-filter-missing-hpp"
                  onClick={() => {
                    setMissingHppOnly((v) => !v)
                    setPage(1)
                  }}
                  className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-extrabold transition ${
                    missingHppOnly
                      ? 'border-[#EF4444] bg-[#EF4444] text-white'
                      : 'border-[#EF4444]/35 bg-[#FEE2E2]/65 text-[#DC2626] hover:bg-[#FEE2E2]'
                  }`}
                >
                  Belum ada HPP ({missingHppCount.toLocaleString('id-ID')})
                </button>
              )}
              <button
                type="button"
                data-testid="master-filter-missing-barcode"
                onClick={() => {
                  setMissingBarcodeOnly((v) => !v)
                  setPage(1)
                }}
                className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-extrabold transition ${
                  missingBarcodeOnly
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#F59E0B]/55 bg-[#FEF3C7]/70 text-[#B45309] hover:bg-[#FEF3C7]'
                }`}
              >
                Tanpa Barcode ({missingBarcodeCount.toLocaleString('id-ID')})
              </button>
              {categoriesSummary.map((cat) => {
                const active = selectedCategory.toLowerCase() === cat.category.toLowerCase()
                return (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(active ? '' : cat.category)
                      setPage(1)
                    }}
                    className={`pond-chip min-h-[44px] shrink-0 border px-3 text-[11.5px] font-bold transition ${
                      active
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                    }`}
                  >
                    {cat.category} ({cat.count})
                  </button>
                )
              })}
            </div>
          </div>

          {/* Daftar Master Barang (20 Item/Halaman) */}
          {loading ? (
            <CardLoadingSkeleton variant="list" rows={5} label="Memuat Master Barang..." />
          ) : items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[#5B7A8C]">
              {missingHppOnly
                ? 'Semua barang di Master Barang sudah memiliki HPP.'
                : missingBarcodeOnly
                  ? 'Semua barang pada filter ini sudah memiliki barcode.'
                  : debouncedQuery
                    ? `Tidak ada barang yang cocok dengan "${debouncedQuery}".`
                    : 'Belum ada data di Master Barang. Klik "Impor Excel (.xlsx)" atau "+ Tambah Barang".'}
            </div>
          ) : (
            <div className="flex flex-col gap-[6px]">
              {items.map((item, idx) => {
                const isExpanded = expandedId === item.public_id
                const isEditing = editingId === item.public_id
                const isQuickHppOpen = quickHppId === item.public_id
                const sellVal = Number(item.default_sell_price || 0)
                const missingHpp =
                  canViewCost &&
                  (item.default_cost_price === null ||
                    Number(item.default_cost_price || 0) <= 0)
                const locLabel =
                  (item.warehouse_names && item.warehouse_names.length > 0
                    ? item.warehouse_names.join(', ')
                    : item.branch_name) || 'Master Umum'

                return (
                  <article
                    key={item.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === item.public_id ? null : item.public_id))
                        }
                        className="flex min-h-[44px] min-w-[200px] flex-1 items-center justify-between gap-2 text-left transition hover:opacity-85"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                              {item.category}
                            </span>
                            <span className="pond-chip bg-[#EFF8FD] px-2 py-0.5 text-[10px] font-semibold text-[#5B7A8C]">
                              {locLabel}
                            </span>
                            {typeof item.live_stock_qty === 'number' && (
                              <span
                                className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                  item.live_stock_qty < 10
                                    ? 'bg-[#FEF3C7] text-[#B45309]'
                                    : 'bg-[#EFF8FD] text-[#0A6EBD]'
                                }`}
                              >
                                Stok: {item.live_stock_qty} {item.unit_label}
                              </span>
                            )}
                            {missingHpp && (
                              <span className="pond-chip shrink-0 bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]">
                                Belum ada HPP
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[13px] font-bold text-[#0B2A3F]">
                            {item.name}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <span className="text-[12.5px] font-extrabold text-[#0A6EBD]">
                            {sellVal > 0 ? formatRupiah(item.default_sell_price) : item.unit_label}
                          </span>
                          {item.barcode && (
                            <p className="text-[10px] font-semibold text-[#5B7A8C]">
                              BC: {item.barcode}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {canEditInv && (
                          <button
                            type="button"
                            disabled={togglingMktId === item.public_id || !marketplaceAddonActive}
                            data-testid={`master-marketplace-toggle-${item.public_id}`}
                            onClick={() => void handleToggleMasterMarketplace(item)}
                            aria-pressed={marketplaceAddonActive && (item.is_listed_online ?? true)}
                            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border px-2.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-55 ${
                              !marketplaceAddonActive
                                ? 'border-[#D6EBF7] bg-[#F1F6FA] text-[#5B7A8C]'
                                : (item.is_listed_online ?? true)
                                  ? outletMarketplacePublic
                                    ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E] hover:bg-[#BAE6FD]'
                                    : 'border-[#F59E0B]/55 bg-[#FEF3C7] text-[#92400E]'
                                  : 'border-[#D6EBF7] bg-white text-[#5B7A8C]'
                            }`}
                          >
                            {togglingMktId === item.public_id
                              ? '...'
                              : !marketplaceAddonActive
                                ? 'Butuh Add-On'
                                : (item.is_listed_online ?? true)
                                  ? outletMarketplacePublic
                                    ? 'Tampil'
                                    : 'Tampil*'
                                  : 'Tampil: Off'}
                          </button>
                        )}

                        {canViewCost && canEditInv && missingHpp && (
                          <button
                            type="button"
                            data-testid={`master-fill-hpp-btn-${item.public_id}`}
                            onClick={() => {
                              if (isQuickHppOpen) {
                                setQuickHppId(null)
                                setQuickHppVal('')
                              } else {
                                setQuickHppId(item.public_id)
                                setQuickHppVal('')
                              }
                            }}
                            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                          >
                            {isQuickHppOpen ? 'Tutup' : 'Isi HPP'}
                          </button>
                        )}
                      </div>
                    </div>

                    {isQuickHppOpen && canViewCost && canEditInv && (
                      <div className="border-t border-[#2EC5E6]/40 bg-[#EFF8FD] px-3 py-2.5">
                        <p className="pond-meta font-bold text-[#063A5E]">
                          Isi HPP untuk {item.name} (Rp)
                        </p>
                        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <RupiahInput
                            value={quickHppVal}
                            onChange={setQuickHppVal}
                            placeholder="Contoh: 25.000"
                            autoFocus
                            testId={`master-quick-hpp-input-${item.public_id}`}
                            className="min-h-[44px] flex-1"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={savingQuickHpp}
                              data-testid={`master-save-hpp-btn-${item.public_id}`}
                              onClick={() => void handleSaveQuickHpp(item)}
                              className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[12px] sm:flex-none disabled:opacity-55"
                            >
                              {savingQuickHpp ? 'Menyimpan...' : 'Simpan HPP'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setQuickHppId(null)
                                setQuickHppVal('')
                              }}
                              className="min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-bold text-[#5B7A8C]"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="border-t border-[#EAF4FA] bg-[#EFF8FD] px-3 py-2.5 text-[12px]">
                        {isEditing ? (
                          <div className="flex flex-col gap-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="pond-meta font-bold">Nama Barang</label>
                                <input
                                  type="text"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                              <div>
                                <label className="pond-meta font-bold">Kode / SKU</label>
                                <input
                                  type="text"
                                  value={editCode}
                                  onChange={(e) => setEditCode(e.target.value)}
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                              <div>
                                <label className="pond-meta font-bold">
                                  Barcode / QR{' '}
                                  {editBarcode.trim()
                                    ? `(${formatBarcodeLabel(detectBarcodeFormatClient(editBarcode))})`
                                    : '(Opsional)'}
                                </label>
                                <input
                                  type="text"
                                  value={editBarcode}
                                  onChange={(e) => setEditBarcode(e.target.value)}
                                  placeholder="899..."
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                              <div>
                                <label className="pond-meta font-bold">Kategori</label>
                                <input
                                  type="text"
                                  value={editCategory}
                                  onChange={(e) => setEditCategory(e.target.value)}
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                              <div>
                                <label className="pond-meta font-bold">Satuan</label>
                                <input
                                  type="text"
                                  value={editUnit}
                                  onChange={(e) => setEditUnit(e.target.value)}
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                              {canViewCost && (
                                <div>
                                  <label className="pond-meta font-bold">Harga Modal / HPP (Rp)</label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={editCost}
                                    onChange={(e) => setEditCost(e.target.value)}
                                    className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                  />
                                </div>
                              )}
                              <div>
                                <label className="pond-meta font-bold">Harga Jual (Rp)</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={editSell}
                                  onChange={(e) => setEditSell(e.target.value)}
                                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => void handleSaveEdit(item.public_id)}
                                className="pond-btn-primary min-h-[44px] px-4 text-[12px]"
                              >
                                {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-4 text-[12px] font-bold text-[#5B7A8C]"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#5B7A8C]">
                              <span>
                                Kategori: <strong className="text-[#0B2A3F]">{item.category}</strong>
                              </span>
                              <span>
                                Lokasi: <strong className="text-[#0B2A3F]">{locLabel}</strong>
                              </span>
                              <span>
                                Satuan: <strong className="text-[#0B2A3F]">{item.unit_label}</strong>
                              </span>
                              {item.item_code && (
                                <span>
                                  Kode: <strong className="text-[#0B2A3F]">{item.item_code}</strong>
                                </span>
                              )}
                              {item.barcode && (
                                <span>
                                  Barcode:{' '}
                                  <strong className="text-[#0A6EBD]">
                                    {item.barcode} ({formatBarcodeLabel(item.barcode_format)})
                                  </strong>
                                </span>
                              )}
                              {canViewCost && (
                                <span>
                                  Modal:{' '}
                                  {Number(item.default_cost_price || 0) > 0 &&
                                  item.default_cost_price !== null ? (
                                    <strong className="text-[#0B2A3F]">
                                      {formatRupiah(item.default_cost_price)}
                                    </strong>
                                  ) : (
                                    <strong className="text-[#DC2626]">Belum ada HPP</strong>
                                  )}
                                </span>
                              )}
                              <span>
                                Harga Jual: <strong className="text-[#0B2A3F]">{formatRupiah(item.default_sell_price)}</strong>
                              </span>
                            </div>
                            {(canEditInv || canDeleteInv) && (
                              <div className="flex gap-1.5">
                                {canEditInv && (
                                  <button
                                    type="button"
                                    onClick={() => startEditItem(item)}
                                    className="min-h-[44px] rounded-[10px] border border-[#D6EBF7] bg-white px-3 text-[11.5px] font-bold text-[#0A6EBD]"
                                  >
                                    Ubah Harga / Info
                                  </button>
                                )}
                                {canDeleteInv && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteItem(item)}
                                    className="min-h-[44px] rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-3 text-[11.5px] font-bold text-[#DC2626]"
                                  >
                                    Hapus
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          {/* Paginasi 20 Item per Halaman */}
          {!loading && total > 0 && (
            <div className="pond-card flex flex-wrap items-center justify-between gap-2 p-2.5 px-3">
              <span className="text-[12px] font-semibold text-[#5B7A8C]">
                Menampilkan {rangeStart}–{rangeEnd} dari{' '}
                <strong className="text-[#0B2A3F]">{total.toLocaleString('id-ID')}</strong> item ·
                Halaman <strong className="text-[#0B2A3F]">{page}</strong> /{' '}
                {totalPages.toLocaleString('id-ID')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  data-testid="master-prev-page"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#EFF8FD] disabled:opacity-45"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  data-testid="master-next-page"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[44px] rounded-[12px] border border-[#0A6EBD] bg-[#0A6EBD] px-4 text-[12.5px] font-bold text-white hover:bg-[#063A5E] disabled:opacity-45"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  )
}
