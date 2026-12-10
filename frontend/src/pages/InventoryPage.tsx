import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { BarcodeCameraScannerModal } from '../components/BarcodeCameraScannerModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import {
  BarcodeLabelPrintModal,
  type BarcodeLabelTargetItem,
} from '../components/inventory/BarcodeLabelPrintModal'
import { RupiahInput } from '../components/RupiahInput'
import { SmartItemNameInput } from '../components/SmartItemNameInput'
import { VoiceMicButton } from '../components/VoiceMicButton'
import {
  createMasterItem,
  updateMasterItem,
  updateMasterItemMarketplace,
} from '../services/masterItemService'
import {
  createInventoryStockIn,
  exportInventoryStockCardsPdf,
  getInventoryMovements,
  getInventoryStockCards,
  getPosBootstrap,
  toggleKoiOnlineQuick,
  updateInventoryMovementBarcode,
  updateInventoryMovementHpp,
  updateInventoryMovementMarketplace,
  updateKoiItemQuick,
  type InventoryMovementDto,
  type InventoryMovementType,
  type InventoryStockCardItemDto,
  type PosBootstrapDto,
} from '../services/posService'
import { useAuth } from '../stores/authStore'
import { MARKETPLACE_ADDON_CODE, useAccess } from '../utils/access'
import {
  BARCODE_FORMAT_OPTIONS,
  detectBarcodeFormatClient,
  formatBarcodeLabel,
  normalizeBarcodeInput,
} from '../utils/barcodeFormat'
import { formatTanggalJamId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

const PAGE_SIZE = 20

const MOVEMENT_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Semua' },
  { value: 'auto_in', label: 'Auto-In POS' },
  { value: 'stock_in', label: 'Stok Masuk' },
  { value: 'sale_out', label: 'Terjual' },
  { value: 'adjustment', label: 'Penyesuaian' },
]

function movementBadge(type: InventoryMovementType): {
  label: string
  className: string
  isOutbound: boolean
} {
  if (type === 'auto_in') {
    return {
      label: 'Auto-In POS',
      className: 'bg-[#D9F0FB] text-[#0A6EBD]',
      isOutbound: false,
    }
  }
  if (type === 'stock_in') {
    return {
      label: 'Stok Masuk',
      className: 'bg-[#D9F0FB] text-[#063A5E]',
      isOutbound: false,
    }
  }
  if (type === 'sale_out') {
    return {
      label: 'Terjual POS',
      className: 'bg-[#FEE2E2] text-[#DC2626]',
      isOutbound: true,
    }
  }
  return {
    label: 'Penyesuaian',
    className: 'bg-[#FEF3C7] text-[#B45309]',
    isOutbound: false,
  }
}

function hasMissingHppValue(rawCost: string | null | undefined): boolean {
  if (rawCost === null || rawCost === undefined || rawCost === '') return true
  const num = Number(rawCost)
  return !Number.isFinite(num) || num <= 0
}

type BarcodeEditTarget =
  | { kind: 'card'; card: InventoryStockCardItemDto }
  | { kind: 'movement'; mov: InventoryMovementDto }

