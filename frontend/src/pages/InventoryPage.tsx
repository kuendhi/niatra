import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { BarcodeCameraScannerModal } from '../components/BarcodeCameraScannerModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import { SmartItemNameInput } from '../components/SmartItemNameInput'
import { VoiceMicButton } from '../components/VoiceMicButton'
import {
  createInventoryStockIn,
  getInventoryMovements,
  getPosBootstrap,
  updateInventoryMovementBarcode,
  updateInventoryMovementHpp,
  updateInventoryMovementMarketplace,
  type InventoryMovementDto,
  type InventoryMovementType,
  type PosBootstrapDto,
} from '../services/posService'
import { useAuth } from '../stores/authStore'
import { useAccess } from '../utils/access'
import {
  BARCODE_FORMAT_OPTIONS,
  detectBarcodeFormatClient,
  formatBarcodeLabel,
  normalizeBarcodeInput,
} from '../utils/barcodeFormat'
import { formatTanggalJamId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

const MOVEMENT_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Semua' },
  { value: 'auto_in', label: 'Auto-In Penjualan Langsung' },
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
      className: 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]',
      isOutbound: false,
    }
  }
  if (type === 'stock_in') {
    return {
      label: 'Stok Masuk',
      className: 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]',
      isOutbound: false,
    }
  }
  if (type === 'sale_out') {
    return {
      label: 'Terjual POS',
      className: 'bg-[var(--danger-bg)] text-[var(--danger)]',
      isOutbound: true,
    }
  }
  return {
    label: 'Penyesuaian',
    className: 'bg-[var(--warning-bg)] text-[#B45309]',
    isOutbound: false,
  }
}

function hasMissingHpp(mov: InventoryMovementDto): boolean {
  if (mov.unit_cost === null || mov.unit_cost === undefined || mov.unit_cost === '') return true
  const num = Number(mov.unit_cost)
  return !Number.isFinite(num) || num <= 0
}

