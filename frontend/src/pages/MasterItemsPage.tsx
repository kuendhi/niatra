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
  type MasterItemDto,
  type MasterItemImportResultDto,
} from '../services/masterItemService'
import { useAuth } from '../stores/authStore'
import { useAccess } from '../utils/access'
import { detectBarcodeFormatClient, formatBarcodeLabel, normalizeBarcodeInput } from '../utils/barcodeFormat'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

export function MasterItemsPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canViewInv = canAccess('inventory', 'view')
  const canEditInv = canAccess('inventory', 'create_edit')
  const canDeleteInv = canAccess('inventory', 'delete')

  const [items, setItems] = useState<MasterItemDto[]>([])
  const [outletMarketplacePublic, setOutletMarketplacePublic] = useState<boolean>(
    Boolean(user?.tenant?.is_public_marketplace),
  )
  const [togglingMktId, setTogglingMktId] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [categories, setCategories] = useState<string[]>([])
  const [canViewCost, setCanViewCost] = useState(false)
  const [missingHppCount, setMissingHppCount] = useState<number>(0)

  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [missingHppOnly, setMissingHppOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Input HPP ringkas bertahap hanya untuk baris yang diketuk
  const [quickHppId, setQuickHppId] = useState<string | null>(null)
  const [quickHppVal, setQuickHppVal] = useState('')
  const [savingQuickHpp, setSavingQuickHpp] = useState(false)

  // Accordion detail per item (tertutup: judul saja)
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
        missingHpp: missingHppOnly,
        page,
        pageSize: 25,
      })
      setItems(res.items)
      setTotal(res.total)
      setTotalPages(res.total_pages)
      setCategories(res.categories)
      setCanViewCost(res.can_view_cost)
      if (typeof res.outlet_is_public_marketplace === 'boolean') {
        setOutletMarketplacePublic(res.outlet_is_public_marketplace)
      }
      if (typeof res.missing_hpp_count === 'number') {
        setMissingHppCount(res.missing_hpp_count)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Master Barang.')
    } finally {
      setLoading(false)
    }
  }, [canViewInv, debouncedQuery, missingHppOnly, page, selectedCategory])

  useEffect(() => {
    void loadMasterItems()
  }, [loadMasterItems])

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
    const nextListed = !(item.is_listed_online ?? true)
    setTogglingMktId(item.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateMasterItemMarketplace(item.public_id, nextListed)
      setItems((prev) => prev.map((row) => (row.public_id === updated.public_id ? updated : row)))
      if (updated.is_listed_online) {
        setSuccessMsg(
          outletMarketplacePublic
            ? `"${updated.name}" sekarang Tampil di Marketplace.`
            : `"${updated.name}" diatur Tampil, namun masih tertahan karena toko Marketplace sedang mati.`,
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
      const wasMissing =
        item.default_cost_price === null || Number(item.default_cost_price || 0) <= 0
      if (wasMissing) {
        setMissingHppCount((prev) => Math.max(0, prev - 1))
      }
      setItems((prev) => {
        if (missingHppOnly) {
          return prev.filter((row) => row.public_id !== item.public_id)
        }
        return prev.map((row) => (row.public_id === item.public_id ? updated : row))
      })
      if (missingHppOnly) {
        setTotal((prev) => Math.max(0, prev - 1))
      }
      setQuickHppId(null)
      setQuickHppVal('')
      setSuccessMsg(`HPP '${updated.name}' disimpan (${formatRupiah(hppNum)}).`)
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

  return (
    <AppShell
      title="Master Barang"
      subtitle={`${total.toLocaleString('id-ID')} Barang Siap Pakai`}
    >
      {!canViewInv ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Master Barang Tidak Dibuka"
          message="Peran Anda belum memiliki izin melihat Penggudangan & Master Barang."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header Ringkas */}
          <div className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="pond-h1 text-[var(--blue-navy-text)]">Master Barang Utama</h1>
                <span className="pond-chip bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--blue-deep)]">
                  {total.toLocaleString('id-ID')} item
                </span>
              </div>
              <p className="pond-meta text-[var(--text-muted)]">
                Otomatis muncul saat mengetik nama barang di Kasir POS, Buat Kuitansi, &amp; Gudang.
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

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {successMsg}
            </div>
          )}

          {/* Panel Impor Excel (.xlsx) */}
          {showImportPanel && canEditInv && (
            <form onSubmit={handleImportExcel} className="pond-card flex flex-col gap-2.5 p-3 lg:p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                    Impor Ribuan / Puluhan Ribu Barang dari Excel
                  </h2>
                  <p className="pond-meta text-[var(--text-muted)]">
                    Mendukung file `.xlsx` 1 kolom nama barang (tanpa header) maupun multi-kolom. Aman dari duplikat &amp; tidak membuat jurnal kas palsu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowImportPanel(false)}
                  className="min-h-[38px] rounded-[10px] border border-[var(--border)] px-3 text-[12px] font-bold text-[var(--text-muted)]"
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

              <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-[var(--blue-navy-text)]">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  className="h-4 w-4 accent-[var(--blue-pond)]"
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
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 text-[12px] text-[var(--blue-navy-text)]">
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
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">Tambah Barang Baru</h2>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="min-h-[38px] rounded-[10px] border border-[var(--border)] px-3 text-[12px] font-bold text-[var(--text-muted)]"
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
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2 text-[12.5px] font-bold text-[#063A5E]">
                <input
                  type="checkbox"
                  checked={newListedOnline}
                  onChange={(e) => setNewListedOnline(e.target.checked)}
                  className="h-5 w-5 accent-[#0A6EBD]"
                />
                <span>Tampilkan di Marketplace (bila toko aktif)</span>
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
          {!outletMarketplacePublic && (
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

          {/* Pencarian & Filter Kategori */}
          <div className="pond-card flex flex-col gap-2 p-2.5 lg:p-3.5">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama atau kode barang (ketik min. 2 huruf)..."
              className="pond-input min-h-[44px] w-full px-3"
            />
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                data-testid="master-filter-all"
                onClick={() => {
                  setSelectedCategory('')
                  setMissingHppOnly(false)
                  setPage(1)
                }}
                className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-bold transition ${
                  selectedCategory === '' && !missingHppOnly
                    ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                    : 'border-[var(--border)] bg-white text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                }`}
              >
                Semua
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
                      ? 'border-[#DC2626] bg-[#DC2626] text-white'
                      : 'border-[#DC2626]/35 bg-[#FEE2E2]/65 text-[#DC2626] hover:bg-[#FEE2E2]'
                  }`}
                >
                  Belum ada HPP ({missingHppCount.toLocaleString('id-ID')})
                </button>
              )}
              {categories.length > 1 &&
                categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat)
                      setMissingHppOnly(false)
                      setPage(1)
                    }}
                    className={`pond-chip min-h-[44px] shrink-0 border px-3 text-[11.5px] font-bold ${
                      selectedCategory === cat && !missingHppOnly
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                        : 'border-[var(--border)] bg-white text-[var(--blue-deep)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
            </div>
          </div>

          {/* Daftar Master Barang (Accordion Rapi per Item) */}
          {loading ? (
            <CardLoadingSkeleton variant="list" rows={5} label="Memuat Master Barang..." />
          ) : items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              {missingHppOnly
                ? 'Semua barang di Master Barang sudah memiliki HPP.'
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

                return (
                  <article
                    key={item.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card overflow-hidden"
                  >
                    <div className="flex items-center gap-1.5 px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === item.public_id ? null : item.public_id))
                        }
                        className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left transition hover:opacity-85"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="truncate text-[13px] font-bold text-[var(--blue-navy-text)]">
                            {item.name}
                          </span>
                          {missingHpp && (
                            <span className="pond-chip shrink-0 bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]">
                              Belum ada HPP
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[12px] font-extrabold text-[var(--blue-pond)]">
                          {sellVal > 0 ? formatRupiah(item.default_sell_price) : item.unit_label}
                        </span>
                      </button>

                      {canEditInv && (
                        <button
                          type="button"
                          disabled={togglingMktId === item.public_id}
                          data-testid={`master-marketplace-toggle-${item.public_id}`}
                          onClick={() => void handleToggleMasterMarketplace(item)}
                          aria-pressed={item.is_listed_online ?? true}
                          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border px-2.5 text-[11px] font-bold transition disabled:opacity-55 ${
                            (item.is_listed_online ?? true)
                              ? outletMarketplacePublic
                                ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E] hover:bg-[#BAE6FD]'
                                : 'border-[#F59E0B]/55 bg-[#FEF3C7] text-[#92400E]'
                              : 'border-[var(--border)] bg-white text-[var(--text-muted)]'
                          }`}
                        >
                          {togglingMktId === item.public_id
                            ? '...'
                            : (item.is_listed_online ?? true)
                              ? outletMarketplacePublic
                                ? 'Tampil'
                                : 'Siap (Toko Mati)'
                              : 'Sembunyi'}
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
                          className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                        >
                          {isQuickHppOpen ? 'Tutup' : 'Isi HPP'}
                        </button>
                      )}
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
                              className="min-h-[44px] rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12px] font-bold text-[var(--text-muted)]"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className="border-t border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] px-3 py-2.5 text-[12px]">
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
                                className="pond-btn-primary min-h-[42px] px-4 text-[12px]"
                              >
                                {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="min-h-[42px] rounded-[12px] border border-[var(--border)] bg-white px-4 text-[12px] font-bold text-[var(--text-muted)]"
                              >
                                Batal
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-muted)]">
                              <span>
                                Kategori: <strong className="text-[var(--blue-navy-text)]">{item.category}</strong>
                              </span>
                              <span>
                                Satuan: <strong className="text-[var(--blue-navy-text)]">{item.unit_label}</strong>
                              </span>
                              {item.item_code && (
                                <span>
                                  Kode: <strong className="text-[var(--blue-navy-text)]">{item.item_code}</strong>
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
                                    <strong className="text-[var(--blue-navy-text)]">
                                      {formatRupiah(item.default_cost_price)}
                                    </strong>
                                  ) : (
                                    <strong className="text-[#DC2626]">Belum ada HPP</strong>
                                  )}
                                </span>
                              )}
                              <span>
                                Harga Jual: <strong className="text-[var(--blue-navy-text)]">{formatRupiah(item.default_sell_price)}</strong>
                              </span>
                            </div>
                            {(canEditInv || canDeleteInv) && (
                              <div className="flex gap-1.5">
                                {canEditInv && (
                                  <button
                                    type="button"
                                    onClick={() => startEditItem(item)}
                                    className="min-h-[38px] rounded-[10px] border border-[var(--border)] bg-white px-3 text-[11.5px] font-bold text-[var(--blue-pond)]"
                                  >
                                    Ubah Harga / Info
                                  </button>
                                )}
                                {canDeleteInv && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteItem(item)}
                                    className="min-h-[38px] rounded-[10px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 text-[11.5px] font-bold text-[var(--danger)]"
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

          {/* Paginasi Ringkas */}
          {totalPages > 1 && (
            <div className="pond-card flex items-center justify-between gap-2 p-2.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="pond-btn-secondary min-h-[44px] px-4 text-[12.5px] disabled:opacity-45"
              >
                Sebelumnya
              </button>
              <span className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                Hal {page} / {totalPages.toLocaleString('id-ID')}
              </span>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="pond-btn-secondary min-h-[44px] px-4 text-[12.5px] disabled:opacity-45"
              >
                Berikutnya
              </button>
            </div>
          )}
        </div>
      )}
    </AppShell>
  )
}