export function InventoryPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const canViewInv = canAccess('inventory', 'view')
  const canEditInv = canAccess('inventory', 'create_edit')
  const isOwner = user?.role === 'owner'
  const marketplaceAddonActive = hasAddon(MARKETPLACE_ADDON_CODE)

  const [viewMode, setViewMode] = useState<'cards' | 'movements'>('cards')

  // Pencarian, filter, paginasi 20 item
  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [criticalOnly, setCriticalOnly] = useState(false)
  const [page, setPage] = useState(1)

  // State Kartu Stok Aktif
  const [stockCards, setStockCards] = useState<InventoryStockCardItemDto[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [categories, setCategories] = useState<string[]>([])
  const [criticalStockCount, setCriticalStockCount] = useState(0)
  const [totalStockUnits, setTotalStockUnits] = useState(0)
  const [totalInventoryValue, setTotalInventoryValue] = useState<string | null>(null)

  // State Riwayat Mutasi
  const [movements, setMovements] = useState<InventoryMovementDto[]>([])
  const [movTotal, setMovTotal] = useState(0)
  const [movTotalPages, setMovTotalPages] = useState(1)
  const [filterType, setFilterType] = useState('')
  const [missingHppOnly, setMissingHppOnly] = useState(false)
  const [missingHppTotalCount, setMissingHppTotalCount] = useState<number>(0)

  const [canViewCost, setCanViewCost] = useState(false)
  const [outletMarketplacePublic, setOutletMarketplacePublic] = useState<boolean>(
    Boolean(user?.tenant?.is_public_marketplace),
  )
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [bootstrap, setBootstrap] = useState<PosBootstrapDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Input HPP bertahap inline
  const [quickHppId, setQuickHppId] = useState<string | null>(null)
  const [quickHppVal, setQuickHppVal] = useState('')
  const [savingQuickHpp, setSavingQuickHpp] = useState(false)

  // Modal opsional Barcode & Scan kamera pencarian
  const [barcodeEditTarget, setBarcodeEditTarget] = useState<BarcodeEditTarget | null>(null)
  const [barcodeInputVal, setBarcodeInputVal] = useState('')
  const [barcodeFormatOverride, setBarcodeFormatOverride] = useState<string>('')
  const [savingBarcode, setSavingBarcode] = useState(false)
  const [barcodeCameraTarget, setBarcodeCameraTarget] = useState<'edit' | 'search' | null>(null)

  // Modal Cetak Label Barcode (Thermal / USB / Bluetooth)
  const [labelPrintTarget, setLabelPrintTarget] = useState<BarcodeLabelTargetItem | null>(null)

  // Modal + Catat Stok Masuk
  const [modalOpen, setModalOpen] = useState(false)
  const [itemSource, setItemSource] = useState<'manual' | 'catalog'>('manual')
  const [selectedWarehousePublicId, setSelectedWarehousePublicId] = useState('')
  const [selectedKoiPublicId, setSelectedKoiPublicId] = useState('')
  const [manualItemName, setManualItemName] = useState('')
  const [manualCategory, setManualCategory] = useState('Umum')
  const [manualUnitLabel, setManualUnitLabel] = useState('pcs')
  const [stockMovementType, setStockMovementType] = useState<'stock_in' | 'adjustment'>('stock_in')
  const [qtyInput, setQtyInput] = useState('1')
  const [unitCostInput, setUnitCostInput] = useState('0')
  const [creditAccountCode, setCreditAccountCode] = useState<'2101' | '1101' | '1102' | '3101'>('2101')
  const [stockListedOnline, setStockListedOnline] = useState(true)
  const [notesInput, setNotesInput] = useState('')
  const [savingStock, setSavingStock] = useState(false)

  const searchTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    searchTimerRef.current = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim())
      setPage(1)
    }, 260)
    return () => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    }
  }, [searchInput])

  const loadBootstrap = useCallback(async () => {
    if (!canViewInv) return
    const bootRes = await getPosBootstrap().catch(() => null)
    if (!bootRes) return
    setBootstrap(bootRes)
    setCanViewCost(Boolean(bootRes.can_view_cost))
    const defWh = bootRes.warehouses.find((w) => w.is_default_warehouse) || bootRes.warehouses[0]
    if (defWh && !selectedWarehousePublicId) {
      setSelectedWarehousePublicId(defWh.public_id)
    }
    if (bootRes.catalog_items.length > 0 && !selectedKoiPublicId) {
      setSelectedKoiPublicId(bootRes.catalog_items[0].public_id)
    }
  }, [canViewInv, selectedKoiPublicId, selectedWarehousePublicId])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  const loadData = useCallback(async () => {
    if (!canViewInv) return
    setLoading(true)
    setErrorMsg('')
    try {
      const [cardRes, movRes] = await Promise.all([
        getInventoryStockCards({
          branch_public_id: selectedBranchId || undefined,
          q: debouncedQuery || undefined,
          category: selectedCategory || undefined,
          critical_only: criticalOnly,
          page: viewMode === 'cards' ? page : 1,
          page_size: PAGE_SIZE,
        }),
        getInventoryMovements({
          branch_public_id: selectedBranchId || undefined,
          movement_type: viewMode === 'movements' ? filterType || undefined : undefined,
          q: viewMode === 'movements' ? debouncedQuery || undefined : undefined,
          category: viewMode === 'movements' ? selectedCategory || undefined : undefined,
          critical_only: viewMode === 'movements' ? criticalOnly : false,
          missing_hpp: missingHppOnly,
          page: viewMode === 'movements' ? page : 1,
          page_size: PAGE_SIZE,
        }),
      ])

      setStockCards(cardRes.items)
      setTotalItems(cardRes.total)
      setTotalPages(Math.max(1, cardRes.total_pages || 1))
      setCategories(cardRes.categories || [])
      setCriticalStockCount(cardRes.critical_stock_count || 0)
      setTotalStockUnits(cardRes.total_stock_units || 0)
      setTotalInventoryValue(cardRes.total_inventory_value)
      setCanViewCost(cardRes.can_view_cost)
      setOutletMarketplacePublic(Boolean(cardRes.outlet_is_public_marketplace))

      setMovements(movRes.items)
      setMovTotal(movRes.total)
      setMovTotalPages(Math.max(1, movRes.total_pages || 1))
      setMissingHppTotalCount(movRes.missing_hpp_count ?? 0)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat kartu stok gudang.')
    } finally {
      setLoading(false)
    }
  }, [
    canViewInv,
    criticalOnly,
    debouncedQuery,
    filterType,
    missingHppOnly,
    page,
    selectedBranchId,
    selectedCategory,
    viewMode,
  ])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const zeroStockCount = useMemo(
    () => stockCards.filter((c) => c.stock_qty <= 0).length,
    [stockCards],
  )

  function openBarcodeEditorForCard(card: InventoryStockCardItemDto) {
    setBarcodeEditTarget({ kind: 'card', card })
    setBarcodeInputVal(card.barcode || '')
    setBarcodeFormatOverride(card.barcode_format || '')
  }

  function openBarcodeEditorForMov(mov: InventoryMovementDto) {
    setBarcodeEditTarget({ kind: 'movement', mov })
    setBarcodeInputVal(mov.barcode || '')
    setBarcodeFormatOverride(mov.barcode_format || '')
  }

  function openLabelModalForCard(card: InventoryStockCardItemDto) {
    const fallbackCode = card.barcode || card.item_code || card.public_id.slice(-10).toUpperCase()
    setLabelPrintTarget({
      itemName: card.item_name,
      codeValue: fallbackCode,
      barcodeFormat: card.barcode_format,
      category: card.category,
      sellPrice: card.sell_price,
      unitLabel: card.unit_label,
    })
  }

  function openLabelModalForMov(mov: InventoryMovementDto) {
    const fallbackCode = mov.barcode || mov.public_id.slice(-10).toUpperCase()
    setLabelPrintTarget({
      itemName: mov.item_name,
      codeValue: fallbackCode,
      barcodeFormat: mov.barcode_format,
      category: mov.category || 'Stok Gudang',
      unitLabel: mov.unit_label || 'pcs',
    })
  }

  async function handleExportPdfStock() {
    setExportingPdf(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const delivery = await exportInventoryStockCardsPdf({
        branch_public_id: selectedBranchId || undefined,
        q: debouncedQuery || undefined,
        category: selectedCategory || undefined,
        critical_only: criticalOnly,
      })
      setSuccessMsg(
        delivery === 'android_bridge' || delivery === 'android_url'
          ? 'PDF Laporan Stok terkelompok disimpan & siap dibuka di HP.'
          : 'PDF Laporan Stok terkelompok (semua item) berhasil diunduh.',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor PDF Kartu Stok.')
    } finally {
      setExportingPdf(false)
    }
  }

  async function handleSaveBarcode(clear = false) {
    if (!barcodeEditTarget) return
    const cleanCode = clear ? '' : normalizeBarcodeInput(barcodeInputVal)
    if (!clear && !cleanCode) {
      setErrorMsg('Isi kode barcode/QR terlebih dahulu atau klik Hapus.')
      return
    }
    const resolvedFormat = cleanCode
      ? detectBarcodeFormatClient(cleanCode, barcodeFormatOverride || undefined)
      : null
    setSavingBarcode(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      if (barcodeEditTarget.kind === 'movement') {
        const updated = await updateInventoryMovementBarcode(
          barcodeEditTarget.mov.public_id,
          cleanCode || null,
          resolvedFormat,
        )
        setSuccessMsg(
          cleanCode
            ? `Barcode '${updated.item_name}' (${formatBarcodeLabel(updated.barcode_format)}) disimpan.`
            : `Barcode '${updated.item_name}' dihapus.`,
        )
      } else {
        const card = barcodeEditTarget.card
        if (card.source_kind === 'koi_catalog') {
          const koiPub = card.public_id.replace(/^koi:/, '')
          await updateKoiItemQuick(koiPub, {
            barcode: cleanCode || null,
            barcode_format: resolvedFormat,
          })
        } else if (card.master_item_public_id) {
          await updateMasterItem(card.master_item_public_id, {
            barcode: cleanCode || null,
            barcode_format: resolvedFormat,
          })
        } else {
          await createMasterItem({
            name: card.item_name,
            category: card.category || 'Umum',
            unit_label: card.unit_label || 'pcs',
            barcode: cleanCode || null,
            barcode_format: resolvedFormat,
            default_cost_price: card.unit_hpp || '0.00',
            default_sell_price: card.sell_price || '0.00',
            default_stock_qty: card.stock_qty,
            is_listed_online: card.is_listed_online,
          })
        }
        setSuccessMsg(
          cleanCode
            ? `Barcode '${card.item_name}' (${formatBarcodeLabel(resolvedFormat)}) disimpan.`
            : `Barcode '${card.item_name}' dihapus.`,
        )
      }
      setBarcodeEditTarget(null)
      setBarcodeInputVal('')
      setBarcodeFormatOverride('')
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan barcode barang.')
    } finally {
      setSavingBarcode(false)
    }
  }

  async function handleToggleCardMarketplace(card: InventoryStockCardItemDto) {
    if (!canEditInv || togglingId) return
    if (!marketplaceAddonActive) {
      setErrorMsg(
        'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.',
      )
      return
    }
    const nextListed = !card.is_listed_online
    setTogglingId(card.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      if (card.source_kind === 'koi_catalog') {
        const koiPub = card.public_id.replace(/^koi:/, '')
        await toggleKoiOnlineQuick(koiPub, nextListed)
      } else if (card.master_item_public_id) {
        await updateMasterItemMarketplace(card.master_item_public_id, nextListed)
      } else {
        await createMasterItem({
          name: card.item_name,
          category: card.category || 'Umum',
          unit_label: card.unit_label || 'pcs',
          default_cost_price: card.unit_hpp || '0.00',
          default_sell_price: card.sell_price || '0.00',
          default_stock_qty: card.stock_qty,
          is_listed_online: nextListed,
        })
      }
      setSuccessMsg(
        nextListed
          ? outletMarketplacePublic
            ? `"${card.item_name}" aktif Tampil di Marketplace.`
            : `"${card.item_name}" diatur Tampil (toko Marketplace masih privat).`
          : `"${card.item_name}" disembunyikan dari Marketplace.`,
      )
      await loadData()
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status tampil marketplace.',
      )
    } finally {
      setTogglingId(null)
    }
  }

  async function handleToggleMovementMarketplace(mov: InventoryMovementDto) {
    if (!canEditInv || togglingId) return
    if (!marketplaceAddonActive) {
      setErrorMsg(
        'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.',
      )
      return
    }
    const nextListed = !(mov.is_listed_online ?? true)
    setTogglingId(mov.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateInventoryMovementMarketplace(mov.public_id, nextListed)
      setSuccessMsg(
        updated.is_listed_online
          ? `"${updated.item_name}" diatur Tampil.`
          : `"${updated.item_name}" disembunyikan.`,
      )
      await loadData()
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status tampil marketplace.',
      )
    } finally {
      setTogglingId(null)
    }
  }

  async function handleSaveQuickHppForCard(card: InventoryStockCardItemDto) {
    const hppNum = Number(quickHppVal) || 0
    if (hppNum <= 0) {
      setErrorMsg(`Nominal HPP '${card.item_name}' harus lebih dari Rp 0.`)
      return
    }
    setSavingQuickHpp(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const costStr = hppNum.toFixed(2)
      if (card.source_kind === 'koi_catalog') {
        const koiPub = card.public_id.replace(/^koi:/, '')
        await updateKoiItemQuick(koiPub, { cost_price: costStr })
      } else if (card.master_item_public_id) {
        await updateMasterItem(card.master_item_public_id, { default_cost_price: costStr })
      } else {
        await createMasterItem({
          name: card.item_name,
          category: card.category || 'Umum',
          unit_label: card.unit_label || 'pcs',
          default_cost_price: costStr,
          default_sell_price: card.sell_price || '0.00',
          default_stock_qty: card.stock_qty,
          is_listed_online: card.is_listed_online,
        })
      }
      setQuickHppId(null)
      setQuickHppVal('')
      setSuccessMsg(`HPP '${card.item_name}' disimpan (${formatRupiah(hppNum)}).`)
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan HPP item.')
    } finally {
      setSavingQuickHpp(false)
    }
  }

  async function handleSaveQuickMovementHpp(mov: InventoryMovementDto) {
    const hppNum = Number(quickHppVal) || 0
    if (hppNum <= 0) {
      setErrorMsg(`Nominal HPP '${mov.item_name}' harus lebih dari Rp 0.`)
      return
    }
    setSavingQuickHpp(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateInventoryMovementHpp(mov.public_id, hppNum.toFixed(2))
      setQuickHppId(null)
      setQuickHppVal('')
      setSuccessMsg(`HPP '${updated.item_name}' disimpan (${formatRupiah(hppNum)}).`)
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan HPP item gudang.')
    } finally {
      setSavingQuickHpp(false)
    }
  }

  async function handleSubmitStockIn(event: React.FormEvent) {
    event.preventDefault()
    setErrorMsg('')
    setSuccessMsg('')
    const qty = Math.max(1, parseInt(qtyInput, 10) || 1)
    if (itemSource === 'manual' && !manualItemName.trim()) {
      setErrorMsg('Nama item stok wajib diisi.')
      return
    }
    if (itemSource === 'catalog' && !selectedKoiPublicId) {
      setErrorMsg('Pilih item katalog terlebih dahulu.')
      return
    }

    setSavingStock(true)
    try {
      const created = await createInventoryStockIn({
        branch_public_id: selectedBranchId || null,
        warehouse_public_id: selectedWarehousePublicId || null,
        koi_item_public_id: itemSource === 'catalog' ? selectedKoiPublicId : null,
        item_name: itemSource === 'manual' ? manualItemName.trim() : null,
        category: itemSource === 'manual' ? manualCategory.trim() || 'Umum' : null,
        unit_label: itemSource === 'manual' ? manualUnitLabel.trim() || 'pcs' : null,
        movement_type: stockMovementType,
        qty,
        unit_cost: canViewCost ? String(Math.max(0, Number(unitCostInput) || 0)) : '0.00',
        credit_account_code: creditAccountCode,
        is_listed_online: stockListedOnline,
        notes: notesInput.trim() || null,
      })
      setModalOpen(false)
      setManualItemName('')
      setManualCategory('Umum')
      setManualUnitLabel('pcs')
      setQtyInput('1')
      setUnitCostInput('0')
      setStockListedOnline(true)
      setNotesInput('')
      setSuccessMsg(
        `Stok '${created.item_name}' (+${created.qty}) tercatat di ${created.warehouse_name || 'Gudang'}.`,
      )
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan stok masuk.')
    } finally {
      setSavingStock(false)
    }
  }

  const activeTotal = viewMode === 'cards' ? totalItems : movTotal
  const activeTotalPages = viewMode === 'cards' ? totalPages : movTotalPages
  const activeListLen = viewMode === 'cards' ? stockCards.length : movements.length
  const rangeStart = activeTotal === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const rangeEnd = activeTotal === 0 ? 0 : Math.min(activeTotal, rangeStart + activeListLen - 1)

  const targetBarcodeCurrentCode =
    barcodeEditTarget?.kind === 'card'
      ? barcodeEditTarget.card.barcode
      : barcodeEditTarget?.mov.barcode
  const targetBarcodeItemName =
    barcodeEditTarget?.kind === 'card'
      ? barcodeEditTarget.card.item_name
      : barcodeEditTarget?.mov.item_name || 'Barang'

  return (
    <AppShell title="Kartu Stok & Gudang" subtitle="Saldo Aktif, Stok Kritis & Cetak Label">
      {!canViewInv ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Penggudangan Tidak Dibuka"
          message="Peran Anda belum memiliki izin melihat Penggudangan. Hubungi Owner farm untuk membuka akses."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-3.5">
          {/* Header Ringkas & Aksi Utama */}
          <div className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
            <div className="min-w-0">
              <h1 className="pond-h1 text-[#0B2A3F]">Kartu Stok &amp; Gudang</h1>
              <p className="pond-meta text-[#5B7A8C]">
                Pantau stok kritis, cetak label Thermal/USB/Bluetooth, dan ekspor laporan PDF terkelompok.
              </p>
            </div>
            <div className="flex flex-wrap gap-[6px]">
              <button
                type="button"
                disabled={exportingPdf}
                data-testid="inventory-export-pdf-btn"
                onClick={() => void handleExportPdfStock()}
                className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] border border-[#0A6EBD] bg-[#EFF8FD] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-60"
              >
                <span>{exportingPdf ? 'Menyiapkan PDF...' : 'Cetak PDF Stok'}</span>
              </button>
              <Link
                to="/app/master-items"
                className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12.5px]"
              >
                Master Barang
              </Link>
              <Link
                to="/app/stock-opname"
                className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12.5px]"
              >
                Stock Opname
              </Link>
              {canEditInv && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="pond-btn-primary min-h-[44px] px-4 text-[12.5px]"
                >
                  + Stok Masuk
                </button>
              )}
            </div>
          </div>

          {/* 4 Kartu Ringkasan Deteksi Pergudangan */}
          <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
            {/* Kartu Stok Kritis (< 10) dengan klik-filter instan */}
            <button
              type="button"
              data-testid="inventory-kpi-critical"
              onClick={() => {
                setViewMode('cards')
                setCriticalOnly((prev) => !prev)
                setPage(1)
              }}
              className={`pond-card anim-bounce-btn flex min-h-[76px] flex-col justify-between p-2.5 text-left transition lg:p-3.5 ${
                criticalOnly
                  ? 'border-2 border-[#EF4444] bg-[#FEE2E2]/80'
                  : criticalStockCount > 0
                    ? 'border border-[#F59E0B]/70 bg-[#FEF3C7]/65 hover:border-[#EF4444]'
                    : 'border border-[#D6EBF7] bg-white hover:bg-[#EFF8FD]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#063A5E]">
                  Stok Kritis (&lt;10)
                </span>
                <span
                  className={`pond-chip px-2 py-0.5 text-[10px] font-extrabold ${
                    criticalOnly
                      ? 'bg-[#EF4444] text-white'
                      : criticalStockCount > 0
                        ? 'bg-[#F59E0B] text-[#0B2A3F]'
                        : 'bg-[#D9F0FB] text-[#0A6EBD]'
                  }`}
                >
                  {criticalOnly ? 'Filter Aktif' : 'Klik saring'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span
                  className={`text-[20px] font-extrabold leading-none ${
                    criticalStockCount > 0 ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
                  }`}
                >
                  {criticalStockCount}
                </span>
                <span className="pond-meta font-semibold text-[#5B7A8C]">item butuh restock</span>
              </div>
            </button>

            <div className="pond-card flex min-h-[76px] flex-col justify-between p-2.5 lg:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                Total Jenis Item
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-[20px] font-extrabold leading-none text-[#0B2A3F]">
                  {totalItems}
                </span>
                <span className="pond-meta font-bold text-[#0A6EBD]">
                  {totalStockUnits.toLocaleString('id-ID')} unit
                </span>
              </div>
            </div>

            <div className="pond-card flex min-h-[76px] flex-col justify-between p-2.5 lg:p-3.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                Stok Habis (0)
              </span>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span
                  className={`text-[20px] font-extrabold leading-none ${
                    zeroStockCount > 0 ? 'text-[#DC2626]' : 'text-[#0B2A3F]'
                  }`}
                >
                  {zeroStockCount}
                </span>
                <span className="pond-meta font-semibold text-[#5B7A8C]">di halaman ini</span>
              </div>
            </div>

            <div className="pond-card flex min-h-[76px] flex-col justify-between p-2.5 lg:p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                  Nilai Stok (HPP)
                </span>
                {canViewCost && missingHppTotalCount > 0 && (
                  <button
                    type="button"
                    data-testid="inventory-filter-missing-hpp"
                    onClick={() => {
                      setViewMode('movements')
                      setFilterType('')
                      setMissingHppOnly((prev) => !prev)
                      setPage(1)
                    }}
                    className="pond-chip bg-[#FEE2E2] px-1.5 py-0.5 text-[10px] font-extrabold text-[#DC2626]"
                  >
                    {missingHppTotalCount} HPP 0
                  </button>
                )}
              </div>
              <p className="mt-1 truncate text-[15px] font-extrabold leading-tight text-[#063A5E] lg:text-[17px]">
                {canViewCost
                  ? totalInventoryValue !== null
                    ? formatRupiah(totalInventoryValue)
                    : 'Rp 0'
                  : 'Terproteksi'}
              </p>
            </div>
          </div>

          {/* Info Status Toko Marketplace */}
          {!marketplaceAddonActive ? (
            <div
              data-testid="inventory-marketplace-addon-locked-banner"
              className="flex flex-col gap-2 rounded-[14px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3.5 py-2.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12.5px] font-extrabold">
                  Add-On Toko Online / Marketplace Belum Aktif
                </p>
                <p className="pond-meta mt-0.5 font-medium text-[#355E78]">
                  Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.
                </p>
              </div>
              {isOwner && (
                <Link
                  to="/app/settings/addons"
                  data-testid="inventory-goto-addon-store-btn"
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-3.5 text-[12px] font-extrabold"
                >
                  Buka Toko Add-On
                </Link>
              )}
            </div>
          ) : !outletMarketplacePublic ? (
            <div
              data-testid="inventory-marketplace-outlet-off-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#F59E0B]/55 bg-[#FEF3C7] px-3 py-2 text-[#0B2A3F]"
            >
              <p className="pond-meta font-semibold text-[#92400E]">
                <strong>Marketplace Privat:</strong> barang bertanda <strong>Tampil</strong> baru muncul publik setelah toko diaktifkan.
              </p>
              <Link
                to="/app/settings/profile"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-bold text-white hover:bg-[#063A5E]"
              >
                Atur Toko
              </Link>
            </div>
          ) : (
            <div
              data-testid="inventory-marketplace-outlet-on-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#2EC5E6]/45 bg-[#EFF8FD] px-3 py-2 text-[#063A5E]"
            >
              <p className="pond-meta font-semibold">
                Toko Marketplace aktif: barang berstatus <strong>Tampil</strong> otomatis terlihat di etalase.
              </p>
              <Link
                to="/app/settings/profile"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11.5px] font-bold text-[#0A6EBD]"
              >
                Profil Toko
              </Link>
            </div>
          )}

          {/* Panel Smart Search, Kelompok Item & Switch Tampilan */}
          <div className="pond-card flex flex-col gap-2 p-2.5 lg:p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type="search"
                    data-testid="inventory-smart-search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Cari nama barang, SKU, barcode, atau kelompok..."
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
                <button
                  type="button"
                  onClick={() => setBarcodeCameraTarget('search')}
                  aria-label="Scan barcode untuk cari item"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    aria-hidden="true"
                  >
                    <path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                    <circle cx="12" cy="13" r="3.5" />
                  </svg>
                  <span className="hidden sm:inline">Scan</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(bootstrap?.branches?.length ?? 0) > 1 && (
                  <select
                    value={selectedBranchId}
                    onChange={(e) => {
                      setSelectedBranchId(e.target.value)
                      setPage(1)
                    }}
                    aria-label="Filter Cabang Outlet"
                    className="pond-input min-h-[44px] px-2.5 text-[12.5px] font-semibold"
                  >
                    <option value="">Semua Outlet</option>
                    {bootstrap?.branches.map((br) => (
                      <option key={br.public_id} value={br.public_id}>
                        {br.name}
                      </option>
                    ))}
                  </select>
                )}

                <div className="inline-flex rounded-[12px] border border-[#D6EBF7] bg-[#E6F4FB] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('cards')
                      setMissingHppOnly(false)
                      setPage(1)
                    }}
                    className={`min-h-[40px] rounded-[10px] px-3 text-[12px] font-bold transition ${
                      viewMode === 'cards'
                        ? 'bg-[#0A6EBD] text-white'
                        : 'text-[#063A5E] hover:bg-white/60'
                    }`}
                  >
                    Kartu Stok
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('movements')
                      setPage(1)
                    }}
                    className={`min-h-[40px] rounded-[10px] px-3 text-[12px] font-bold transition ${
                      viewMode === 'movements'
                        ? 'bg-[#0A6EBD] text-white'
                        : 'text-[#063A5E] hover:bg-white/60'
                    }`}
                  >
                    Riwayat Mutasi
                  </button>
                </div>
              </div>
            </div>

            {/* Filter Kelompok Item */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('')
                  setPage(1)
                }}
                className={`pond-chip min-h-[40px] shrink-0 border px-3 text-[12px] font-bold transition ${
                  !selectedCategory
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                }`}
              >
                Semua Kelompok
              </button>
              {categories.map((cat) => {
                const active = selectedCategory.toLowerCase() === cat.toLowerCase()
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(active ? '' : cat)
                      setPage(1)
                    }}
                    className={`pond-chip min-h-[40px] shrink-0 border px-3 text-[12px] font-bold transition ${
                      active
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                    }`}
                  >
                    {cat}
                  </button>
                )
              })}
            </div>

            {/* Filter Tambahan khusus mode Riwayat Mutasi */}
            {viewMode === 'movements' && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar border-t border-[#EAF4FA] pt-2">
                {MOVEMENT_FILTERS.map((f) => {
                  const active = filterType === f.value && !missingHppOnly
                  return (
                    <button
                      key={f.value || 'all'}
                      type="button"
                      onClick={() => {
                        setFilterType(f.value)
                        setMissingHppOnly(false)
                        setPage(1)
                      }}
                      className={`pond-chip min-h-[38px] shrink-0 border px-3 text-[11.5px] font-bold transition ${
                        active
                          ? 'border-[#063A5E] bg-[#063A5E] text-white'
                          : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E]'
                      }`}
                    >
                      {f.label}
                    </button>
                  )
                })}
                {canViewCost && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterType('')
                      setMissingHppOnly((prev) => !prev)
                      setPage(1)
                    }}
                    className={`pond-chip min-h-[38px] shrink-0 border px-3 text-[11.5px] font-extrabold transition ${
                      missingHppOnly
                        ? 'border-[#EF4444] bg-[#EF4444] text-white'
                        : 'border-[#EF4444]/40 bg-[#FEE2E2]/70 text-[#DC2626]'
                    }`}
                  >
                    Belum ada HPP ({missingHppTotalCount})
                  </button>
                )}
              </div>
            )}
          </div>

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

          {/* Konten Daftar Kartu Stok (Kompak tanpa ruang kosong) */}
          {loading ? (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 xl:grid-cols-3 lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={4} label="Memuat kartu stok..." />
              <CardLoadingSkeleton variant="list" rows={4} label="Menyinkronkan gudang..." />
            </div>
          ) : viewMode === 'cards' ? (
            stockCards.length === 0 ? (
              <div className="pond-card p-5 text-center text-[13px] font-semibold text-[#5B7A8C]">
                {criticalOnly
                  ? 'Bagus! Tidak ada item dengan stok kritis (< 10) pada filter ini.'
                  : 'Belum ada item persediaan yang sesuai pencarian atau filter ini.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-[8px] md:grid-cols-2 xl:grid-cols-3 lg:gap-3">
                {stockCards.map((card, idx) => {
                  const missingHpp = canViewCost && hasMissingHppValue(card.unit_hpp)
                  const isQuickOpen = quickHppId === card.public_id
                  const isCrit = card.stock_qty < 10
                  const isZero = card.stock_qty <= 0

                  return (
                    <article
                      key={card.public_id}
                      style={getStaggerStyle(idx)}
                      className="pond-card anim-stagger-card flex flex-col justify-between gap-2 p-2.5 lg:p-3"
                    >
                      {/* Area Info Atas Melebar Penuh & Padat */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                              {card.category}
                            </span>
                            {isZero ? (
                              <span className="pond-chip bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]">
                                Habis (0)
                              </span>
                            ) : isCrit ? (
                              <span className="pond-chip bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold text-[#B45309]">
                                Kritis (&lt;10)
                              </span>
                            ) : (
                              <span className="pond-chip bg-[#EFF8FD] px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                                Aman
                              </span>
                            )}
                            {card.warehouse_name && (
                              <span className="pond-chip bg-[#EFF8FD] px-2 py-0.5 text-[10px] font-semibold text-[#5B7A8C]">
                                {card.warehouse_name}
                              </span>
                            )}
                            {missingHpp && (
                              <span className="pond-chip bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]">
                                HPP 0
                              </span>
                            )}
                          </div>

                          <p className="mt-1 line-clamp-2 text-[13.5px] font-extrabold leading-snug text-[#0B2A3F]">
                            {card.item_name}
                          </p>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B7A8C]">
                            <span className="truncate font-semibold text-[#0A6EBD]">
                              {card.barcode
                                ? `Barcode: ${card.barcode}`
                                : card.item_code
                                  ? `SKU: ${card.item_code}`
                                  : 'Belum ada kode'}
                            </span>
                            <span>
                              Masuk +{card.total_in} / Keluar -{card.total_out}
                            </span>
                          </div>
                        </div>

                        {/* Sisa Stok & Harga Seimbang di Kanan */}
                        <div className="shrink-0 text-right">
                          <p
                            className={`text-[18px] font-extrabold leading-none ${
                              isZero
                                ? 'text-[#DC2626]'
                                : isCrit
                                  ? 'text-[#B45309]'
                                  : 'text-[#0A6EBD]'
                            }`}
                          >
                            {card.stock_qty}{' '}
                            <span className="text-[11px] font-bold text-[#5B7A8C]">
                              {card.unit_label}
                            </span>
                          </p>
                          <p className="mt-1 text-[11.5px] font-bold text-[#0B2A3F]">
                            Jual:{' '}
                            {Number(card.sell_price) > 0
                              ? formatRupiah(card.sell_price)
                              : 'Belum diisi'}
                          </p>
                          {canViewCost && (
                            <p
                              className={`text-[10.5px] font-semibold ${
                                missingHpp ? 'text-[#DC2626]' : 'text-[#5B7A8C]'
                              }`}
                            >
                              {missingHpp
                                ? 'HPP belum diisi'
                                : `HPP: ${formatRupiah(card.unit_hpp || '0')}`}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Baris Kontrol Sejajar Penuh Tanpa Space Kosong */}
                      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-[#EAF4FA] pt-2">
                        {canEditInv && (
                          <button
                            type="button"
                            disabled={togglingId === card.public_id || !marketplaceAddonActive}
                            data-testid={`inv-marketplace-toggle-${card.public_id}`}
                            onClick={() => void handleToggleCardMarketplace(card)}
                            aria-pressed={marketplaceAddonActive && card.is_listed_online}
                            title={
                              !marketplaceAddonActive
                                ? 'Butuh Add-On Toko Online / Marketplace'
                                : card.is_listed_online
                                  ? outletMarketplacePublic
                                    ? 'Tampil di Marketplace'
                                    : 'Siap Tampil (Toko Marketplace sedang privat)'
                                  : 'Disembunyikan dari Marketplace'
                            }
                            className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border px-2 text-[11.5px] font-bold transition disabled:cursor-not-allowed disabled:opacity-55 ${
                              !marketplaceAddonActive
                                ? 'border-[#D6EBF7] bg-[#F1F6FA] text-[#5B7A8C]'
                                : card.is_listed_online
                                  ? outletMarketplacePublic
                                    ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E] hover:bg-[#BAE6FD]'
                                    : 'border-[#F59E0B]/60 bg-[#FEF3C7] text-[#92400E] hover:bg-[#FDE68A]'
                                  : 'border-[#D6EBF7] bg-white text-[#5B7A8C] hover:bg-[#EFF8FD]'
                            }`}
                          >
                            {togglingId === card.public_id
                              ? '...'
                              : !marketplaceAddonActive
                                ? 'Butuh Add-On'
                                : card.is_listed_online
                                  ? outletMarketplacePublic
                                    ? 'Tampil'
                                    : 'Tampil*'
                                  : 'Tampil: Off'}
                          </button>
                        )}

                        {canEditInv && (
                          <button
                            type="button"
                            data-testid={`inv-barcode-btn-${card.public_id}`}
                            onClick={() => openBarcodeEditorForCard(card)}
                            className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-[10px] border px-2 text-[11.5px] font-bold transition ${
                              card.barcode
                                ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E]'
                                : 'border-[#D6EBF7] bg-white text-[#063A5E] hover:bg-[#EFF8FD]'
                            }`}
                          >
                            <span>{card.barcode ? 'Barcode' : '+ Barcode'}</span>
                          </button>
                        )}

                        {missingHpp && canEditInv && (
                          <button
                            type="button"
                            data-testid={`inv-fill-hpp-btn-${card.public_id}`}
                            onClick={() => {
                              if (isQuickOpen) {
                                setQuickHppId(null)
                                setQuickHppVal('')
                              } else {
                                setQuickHppId(card.public_id)
                                setQuickHppVal('')
                              }
                            }}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-2 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                          >
                            {isQuickOpen ? 'Tutup' : 'Isi HPP'}
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid={`inv-print-label-btn-${card.public_id}`}
                          onClick={() => openLabelModalForCard(card)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[#0A6EBD] bg-[#0A6EBD] px-2.5 text-[11.5px] font-bold text-white hover:bg-[#063A5E]"
                        >
                          Cetak Label
                        </button>
                      </div>

                      {isQuickOpen && canViewCost && canEditInv && (
                        <div className="rounded-[12px] border border-[#2EC5E6]/45 bg-[#EFF8FD] p-2.5">
                          <p className="pond-meta font-bold text-[#063A5E]">
                            Isi HPP per {card.unit_label} — {card.item_name}
                          </p>
                          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                            <RupiahInput
                              value={quickHppVal}
                              onChange={setQuickHppVal}
                              placeholder="Contoh: 25.000"
                              autoFocus
                              testId={`inv-quick-hpp-input-${card.public_id}`}
                              className="min-h-[44px] flex-1"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={savingQuickHpp}
                                data-testid={`inv-save-hpp-btn-${card.public_id}`}
                                onClick={() => void handleSaveQuickHppForCard(card)}
                                className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[12px] sm:flex-none disabled:opacity-55"
                              >
                                {savingQuickHpp ? 'Menyimpan...' : 'Simpan'}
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
                    </article>
                  )
                })}
              </div>
            )
          ) : movements.length === 0 ? (
            <div className="pond-card p-5 text-center text-[13px] font-semibold text-[#5B7A8C]">
              {missingHppOnly
                ? 'Semua pergerakan gudang pada tampilan ini sudah memiliki HPP.'
                : 'Belum ada pergerakan stok pada filter ini.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[8px] md:grid-cols-2 xl:grid-cols-3 lg:gap-3">
              {movements.map((mov, idx) => {
                const badge = movementBadge(mov.movement_type)
                const missingHpp = canViewCost && hasMissingHppValue(mov.unit_cost)
                const isQuickOpen = quickHppId === mov.public_id
                return (
                  <article
                    key={mov.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex flex-col justify-between gap-2 p-2.5 lg:p-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                            {mov.category || 'Umum'}
                          </span>
                          <span className="pond-chip bg-[#EFF8FD] px-2 py-0.5 text-[10px] font-semibold text-[#5B7A8C]">
                            {mov.warehouse_name || `Gudang #${mov.warehouse_id}`}
                          </span>
                          {missingHpp && (
                            <span
                              data-testid={`inv-missing-hpp-badge-${mov.public_id}`}
                              className="pond-chip bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]"
                            >
                              Belum ada HPP
                            </span>
                          )}
                        </div>

                        <p className="mt-1 truncate text-[13.5px] font-extrabold text-[#0B2A3F]">
                          {mov.item_name}
                        </p>
                        {mov.barcode && (
                          <p className="pond-meta truncate font-semibold text-[#0A6EBD]">
                            Barcode: {mov.barcode} · {formatBarcodeLabel(mov.barcode_format)}
                          </p>
                        )}
                        {mov.notes && (
                          <p className="pond-meta truncate text-[#5B7A8C]">{mov.notes}</p>
                        )}
                        <p className="pond-meta text-[#5B7A8C]">{formatTanggalJamId(mov.created_at)}</p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p
                          className={`text-[16px] font-extrabold ${
                            badge.isOutbound ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
                          }`}
                        >
                          {badge.isOutbound ? `-${mov.qty}` : `+${mov.qty}`}
                        </p>
                        {canViewCost &&
                          (missingHpp ? (
                            <p className="pond-meta font-extrabold text-[#DC2626]">HPP 0</p>
                          ) : mov.total_cost !== null ? (
                            <>
                              <p className="pond-meta font-bold text-[#063A5E]">
                                {formatRupiah(mov.total_cost)}
                              </p>
                              <p className="pond-meta text-[#5B7A8C]">@{formatRupiah(mov.unit_cost)}</p>
                            </>
                          ) : null)}
                      </div>
                    </div>

                    <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-[#EAF4FA] pt-2">
                      {canEditInv && (
                        <button
                          type="button"
                          disabled={togglingId === mov.public_id || !marketplaceAddonActive}
                          data-testid={`inv-marketplace-toggle-${mov.public_id}`}
                          onClick={() => void handleToggleMovementMarketplace(mov)}
                          aria-pressed={marketplaceAddonActive && (mov.is_listed_online ?? true)}
                          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border px-2 text-[11.5px] font-bold transition disabled:cursor-not-allowed disabled:opacity-55 ${
                            !marketplaceAddonActive
                              ? 'border-[#D6EBF7] bg-[#F1F6FA] text-[#5B7A8C]'
                              : (mov.is_listed_online ?? true)
                                ? outletMarketplacePublic
                                  ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E]'
                                  : 'border-[#F59E0B]/60 bg-[#FEF3C7] text-[#92400E]'
                                : 'border-[#D6EBF7] bg-white text-[#5B7A8C]'
                          }`}
                        >
                          {togglingId === mov.public_id
                            ? '...'
                            : !marketplaceAddonActive
                              ? 'Butuh Add-On'
                              : (mov.is_listed_online ?? true)
                                ? outletMarketplacePublic
                                  ? 'Tampil'
                                  : 'Tampil*'
                                : 'Tampil: Off'}
                        </button>
                      )}
                      {canEditInv && (
                        <button
                          type="button"
                          data-testid={`inv-barcode-btn-${mov.public_id}`}
                          onClick={() => openBarcodeEditorForMov(mov)}
                          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border px-2 text-[11.5px] font-bold ${
                            mov.barcode
                              ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E]'
                              : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                          }`}
                        >
                          {mov.barcode ? 'Barcode' : '+ Barcode'}
                        </button>
                      )}
                      {missingHpp && canEditInv && (
                        <button
                          type="button"
                          data-testid={`inv-fill-hpp-btn-${mov.public_id}`}
                          onClick={() => {
                            if (isQuickOpen) {
                              setQuickHppId(null)
                              setQuickHppVal('')
                            } else {
                              setQuickHppId(mov.public_id)
                              setQuickHppVal('')
                            }
                          }}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-2 text-[11.5px] font-extrabold text-[#0A6EBD]"
                        >
                          {isQuickOpen ? 'Tutup' : 'Isi HPP'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openLabelModalForMov(mov)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[#0A6EBD] bg-[#0A6EBD] px-2.5 text-[11.5px] font-bold text-white"
                      >
                        Cetak Label
                      </button>
                    </div>

                    {isQuickOpen && canViewCost && canEditInv && (
                      <div className="rounded-[12px] border border-[#2EC5E6]/45 bg-[#EFF8FD] p-2.5">
                        <p className="pond-meta font-bold text-[#063A5E]">
                          Isi HPP per Unit untuk {mov.item_name} (Rp)
                        </p>
                        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <RupiahInput
                            value={quickHppVal}
                            onChange={setQuickHppVal}
                            placeholder="Contoh: 25.000"
                            autoFocus
                            testId={`inv-quick-hpp-input-${mov.public_id}`}
                            className="min-h-[44px] flex-1"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={savingQuickHpp}
                              data-testid={`inv-save-hpp-btn-${mov.public_id}`}
                              onClick={() => void handleSaveQuickMovementHpp(mov)}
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
                  </article>
                )
              })}
            </div>
          )}

          {/* Paginasi 20 Item per Halaman */}
          {!loading && activeTotal > 0 && (
            <div className="pond-card flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <p className="pond-meta font-semibold text-[#5B7A8C]">
                Menampilkan {rangeStart}–{rangeEnd} dari <strong>{activeTotal}</strong> item · Halaman{' '}
                <strong>{page}</strong> / {activeTotalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  data-testid="inventory-prev-page"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#EFF8FD] disabled:opacity-45"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= activeTotalPages}
                  data-testid="inventory-next-page"
                  onClick={() => setPage((p) => Math.min(activeTotalPages, p + 1))}
                  className="min-h-[44px] rounded-[12px] border border-[#0A6EBD] bg-[#0A6EBD] px-4 text-[12.5px] font-bold text-white hover:bg-[#063A5E] disabled:opacity-45"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}

          {/* Bottom-Sheet Modal Opsional Barcode Barang Gudang */}
          <BottomSheetModal
            open={Boolean(barcodeEditTarget)}
            title={barcodeEditTarget ? `Barcode — ${targetBarcodeItemName}` : 'Barcode Barang'}
            onClose={() => {
              setBarcodeEditTarget(null)
              setBarcodeInputVal('')
              setBarcodeFormatOverride('')
            }}
          >
            {barcodeEditTarget && (
              <div className="flex flex-col gap-3">
                <p className="pond-body text-[#5B7A8C]">
                  Scan dengan kamera HP/webcam atau alat scanner, lalu simpan agar item langsung terbaca di Kasir POS &amp; cetak label.
                </p>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="inv-barcode-input" className="pond-meta font-bold">
                      Kode Barcode / QR
                    </label>
                    {barcodeInputVal.trim() && (
                      <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                        Format:{' '}
                        {formatBarcodeLabel(
                          detectBarcodeFormatClient(
                            barcodeInputVal,
                            barcodeFormatOverride || undefined,
                          ),
                        )}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      id="inv-barcode-input"
                      data-testid="inv-barcode-modal-input"
                      type="text"
                      autoFocus
                      value={barcodeInputVal}
                      onChange={(e) => setBarcodeInputVal(e.target.value)}
                      placeholder="Contoh: 8991234567892 / SKU-01"
                      className="pond-input min-h-[44px] flex-1 px-3 text-[13px]"
                    />
                    <button
                      type="button"
                      data-testid="inv-barcode-camera-btn"
                      onClick={() => setBarcodeCameraTarget('edit')}
                      aria-label="Scan barcode dengan kamera"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                    >
                      <span>Kamera</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="inv-barcode-format-select" className="pond-meta font-bold">
                    Jenis Kode (Otomatis atau Pilih)
                  </label>
                  <select
                    id="inv-barcode-format-select"
                    value={barcodeFormatOverride}
                    onChange={(e) => setBarcodeFormatOverride(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-3 text-[12.5px]"
                  >
                    <option value="">Deteksi Otomatis</option>
                    {BARCODE_FORMAT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingBarcode || !barcodeInputVal.trim()}
                    data-testid="inv-barcode-save-btn"
                    onClick={() => void handleSaveBarcode(false)}
                    className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[13px] disabled:opacity-55"
                  >
                    {savingBarcode ? 'Menyimpan...' : 'Simpan Barcode'}
                  </button>
                  {targetBarcodeCurrentCode && (
                    <button
                      type="button"
                      disabled={savingBarcode}
                      onClick={() => void handleSaveBarcode(true)}
                      className="min-h-[44px] rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3.5 text-[12px] font-bold text-[#DC2626]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            )}
          </BottomSheetModal>

          <BarcodeCameraScannerModal
            open={barcodeCameraTarget !== null}
            title={
              barcodeCameraTarget === 'search'
                ? 'Scan Barcode untuk Cari Item'
                : 'Scan Barcode Item Gudang'
            }
            subtitle="Hasil scan otomatis terisi dan siap dipakai."
            initialCode={barcodeCameraTarget === 'search' ? searchInput : barcodeInputVal}
            onDetected={(code, fmt) => {
              if (barcodeCameraTarget === 'search') {
                setSearchInput(code)
              } else {
                setBarcodeInputVal(code)
                setBarcodeFormatOverride(fmt)
              }
              setBarcodeCameraTarget(null)
            }}
            onClose={() => setBarcodeCameraTarget(null)}
          />

          <BarcodeLabelPrintModal
            item={labelPrintTarget}
            onClose={() => setLabelPrintTarget(null)}
            onPrintedNotice={(msg) => setSuccessMsg(msg)}
          />

          {/* Bottom-Sheet Modal Catat Stok Masuk */}
          <BottomSheetModal
            open={modalOpen}
            title="Catat Stok Masuk Gudang"
            onClose={() => setModalOpen(false)}
          >
            <form onSubmit={(e) => void handleSubmitStockIn(e)} className="flex flex-col gap-2.5">
              <div>
                <label className="pond-meta font-bold">Gudang / Kolam Tujuan</label>
                <select
                  value={selectedWarehousePublicId}
                  onChange={(e) => setSelectedWarehousePublicId(e.target.value)}
                  className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                >
                  {(bootstrap?.warehouses ?? []).map((wh) => (
                    <option key={wh.public_id} value={wh.public_id}>
                      {wh.name} {wh.is_default_warehouse ? '(Gudang Default)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-[#E6F4FB] p-1">
                <button
                  type="button"
                  onClick={() => setItemSource('manual')}
                  className={`min-h-[40px] rounded-[10px] text-[12px] font-bold ${
                    itemSource === 'manual' ? 'bg-white text-[#0A6EBD]' : 'text-[#5B7A8C]'
                  }`}
                >
                  Ketik Nama Item
                </button>
                <button
                  type="button"
                  onClick={() => setItemSource('catalog')}
                  className={`min-h-[40px] rounded-[10px] text-[12px] font-bold ${
                    itemSource === 'catalog' ? 'bg-white text-[#0A6EBD]' : 'text-[#5B7A8C]'
                  }`}
                >
                  Dari Katalog
                </button>
              </div>

              {itemSource === 'manual' ? (
                <>
                  <div>
                    <label className="pond-meta font-bold">Nama Barang / Ikan Koi</label>
                    <SmartItemNameInput
                      value={manualItemName}
                      onChange={setManualItemName}
                      enableStockDetection={false}
                      placeholder="Contoh: Pelet Koi Sugiyama 10kg / Indomie"
                      className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="pond-meta font-bold">Kelompok / Kategori</label>
                      <input
                        type="text"
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value)}
                        placeholder="Contoh: Pakan Koi"
                        className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                      />
                    </div>
                    <div>
                      <label className="pond-meta font-bold">Satuan</label>
                      <input
                        type="text"
                        value={manualUnitLabel}
                        onChange={(e) => setManualUnitLabel(e.target.value)}
                        placeholder="pcs / sak / btl"
                        className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="pond-meta font-bold">Pilih Item Katalog</label>
                  <select
                    value={selectedKoiPublicId}
                    onChange={(e) => setSelectedKoiPublicId(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  >
                    {(bootstrap?.catalog_items ?? []).map((k) => (
                      <option key={k.public_id} value={k.public_id}>
                        {k.name} ({k.sku}) · Stok {k.stock_qty}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="pond-meta font-bold">Jenis</label>
                  <select
                    value={stockMovementType}
                    onChange={(e) =>
                      setStockMovementType(e.target.value as 'stock_in' | 'adjustment')
                    }
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2"
                  >
                    <option value="stock_in">Stok Masuk</option>
                    <option value="adjustment">Penyesuaian</option>
                  </select>
                </div>
                <div>
                  <label className="pond-meta font-bold">Jumlah (Qty)</label>
                  <input
                    type="number"
                    min={1}
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  />
                </div>
              </div>

              {canViewCost && (
                <div>
                  <label className="pond-meta font-bold">Harga Modal per Unit (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={unitCostInput}
                    onChange={(e) => setUnitCostInput(e.target.value)}
                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                  />
                </div>
              )}

              <div>
                <label className="pond-meta font-bold">Sumber Dana / Akun Lawan SAK</label>
                <select
                  value={creditAccountCode}
                  onChange={(e) =>
                    setCreditAccountCode(e.target.value as '2101' | '1101' | '1102' | '3101')
                  }
                  className="pond-input mt-0.5 min-h-[44px] w-full px-2.5"
                >
                  <option value="2101">Utang Usaha / Pengadaan Kredit (2101 Non-Kas)</option>
                  <option value="1101">Kas Tunai (1101)</option>
                  <option value="1102">Bank / Transfer (1102)</option>
                  <option value="3101">Setoran Persediaan / Modal Pemilik (3101)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="pond-meta font-bold">Catatan</label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Catatan stok masuk (opsional)"
                  className="pond-input min-h-[44px] w-full px-2.5"
                />
                <VoiceMicButton
                  value={notesInput}
                  onChange={setNotesInput}
                  label="Dikte Catatan Stok"
                />
              </div>

              <label
                className={`flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2 text-[12.5px] font-bold text-[#063A5E] ${
                  marketplaceAddonActive ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!marketplaceAddonActive}
                  checked={marketplaceAddonActive && stockListedOnline}
                  onChange={(e) => setStockListedOnline(e.target.checked)}
                  className="h-5 w-5 accent-[#0A6EBD]"
                />
                <span>
                  {marketplaceAddonActive
                    ? 'Tampilkan barang ini di Marketplace (jika toko aktif)'
                    : 'Tampilkan di Marketplace (perlu Add-On Toko Online aktif)'}
                </span>
              </label>

              <button
                type="submit"
                disabled={savingStock}
                className="pond-btn-primary mt-1 min-h-[46px] w-full px-4 text-[13px] disabled:opacity-55"
              >
                {savingStock ? 'Menyimpan...' : 'Simpan Stok Masuk'}
              </button>
            </form>
          </BottomSheetModal>
        </div>
      )}
    </AppShell>
  )
}