export function InventoryPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canViewInv = canAccess('inventory', 'view')
  const canEditInv = canAccess('inventory', 'create_edit')

  const [movements, setMovements] = useState<InventoryMovementDto[]>([])
  const [canViewCost, setCanViewCost] = useState(false)
  const [missingHppTotalCount, setMissingHppTotalCount] = useState<number>(0)
  const [outletMarketplacePublic, setOutletMarketplacePublic] = useState<boolean>(
    Boolean(user?.tenant?.is_public_marketplace),
  )
  const [togglingMktMovId, setTogglingMktMovId] = useState<string | null>(null)
  const [bootstrap, setBootstrap] = useState<PosBootstrapDto | null>(null)
  const [filterType, setFilterType] = useState('')
  const [missingHppOnly, setMissingHppOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Input HPP bertahap khusus baris yang diklik
  const [quickHppMovId, setQuickHppMovId] = useState<string | null>(null)
  const [quickHppVal, setQuickHppVal] = useState('')
  const [savingQuickHpp, setSavingQuickHpp] = useState(false)

  // Modal opsional Barcode / QR per baris item gudang
  const [barcodeTargetMov, setBarcodeTargetMov] = useState<InventoryMovementDto | null>(null)
  const [barcodeInputVal, setBarcodeInputVal] = useState('')
  const [barcodeFormatOverride, setBarcodeFormatOverride] = useState<string>('')
  const [savingBarcode, setSavingBarcode] = useState(false)
  const [barcodeCameraOpen, setBarcodeCameraOpen] = useState(false)

  // Modal + Catat Stok Masuk
  const [modalOpen, setModalOpen] = useState(false)
  const [itemSource, setItemSource] = useState<'manual' | 'catalog'>('manual')
  const [selectedWarehousePublicId, setSelectedWarehousePublicId] = useState('')
  const [selectedKoiPublicId, setSelectedKoiPublicId] = useState('')
  const [manualItemName, setManualItemName] = useState('')
  const [stockMovementType, setStockMovementType] = useState<'stock_in' | 'adjustment'>('stock_in')
  const [qtyInput, setQtyInput] = useState('1')
  const [unitCostInput, setUnitCostInput] = useState('0')
  const [creditAccountCode, setCreditAccountCode] = useState<'2101' | '1101' | '1102' | '3101'>('2101')
  const [stockListedOnline, setStockListedOnline] = useState(true)
  const [notesInput, setNotesInput] = useState('')
  const [savingStock, setSavingStock] = useState(false)

  const loadData = useCallback(async () => {
    if (!canViewInv) return
    setLoading(true)
    setErrorMsg('')
    try {
      const [movRes, bootRes] = await Promise.all([
        getInventoryMovements({
          movement_type: filterType || undefined,
          missing_hpp: missingHppOnly,
          limit: 150,
        }),
        getPosBootstrap().catch(() => null),
      ])
      setMovements(movRes.items)
      setCanViewCost(movRes.can_view_cost)
      if (typeof movRes.outlet_is_public_marketplace === 'boolean') {
        setOutletMarketplacePublic(movRes.outlet_is_public_marketplace)
      }
      if (typeof movRes.missing_hpp_count === 'number') {
        setMissingHppTotalCount(movRes.missing_hpp_count)
      }
      if (bootRes) {
        setBootstrap(bootRes)
        const defWh = bootRes.warehouses.find((w) => w.is_default_warehouse) ?? bootRes.warehouses[0]
        if (defWh && !selectedWarehousePublicId) {
          setSelectedWarehousePublicId(defWh.public_id)
        }
        if (bootRes.catalog_items.length > 0 && !selectedKoiPublicId) {
          setSelectedKoiPublicId(bootRes.catalog_items[0].public_id)
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat kartu stok gudang.')
    } finally {
      setLoading(false)
    }
  }, [canViewInv, filterType, missingHppOnly, selectedKoiPublicId, selectedWarehousePublicId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const defaultWarehouseIds = useMemo(() => {
    const set = new Set<number>()
    for (const wh of bootstrap?.warehouses ?? []) {
      if (wh.is_default_warehouse) set.add(wh.id)
    }
    return set
  }, [bootstrap])

  const missingHppCount = missingHppTotalCount || (canViewCost ? movements.filter(hasMissingHpp).length : 0)

  const visibleMovements = movements

  function openBarcodeEditor(mov: InventoryMovementDto) {
    setBarcodeTargetMov(mov)
    setBarcodeInputVal(mov.barcode || '')
    setBarcodeFormatOverride(mov.barcode_format || '')
  }

  async function handleSaveMovementBarcode(clear = false) {
    if (!barcodeTargetMov) return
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
      const updated = await updateInventoryMovementBarcode(
        barcodeTargetMov.public_id,
        cleanCode || null,
        resolvedFormat,
      )
      setMovements((prev) =>
        prev.map((row) => (row.public_id === updated.public_id ? updated : row)),
      )
      setBarcodeTargetMov(null)
      setBarcodeInputVal('')
      setBarcodeFormatOverride('')
      setSuccessMsg(
        cleanCode
          ? `Barcode '${updated.item_name}' (${formatBarcodeLabel(updated.barcode_format)}) disimpan.`
          : `Barcode '${updated.item_name}' dihapus.`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan barcode barang.')
    } finally {
      setSavingBarcode(false)
    }
  }

  async function handleToggleMovementMarketplace(mov: InventoryMovementDto) {
    if (!canEditInv || togglingMktMovId) return
    const nextListed = !(mov.is_listed_online ?? true)
    setTogglingMktMovId(mov.public_id)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const updated = await updateInventoryMovementMarketplace(mov.public_id, nextListed)
      const normTarget = mov.item_name.trim().toLowerCase()
      setMovements((prev) =>
        prev.map((row) => {
          if (row.public_id === updated.public_id) return updated
          const sameCatalog =
            mov.koi_item_id !== null && row.koi_item_id === mov.koi_item_id
          const sameDirect =
            mov.koi_item_id === null &&
            row.koi_item_id === null &&
            row.item_name.trim().toLowerCase() === normTarget
          if (sameCatalog || sameDirect) {
            return {
              ...row,
              is_listed_online: updated.is_listed_online,
              effective_marketplace_visible: updated.effective_marketplace_visible,
            }
          }
          return row
        }),
      )
      if (updated.is_listed_online) {
        setSuccessMsg(
          outletMarketplacePublic
            ? `"${updated.item_name}" sekarang Tampil di Marketplace.`
            : `"${updated.item_name}" diatur Tampil, namun masih tertahan karena toko Marketplace sedang mati.`,
        )
      } else {
        setSuccessMsg(`"${updated.item_name}" disembunyikan dari Marketplace.`)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status tampil marketplace.',
      )
    } finally {
      setTogglingMktMovId(null)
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
      if (hasMissingHpp(mov)) {
        setMissingHppTotalCount((prev) => Math.max(0, prev - 1))
      }
      setMovements((prev) => {
        if (missingHppOnly) {
          return prev.filter((row) => row.public_id !== mov.public_id)
        }
        return prev.map((row) => (row.public_id === mov.public_id ? updated : row))
      })
      setQuickHppMovId(null)
      setQuickHppVal('')
      setSuccessMsg(`HPP '${updated.item_name}' disimpan (${formatRupiah(hppNum)}).`)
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
        warehouse_public_id: selectedWarehousePublicId || null,
        koi_item_public_id: itemSource === 'catalog' ? selectedKoiPublicId : null,
        item_name: itemSource === 'manual' ? manualItemName.trim() : null,
        movement_type: stockMovementType,
        qty,
        unit_cost: canViewCost ? String(Math.max(0, Number(unitCostInput) || 0)) : '0.00',
        credit_account_code: creditAccountCode,
        is_listed_online: stockListedOnline,
        notes: notesInput.trim() || null,
      })
      setModalOpen(false)
      setManualItemName('')
      setQtyInput('1')
      setUnitCostInput('0')
      setStockListedOnline(true)
      setNotesInput('')
      setSuccessMsg(`Stok '${created.item_name}' (+${created.qty}) tercatat di ${created.warehouse_name || 'Gudang'}.`)
      await loadData()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan stok masuk.')
    } finally {
      setSavingStock(false)
    }
  }

  return (
    <AppShell title="Penggudangan" subtitle="Kartu Stok & Gudang Fallback">
      {!canViewInv ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Penggudangan Tidak Dibuka"
          message="Peran Anda belum memiliki izin melihat Penggudangan. Hubungi Owner farm untuk membuka akses."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header Ringkas */}
          <div className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
            <div className="min-w-0">
              <h1 className="pond-h1 text-[var(--blue-navy-text)]">Kartu Stok &amp; Penggudangan</h1>
              <p className="pond-meta text-[var(--text-muted)]">
                Pantau pergerakan Gudang Default (POS Sales-First) dan stok masuk konvensional.
              </p>
            </div>
            <div className="flex flex-wrap gap-[6px]">
              <Link
                to="/app/master-items"
                className="pond-btn-secondary inline-flex min-h-[42px] items-center px-3 text-[13px]"
              >
                Master Barang
              </Link>
              <Link
                to="/app/stock-opname"
                className="pond-btn-secondary inline-flex min-h-[42px] items-center px-3 text-[13px]"
              >
                Stock Opname
              </Link>
              {canEditInv && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="pond-btn-primary min-h-[42px] px-4 text-[13px]"
                >
                  + Catat Stok Masuk
                </button>
              )}
            </div>
          </div>

          {/* Info Status Outlet/Vendor Marketplace */}
          {!outletMarketplacePublic ? (
            <div
              data-testid="inventory-marketplace-outlet-off-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#F59E0B]/55 bg-[#FEF3C7] px-3 py-2.5 text-[#0B2A3F]"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-extrabold text-[#92400E]">
                  Toko di Marketplace Sedang Mati (Privat)
                </p>
                <p className="pond-meta mt-0.5 text-[#0B2A3F]">
                  Semua barang otomatis disembunyikan dari Marketplace publik sampai toko diaktifkan.
                </p>
              </div>
              <Link
                to="/app/settings/profile"
                className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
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
                Toko Marketplace aktif: barang berstatus <strong>Tampil</strong> akan muncul di etalase publik.
              </p>
              <Link
                to="/app/settings/profile"
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11.5px] font-bold text-[#0A6EBD]"
              >
                Profil Toko
              </Link>
            </div>
          )}

          {/* Filter Jenis Pergerakan */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {MOVEMENT_FILTERS.map((f) => {
              const active = filterType === f.value && !missingHppOnly
              return (
                <button
                  key={f.value || 'all'}
                  type="button"
                  onClick={() => {
                    setFilterType(f.value)
                    setMissingHppOnly(false)
                  }}
                  className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-bold transition ${
                    active
                      ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                      : 'border-[var(--border)] bg-white text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                  }`}
                >
                  {f.label}
                </button>
              )
            })}
            {canViewCost && (
              <button
                type="button"
                data-testid="inventory-filter-missing-hpp"
                onClick={() => {
                  setFilterType('')
                  setMissingHppOnly((prev) => !prev)
                }}
                className={`pond-chip min-h-[44px] shrink-0 border px-3.5 text-[12px] font-extrabold transition ${
                  missingHppOnly
                    ? 'border-[#DC2626] bg-[#DC2626] text-white'
                    : 'border-[#DC2626]/35 bg-[#FEE2E2]/65 text-[#DC2626] hover:bg-[#FEE2E2]'
                }`}
              >
                Belum ada HPP ({missingHppCount})
              </button>
            )}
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

          {loading ? (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan pergerakan gudang..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan saldo stok..." />
            </div>
          ) : visibleMovements.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              {missingHppOnly
                ? 'Semua pergerakan gudang pada tampilan ini sudah memiliki HPP.'
                : 'Belum ada pergerakan stok pada filter ini.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              {visibleMovements.map((mov, idx) => {
                const badge = movementBadge(mov.movement_type)
                const isDefaultWh = defaultWarehouseIds.has(mov.warehouse_id)
                const missingHpp = canViewCost && hasMissingHpp(mov)
                const isQuickOpen = quickHppMovId === mov.public_id
                return (
                  <article
                    key={mov.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex flex-col gap-2 p-2.5 lg:p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="pond-chip bg-[var(--blue-water-bg-2)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                            {mov.warehouse_name || `Gudang #${mov.warehouse_id}`}
                          </span>
                          {isDefaultWh && (
                            <span className="pond-chip bg-[var(--blue-pond)]/12 px-2 py-0.5 text-[10px] font-bold text-[var(--blue-pond)]">
                              Gudang Default
                            </span>
                          )}
                          {missingHpp && (
                            <span
                              data-testid={`inv-missing-hpp-badge-${mov.public_id}`}
                              className="pond-chip bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#DC2626]"
                            >
                              Belum ada HPP
                            </span>
                          )}
                        </div>

                        <p className="mt-1 truncate text-[13px] font-bold text-[var(--blue-navy-text)]">
                          {mov.item_name}
                        </p>
                        {mov.barcode && (
                          <p className="pond-meta mt-0.5 truncate font-semibold text-[#0A6EBD]">
                            Barcode: {mov.barcode} · {formatBarcodeLabel(mov.barcode_format)}
                          </p>
                        )}
                        {mov.notes && (
                          <p className="pond-meta mt-0.5 truncate text-[var(--text-muted)]">
                            {mov.notes}
                          </p>
                        )}
                        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                          {formatTanggalJamId(mov.created_at)}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p
                          className={`text-[15px] font-extrabold ${
                            badge.isOutbound ? 'text-[var(--danger)]' : 'text-[var(--blue-pond)]'
                          }`}
                        >
                          {badge.isOutbound ? `-${mov.qty}` : `+${mov.qty}`}
                        </p>
                        {canViewCost && (
                          missingHpp ? (
                            <p className="pond-meta mt-0.5 font-extrabold text-[#DC2626]">
                              HPP belum diisi
                            </p>
                          ) : mov.total_cost !== null ? (
                            <>
                              <p className="pond-meta font-bold text-[var(--blue-deep)]">
                                {formatRupiah(mov.total_cost)}
                              </p>
                              <p className="pond-meta text-[var(--text-muted)]">
                                @{formatRupiah(mov.unit_cost)}
                              </p>
                            </>
                          ) : null
                        )}
                        <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5">
                          {canEditInv && (
                            <button
                              type="button"
                              disabled={togglingMktMovId === mov.public_id}
                              data-testid={`inv-marketplace-toggle-${mov.public_id}`}
                              onClick={() => void handleToggleMovementMarketplace(mov)}
                              aria-pressed={mov.is_listed_online ?? true}
                              className={`inline-flex min-h-[44px] items-center gap-1 rounded-[10px] border px-2.5 text-[11.5px] font-bold transition disabled:opacity-55 ${
                                (mov.is_listed_online ?? true)
                                  ? outletMarketplacePublic
                                    ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E] hover:bg-[#BAE6FD]'
                                    : 'border-[#F59E0B]/55 bg-[#FEF3C7] text-[#92400E] hover:bg-[#FDE68A]'
                                  : 'border-[var(--border)] bg-white text-[var(--text-muted)] hover:bg-[#EFF8FD]'
                              }`}
                            >
                              {togglingMktMovId === mov.public_id
                                ? 'Menyimpan...'
                                : (mov.is_listed_online ?? true)
                                  ? outletMarketplacePublic
                                    ? 'Tampil di Pasar'
                                    : 'Siap Tampil (Toko Mati)'
                                  : 'Disembunyikan'}
                            </button>
                          )}
                          {canEditInv && (
                            <button
                              type="button"
                              data-testid={`inv-barcode-btn-${mov.public_id}`}
                              onClick={() => openBarcodeEditor(mov)}
                              aria-label={
                                mov.barcode
                                  ? `Ubah barcode ${mov.item_name}`
                                  : `Tambah barcode opsional ${mov.item_name}`
                              }
                              className={`inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border px-2.5 text-[11px] font-bold transition ${
                                mov.barcode
                                  ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] text-[#063A5E]'
                                  : 'border-[var(--border)] bg-white text-[var(--text-muted)] hover:bg-[#EFF8FD] hover:text-[#063A5E]'
                              }`}
                            >
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.1"
                                aria-hidden="true"
                              >
                                <path d="M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14" />
                              </svg>
                              <span className="hidden sm:inline">
                                {mov.barcode ? 'Barcode' : '+ Barcode'}
                              </span>
                            </button>
                          )}
                          {missingHpp && canEditInv && (
                            <button
                              type="button"
                              data-testid={`inv-fill-hpp-btn-${mov.public_id}`}
                              onClick={() => {
                                if (isQuickOpen) {
                                  setQuickHppMovId(null)
                                  setQuickHppVal('')
                                } else {
                                  setQuickHppMovId(mov.public_id)
                                  setQuickHppVal('')
                                }
                              }}
                              className="inline-flex min-h-[40px] items-center justify-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                            >
                              {isQuickOpen ? 'Tutup' : 'Isi HPP'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {isQuickOpen && canViewCost && canEditInv && (
                      <div className="rounded-[12px] border border-[#2EC5E6]/40 bg-[#EFF8FD] p-2.5">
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
                                setQuickHppMovId(null)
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
                  </article>
                )
              })}
            </div>
          )}

          {/* Bottom-Sheet Modal Opsional Barcode Barang Gudang */}
          <BottomSheetModal
            open={Boolean(barcodeTargetMov)}
            title={
              barcodeTargetMov
                ? `Barcode Opsional — ${barcodeTargetMov.item_name}`
                : 'Barcode Barang'
            }
            onClose={() => {
              setBarcodeTargetMov(null)
              setBarcodeInputVal('')
              setBarcodeFormatOverride('')
            }}
          >
            {barcodeTargetMov && (
              <div className="flex flex-col gap-3">
                <p className="pond-body text-[var(--text-muted)]">
                  Scan dengan kamera HP/webcam atau alat scanner, lalu simpan agar item ini bisa langsung discan di Kasir POS.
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
                      onClick={() => setBarcodeCameraOpen(true)}
                      aria-label="Scan barcode dengan kamera"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                    >
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        aria-hidden="true"
                      >
                        <path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                        <circle cx="12" cy="13" r="3.5" />
                      </svg>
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
                    onClick={() => void handleSaveMovementBarcode(false)}
                    className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[13px] disabled:opacity-55"
                  >
                    {savingBarcode ? 'Menyimpan...' : 'Simpan Barcode'}
                  </button>
                  {barcodeTargetMov.barcode && (
                    <button
                      type="button"
                      disabled={savingBarcode}
                      onClick={() => void handleSaveMovementBarcode(true)}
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
            open={barcodeCameraOpen}
            title="Scan Barcode Item Gudang"
            subtitle="Hasil scan otomatis terisi dan siap disimpan."
            initialCode={barcodeInputVal}
            onDetected={(code, fmt) => {
              setBarcodeInputVal(code)
              setBarcodeFormatOverride(fmt)
              setBarcodeCameraOpen(false)
            }}
            onClose={() => setBarcodeCameraOpen(false)}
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
                  className="pond-input mt-0.5 w-full px-2.5"
                >
                  {(bootstrap?.warehouses ?? []).map((wh) => (
                    <option key={wh.public_id} value={wh.public_id}>
                      {wh.name} {wh.is_default_warehouse ? '(Gudang Default)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-[var(--blue-water-bg)] p-1">
                <button
                  type="button"
                  onClick={() => setItemSource('manual')}
                  className={`min-h-[36px] rounded-[10px] text-[12px] font-bold ${
                    itemSource === 'manual' ? 'bg-white text-[var(--blue-pond)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  Ketik Nama Item
                </button>
                <button
                  type="button"
                  onClick={() => setItemSource('catalog')}
                  className={`min-h-[36px] rounded-[10px] text-[12px] font-bold ${
                    itemSource === 'catalog' ? 'bg-white text-[var(--blue-pond)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  Dari Katalog
                </button>
              </div>

              {itemSource === 'manual' ? (
                <div>
                  <label className="pond-meta font-bold">Nama Barang / Ikan Koi</label>
                  <SmartItemNameInput
                    value={manualItemName}
                    onChange={setManualItemName}
                    enableStockDetection={false}
                    placeholder="Contoh: Pelet Koi Sugiyama 10kg / Indomie"
                    className="pond-input mt-0.5 w-full px-2.5"
                  />
                </div>
              ) : (
                <div>
                  <label className="pond-meta font-bold">Pilih Item Katalog</label>
                  <select
                    value={selectedKoiPublicId}
                    onChange={(e) => setSelectedKoiPublicId(e.target.value)}
                    className="pond-input mt-0.5 w-full px-2.5"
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
                    className="pond-input mt-0.5 w-full px-2"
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
                    className="pond-input mt-0.5 w-full px-2.5"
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
                    className="pond-input mt-0.5 w-full px-2.5"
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
                  className="pond-input mt-0.5 w-full px-2.5"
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
                  className="pond-input w-full px-2.5"
                />
                <VoiceMicButton
                  value={notesInput}
                  onChange={setNotesInput}
                  label="Dikte Catatan Stok"
                />
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2 text-[12.5px] font-bold text-[#063A5E]">
                <input
                  type="checkbox"
                  checked={stockListedOnline}
                  onChange={(e) => setStockListedOnline(e.target.checked)}
                  className="h-5 w-5 accent-[#0A6EBD]"
                />
                <span>Tampilkan barang ini di Marketplace (jika toko aktif)</span>
              </label>

              <button
                type="submit"
                disabled={savingStock}
                className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13px] disabled:opacity-55"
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
