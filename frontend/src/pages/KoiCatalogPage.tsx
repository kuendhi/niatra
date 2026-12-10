import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { VoiceMicButton } from '../components/VoiceMicButton'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type {
  BranchItem,
  KoiGender,
  KoiPrivateItem,
  KoiStatus,
  MarketplaceSettings,
  PondWarehouseItem,
} from '../types/niatra'
import { MARKETPLACE_ADDON_CODE, useAccess } from '../utils/access'
import { formatRupiah } from '../utils/formatters'
import { resolveMediaUrl } from '../utils/media'
import { getStaggerStyle } from '../utils/staggerAnimation'

const VARIETY_CHIPS = ['Semua', 'Kohaku', 'Showa', 'Sanke', 'Shiro', 'Tancho']

export function KoiCatalogPage() {
  const { user, refreshUser } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const isOwner = user?.role === 'owner'
  const pondAddonActive = hasAddon('pond_management')
  const marketplaceAddonActive = hasAddon(MARKETPLACE_ADDON_CODE)
  const canViewInventory = canAccess('inventory', 'view')
  const canEdit = canAccess('inventory', 'create_edit')
  const canViewCost = canAccess('inventory', 'view_cost')

  const [items, setItems] = useState<KoiPrivateItem[]>([])
  const [branches, setBranches] = useState<BranchItem[]>([])
  const [ponds, setPonds] = useState<PondWarehouseItem[]>([])
  const [mktSettings, setMktSettings] = useState<MarketplaceSettings>({
    is_public_marketplace: false,
    store_slug: '',
    store_city: '',
    store_whatsapp: '',
  })

  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedVariety, setSelectedVariety] = useState('Semua')
  const [selectedPondId, setSelectedPondId] = useState('')

  // Modal Tambah/Edit Koi
  const [showKoiModal, setShowKoiModal] = useState(false)
  const [editingKoi, setEditingKoi] = useState<KoiPrivateItem | null>(null)
  const [branchId, setBranchId] = useState('')
  const [pondId, setPondId] = useState('')
  const [sku, setSku] = useState('')
  const [name, setName] = useState('')
  const [variety, setVariety] = useState('Kohaku')
  const [sizeCm, setSizeCm] = useState('')
  const [gender, setGender] = useState<KoiGender>('unknown')
  const [ageMonths, setAgeMonths] = useState('')
  const [breeder, setBreeder] = useState('')
  const [certificateInfo, setCertificateInfo] = useState('')
  const [costPrice, setCostPrice] = useState('0')
  const [sellPrice, setSellPrice] = useState('')
  const [promoPrice, setPromoPrice] = useState('')
  const [stockQty, setStockQty] = useState('1')
  const [status, setStatus] = useState<KoiStatus>('available')
  const [videoUrl, setVideoUrl] = useState('')
  const [description, setDescription] = useState('')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [uploadingMedia, setUploadingMedia] = useState(false)

  // Modal Pengaturan Lapis 1 Toko
  const [showStoreModal, setShowStoreModal] = useState(false)
  const [storeSlug, setStoreSlug] = useState('')
  const [storeCity, setStoreCity] = useState('')
  const [storeWhatsapp, setStoreWhatsapp] = useState('')

  const loadAll = useCallback(async () => {
    if (!pondAddonActive || !canViewInventory) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (selectedVariety !== 'Semua') params.set('variety', selectedVariety)
      if (selectedPondId) params.set('pond_id', selectedPondId)
      if (searchQuery.trim()) params.set('q', searchQuery.trim())
      const query = params.toString() ? `?${params.toString()}` : ''

      const [koiList, branchList, pondList, storeCfg] = await Promise.all([
        apiRequest<KoiPrivateItem[]>(`/v1/koi${query}`),
        apiRequest<BranchItem[]>('/branches'),
        apiRequest<PondWarehouseItem[]>('/ponds-warehouses?type=KOLAM'),
        apiRequest<MarketplaceSettings>('/v1/tenant/marketplace-settings'),
      ])
      setItems(koiList)
      setBranches(branchList)
      setPonds(pondList)
      setMktSettings(storeCfg)
      setStoreSlug(storeCfg.store_slug || '')
      setStoreCity(storeCfg.store_city || '')
      setStoreWhatsapp(storeCfg.store_whatsapp || '')
      setBranchId((prev) => prev || branchList[0]?.public_id || '')
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat katalog koi.',
      })
    } finally {
      setLoading(false)
    }
  }, [canViewInventory, pondAddonActive, selectedVariety, selectedPondId, searchQuery])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const pendingPreviews = useMemo(
    () => pendingFiles.map((f) => ({ name: f.name, url: URL.createObjectURL(f) })),
    [pendingFiles],
  )

  useEffect(() => {
    return () => {
      for (const p of pendingPreviews) {
        URL.revokeObjectURL(p.url)
      }
    }
  }, [pendingPreviews])

  function openCreateModal() {
    setEditingKoi(null)
    setBranchId(branches[0]?.public_id || '')
    setPondId(ponds[0]?.public_id || '')
    setSku(`KOI-${Date.now().toString().slice(-5)}`)
    setName('')
    setVariety('Kohaku')
    setSizeCm('')
    setGender('unknown')
    setAgeMonths('')
    setBreeder('')
    setCertificateInfo('')
    setCostPrice('0')
    setSellPrice('')
    setPromoPrice('')
    setStockQty('1')
    setStatus('available')
    setVideoUrl('')
    setDescription('')
    setPendingFiles([])
    setShowKoiModal(true)
  }

  function openEditModal(item: KoiPrivateItem) {
    setEditingKoi(item)
    setBranchId(item.branch_id)
    setPondId(item.pond_id || '')
    setSku(item.sku)
    setName(item.name)
    setVariety(item.variety)
    setSizeCm(item.size_cm)
    setGender(item.gender)
    setAgeMonths(item.age_months !== null ? String(item.age_months) : '')
    setBreeder(item.breeder || '')
    setCertificateInfo(item.certificate_info || '')
    setCostPrice(item.cost_price)
    setSellPrice(item.sell_price)
    setPromoPrice(item.promo_price || '')
    setStockQty(String(item.stock_qty))
    setStatus(item.status)
    setVideoUrl(item.video_url || '')
    setDescription(item.description || '')
    setPendingFiles([])
    setShowKoiModal(true)
  }

  async function handleToggleLayer1() {
    if (!isOwner || submitting) return
    if (!marketplaceAddonActive) {
      setFeedback({
        type: 'err',
        text: 'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.',
      })
      return
    }
    setFeedback(null)
    setSubmitting(true)
    try {
      const updated = await apiRequest<MarketplaceSettings>('/v1/tenant/marketplace-settings', {
        method: 'PATCH',
        body: JSON.stringify({ is_public_marketplace: !mktSettings.is_public_marketplace }),
      })
      setMktSettings(updated)
      await refreshUser()
      setFeedback({
        type: 'ok',
        text: updated.is_public_marketplace
          ? 'Marketplace Toko (Lapis 1) sekarang AKTIF.'
          : 'Marketplace Toko (Lapis 1) dimatikan (Privat).',
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status toko.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSaveStoreSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const updated = await apiRequest<MarketplaceSettings>('/v1/tenant/marketplace-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          store_slug: storeSlug.trim() || undefined,
          store_city: storeCity.trim(),
          store_whatsapp: storeWhatsapp.trim(),
        }),
      })
      setMktSettings(updated)
      setShowStoreModal(false)
      await refreshUser()
      setFeedback({ type: 'ok', text: 'Profil toko marketplace berhasil diperbarui.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui profil toko.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleToggleLayer2(item: KoiPrivateItem) {
    if (!marketplaceAddonActive) {
      setFeedback({
        type: 'err',
        text: 'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.',
      })
      return
    }
    setFeedback(null)
    try {
      await apiRequest<KoiPrivateItem>(`/v1/koi/${item.public_id}/toggle-online`, {
        method: 'PATCH',
        body: JSON.stringify({ is_listed_online: !item.is_listed_online }),
      })
      setFeedback({
        type: 'ok',
        text: !item.is_listed_online
          ? `"${item.name}" sekarang ditandai Tampil Online (Lapis 2).`
          : `"${item.name}" disembunyikan dari Marketplace.`,
      })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status tampil online.',
      })
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(event.target.files || [])
    event.target.value = ''
    if (chosen.length === 0) return

    if (editingKoi) {
      const remainingSlots = 4 - editingKoi.media.length
      if (remainingSlots <= 0) {
        setFeedback({ type: 'err', text: 'Maksimal 4 foto per ikan koi.' })
        return
      }
      setUploadingMedia(true)
      setFeedback(null)
      try {
        for (const file of chosen.slice(0, remainingSlots)) {
          const formData = new FormData()
          formData.append('file', file)
          await apiRequest(`/v1/koi/${editingKoi.public_id}/media`, {
            method: 'POST',
            body: formData,
          })
        }
        const refreshed = await apiRequest<KoiPrivateItem>(`/v1/koi/${editingKoi.public_id}`)
        setEditingKoi(refreshed)
        await loadAll()
        setFeedback({ type: 'ok', text: 'Foto WebP (<150 KB) berhasil diunggah.' })
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof ApiError ? err.message : 'Gagal mengunggah foto.',
        })
      } finally {
        setUploadingMedia(false)
      }
    } else {
      setPendingFiles((prev) => [...prev, ...chosen].slice(0, 4))
    }
  }

  async function handleDeleteExistingMedia(koiPublicId: string, mediaId: number) {
    setUploadingMedia(true)
    setFeedback(null)
    try {
      await apiRequest(`/v1/koi/${koiPublicId}/media/${mediaId}`, { method: 'DELETE' })
      const refreshed = await apiRequest<KoiPrivateItem>(`/v1/koi/${koiPublicId}`)
      setEditingKoi(refreshed)
      await loadAll()
      setFeedback({ type: 'ok', text: 'Foto berhasil dihapus.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus foto.',
      })
    } finally {
      setUploadingMedia(false)
    }
  }

  async function handleSaveKoi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      const payload = {
        branch_id: branchId,
        pond_id: pondId || null,
        sku: sku.trim(),
        name: name.trim(),
        variety: variety.trim(),
        size_cm: sizeCm,
        gender,
        age_months: ageMonths ? Number(ageMonths) : null,
        breeder: breeder.trim() || null,
        certificate_info: certificateInfo.trim() || null,
        cost_price: costPrice || '0',
        sell_price: sellPrice,
        promo_price: promoPrice.trim() ? promoPrice.trim() : null,
        clear_promo_price: Boolean(editingKoi && !promoPrice.trim()),
        stock_qty: Number(stockQty) || 1,
        status,
        video_url: videoUrl.trim() || null,
        description: description.trim() || null,
      }

      if (editingKoi) {
        await apiRequest<KoiPrivateItem>(`/v1/koi/${editingKoi.public_id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        setFeedback({ type: 'ok', text: `Data koi "${name}" diperbarui.` })
      } else {
        const created = await apiRequest<KoiPrivateItem>('/v1/koi', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        for (const file of pendingFiles.slice(0, 4)) {
          const fd = new FormData()
          fd.append('file', file)
          await apiRequest(`/v1/koi/${created.public_id}/media`, {
            method: 'POST',
            body: fd,
          })
        }
        setFeedback({ type: 'ok', text: `Koi "${name}" berhasil ditambahkan.` })
      }

      setShowKoiModal(false)
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan data koi.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDeleteKoi(item: KoiPrivateItem) {
    setFeedback(null)
    try {
      await apiRequest(`/v1/koi/${item.public_id}`, { method: 'DELETE' })
      setFeedback({ type: 'ok', text: `"${item.name}" dihapus dari katalog.` })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus koi.',
      })
    }
  }

  const pondNameMap = useMemo(
    () => new Map(ponds.map((p) => [p.public_id, p.name])),
    [ponds],
  )

  if (!pondAddonActive || !canViewInventory) {
    return (
      <AppShell title="Katalog Koi">
        <div className="flex flex-col gap-3">
          <AccessGuardNotice
            badgeText={!pondAddonActive ? 'Add-On Diperlukan' : 'Akses Terbatas'}
            title={
              !pondAddonActive
                ? 'Menu Koi Tidak Aktif di Paket Basic'
                : 'Akses Katalog Koi Terbatas'
            }
            message={
              !pondAddonActive
                ? 'Halaman Katalog Koi termasuk dalam Add-On Manajemen Kolam & Budidaya (atau Paket Tani & Budidaya). Untuk Paket Basic, silakan kelola barang di Master Barang & Gudang.'
                : 'Peran Anda belum memiliki izin melihat Katalog Koi & Gudang.'
            }
          />
          {!pondAddonActive && (
            <div className="flex flex-wrap gap-2">
              <Link
                to="/app/master-items"
                className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-[13px] font-bold"
              >
                Buka Master Barang &amp; Gudang
              </Link>
              <Link
                to="/app/settings/addons"
                className="pond-btn-secondary inline-flex min-h-[44px] items-center justify-center px-4 text-[13px] font-bold"
              >
                Lihat Add-On &amp; Paket
              </Link>
            </div>
          )}
        </div>
      </AppShell>
    )
  }

  return (
    <AppShell title="Katalog Koi" subtitle={`${items.length} Ikan Koi`}>
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* Panel Kontrol Lapis 1 Marketplace Toko */}
        <section className="pond-card anim-bounce-card p-2.5 lg:p-4">
          <div className="mb-1.5 flex items-center justify-between gap-2 lg:mb-2">
            <h1 className="pond-h1 text-[var(--blue-navy-text)]">Katalog Koi</h1>
            <span className="pond-meta font-semibold text-[var(--text-muted)]">
              {items.length} Ikan Koi
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                  Lapis 1: Toko
                </span>
                <span
                  className={`pond-body font-extrabold ${
                    mktSettings.is_public_marketplace
                      ? 'text-[var(--blue-pond)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {mktSettings.is_public_marketplace ? 'ONLINE (Publik)' : 'PRIVAT (Mati)'}
                </span>
              </div>
              <p className="pond-meta mt-0.5 truncate text-[var(--text-muted)]">
                Slug: {mktSettings.store_slug || '-'} &bull; Kota: {mktSettings.store_city || '-'} &bull; WA:{' '}
                {mktSettings.store_whatsapp || '-'}
              </p>
            </div>
            <div className="grid w-full grid-cols-2 gap-[6px] sm:w-auto sm:flex">
              {isOwner && !marketplaceAddonActive ? (
                <Link
                  to="/app/settings/addons"
                  className="pond-btn-primary anim-bounce-btn col-span-2 inline-flex min-h-[44px] items-center justify-center rounded-[12px] px-3.5 text-[12px] font-extrabold lg:text-[13px]"
                >
                  Buka Toko Add-On
                </Link>
              ) : (
                <>
                  {isOwner && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleLayer1()}
                      className={`anim-bounce-btn min-h-[44px] rounded-[12px] px-3 py-1.5 text-[12px] font-bold lg:text-[13px] ${
                        mktSettings.is_public_marketplace
                          ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                          : 'pond-btn-primary'
                      }`}
                    >
                      {mktSettings.is_public_marketplace ? 'Matikan Toko' : 'Aktifkan Toko'}
                    </button>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setShowStoreModal(true)}
                      className="pond-btn-secondary min-h-[44px] px-3 py-1.5 text-[12px] lg:text-[13px]"
                    >
                      Atur Slug &amp; WA
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          {!marketplaceAddonActive && (
            <p className="mt-2 rounded-[10px] border border-[#2EC5E6]/60 bg-[#EFF8FD] px-3 py-2 text-[11.5px] font-semibold text-[#063A5E]">
              Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.
            </p>
          )}
        </section>

        {/* Sticky Search + Filter + Tombol Tambah */}
        <section className="sticky top-[46px] z-20 rounded-[14px] border border-[var(--border)] bg-[var(--white)] p-2 shadow-[var(--shadow-card)] lg:static lg:rounded-[16px] lg:p-4">
          <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
            <div className="col-span-2 lg:col-span-1">
              <label htmlFor="koi-search" className="sr-only">
                Cari nama, SKU, atau varietas koi
              </label>
              <input
                id="koi-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, SKU, varietas..."
                className="pond-input w-full px-3 py-1.5"
              />
            </div>
            <div>
              <label htmlFor="koi-pond-filter" className="sr-only">
                Filter kolam
              </label>
              <select
                id="koi-pond-filter"
                value={selectedPondId}
                onChange={(e) => setSelectedPondId(e.target.value)}
                className="pond-input w-full px-2.5 py-1.5"
              >
                <option value="">Semua Kolam</option>
                {ponds.map((p) => (
                  <option key={p.public_id} value={p.public_id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={openCreateModal}
                className="pond-btn-primary flex items-center justify-center px-3 py-1.5 text-[12px] lg:text-[13.5px]"
              >
                + Tambah Koi
              </button>
            )}
          </div>

          <div className="no-scrollbar mt-1.5 flex gap-1 overflow-x-auto pb-0.5 lg:mt-2 lg:gap-1.5">
            {VARIETY_CHIPS.map((chip) => {
              const active = selectedVariety === chip
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setSelectedVariety(chip)}
                  className={`pond-chip pond-meta min-h-[28px] shrink-0 px-2.5 py-1 font-bold transition ${
                    active
                      ? 'bg-[var(--blue-pond)] text-white'
                      : 'border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-deep)]'
                  }`}
                >
                  {chip}
                </button>
              )
            })}
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`pond-body rounded-[14px] border p-2.5 font-semibold ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Grid Katalog Koi: WAJIB 2 Kolom Rapat di HP (gap 6px, padding 6px), 4 Kolom di PC */}
        <section>
          {loading ? (
            <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
              <CardLoadingSkeleton variant="detail" label="Menyiapkan koi..." />
              <CardLoadingSkeleton variant="detail" label="Menyiapkan media koi..." />
              <CardLoadingSkeleton variant="detail" label="Menyiapkan stok kolam..." />
              <CardLoadingSkeleton variant="detail" label="Menyiapkan data varietas..." />
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card flex min-h-[108px] flex-col items-center justify-center p-3 text-center">
              <p className="pond-h2 text-[var(--blue-navy-text)]">
                Belum ada ikan koi di katalog
              </p>
              <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                Tekan tombol + Tambah Koi untuk mulai mengisi stok kolam.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
              {items.map((item, idx) => {
                const primaryPhoto = item.media.find((m) => m.is_primary) || item.media[0]
                const activePrice = item.promo_price || item.sell_price
                return (
                  <article
                    key={item.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex flex-col overflow-hidden"
                  >
                    <div className="relative aspect-square max-h-[118px] w-full bg-[var(--blue-water-bg-2)] lg:max-h-none">
                      {primaryPhoto ? (
                        <img
                          src={resolveMediaUrl(primaryPhoto.url)}
                          alt={item.name}
                          fetchPriority={idx < 2 ? 'high' : undefined}
                          loading={idx >= 2 ? 'lazy' : undefined}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="pond-meta flex h-full w-full items-center justify-center px-2 text-center font-semibold text-[var(--text-muted)]">
                          Belum ada foto
                        </div>
                      )}
                      <span
                        className={`pond-chip pond-meta absolute top-1.5 left-1.5 px-2 py-0.5 font-bold ${
                          item.status === 'available'
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : item.status === 'sold'
                              ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                              : 'bg-[var(--warning-bg)] text-[var(--blue-navy-text)]'
                        }`}
                      >
                        {item.status} &bull; {item.stock_qty}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-[6px] lg:p-3">
                      <div>
                        <span className="pond-meta block truncate font-bold text-[var(--blue-pond)]">
                          {item.variety} &bull; {item.size_cm} cm
                        </span>
                        <h2 className="pond-body mt-0.5 line-clamp-1 font-extrabold text-[var(--blue-navy-text)]">
                          {item.name}
                        </h2>
                        <p className="pond-meta truncate text-[var(--text-muted)]">
                          {item.pond_id ? pondNameMap.get(item.pond_id) || 'Kolam' : 'Tanpa kolam'}
                        </p>

                        <div className="mt-1">
                          <p className="pond-price">{formatRupiah(activePrice)}</p>
                          {item.promo_price && (
                            <p className="pond-meta text-[var(--text-muted)] line-through">
                              {formatRupiah(item.sell_price)}
                            </p>
                          )}
                          {canViewCost && (
                            <p className="pond-meta font-medium text-[var(--text-muted)]">
                              Modal: {formatRupiah(item.cost_price)}
                            </p>
                          )}
                        </div>
                      </div>

                      {canEdit && (
                        <div className="mt-1.5 flex flex-col gap-1">
                          <button
                            type="button"
                            disabled={!marketplaceAddonActive}
                            onClick={() => void handleToggleLayer2(item)}
                            className={`min-h-[44px] w-full rounded-[10px] px-2 py-1 text-[10.5px] font-bold transition disabled:cursor-not-allowed disabled:opacity-55 lg:text-[12px] ${
                              !marketplaceAddonActive
                                ? 'border border-[#D6EBF7] bg-[#F1F6FA] text-[#5B7A8C]'
                                : item.is_listed_online
                                  ? 'border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                                  : 'border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                            }`}
                          >
                            {!marketplaceAddonActive
                              ? 'Butuh Add-On'
                              : item.is_listed_online
                                ? 'Online ON (Lapis 2)'
                                : 'Online OFF'}
                          </button>

                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="pond-btn-secondary min-h-[32px] px-2 py-1 text-[11px] lg:text-[12px]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteKoi(item)}
                              className="min-h-[32px] rounded-[10px] bg-[var(--danger-bg)] px-2 py-1 text-[11px] font-bold text-[var(--danger)] lg:text-[12px]"
                            >
                              Hapus
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom-Sheet / Modal Tambah & Edit Koi */}
      <BottomSheetModal
        open={showKoiModal}
        title={editingKoi ? `Edit Koi — ${editingKoi.name}` : 'Tambah Ikan Koi Baru'}
        onClose={() => setShowKoiModal(false)}
      >
        <form onSubmit={(e) => void handleSaveKoi(e)} method="POST" className="space-y-3">
          {/* Upload Foto 1-4 WebP */}
          <div className="rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--blue-navy-text)]">
                Foto Koi (1 wajib untuk Online, maks 4 foto WebP &lt;150 KB)
              </p>
              <label className="pond-btn-primary inline-flex min-h-10 cursor-pointer items-center px-3 py-1.5 text-xs">
                {uploadingMedia ? 'Memproses...' : '+ Pilih Foto'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={uploadingMedia}
                  onChange={(e) => void handleFileSelect(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {editingKoi ? (
              <div className="mt-2.5 grid grid-cols-4 gap-2">
                {editingKoi.media.map((m) => (
                  <div key={m.id} className="relative overflow-hidden rounded-[10px] border border-[var(--border)] bg-white">
                    <img
                      src={resolveMediaUrl(m.url)}
                      alt={editingKoi.name}
                      className="aspect-square w-full object-cover"
                    />
                    {m.is_primary && (
                      <span className="absolute top-1 left-1 rounded bg-[var(--blue-pond)] px-1 text-[9px] font-bold text-white">
                        Utama
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => void handleDeleteExistingMedia(editingKoi.public_id, m.id)}
                      className="block w-full bg-[var(--danger-bg)] py-1 text-[10px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              pendingPreviews.length > 0 && (
                <div className="mt-2.5 grid grid-cols-4 gap-2">
                  {pendingPreviews.map((p, index) => (
                    <div key={p.url} className="relative overflow-hidden rounded-[10px] border border-[var(--border)] bg-white">
                      <img src={p.url} alt={p.name} className="aspect-square w-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setPendingFiles((prev) => prev.filter((_, i) => i !== index))
                        }
                        className="block w-full bg-[var(--danger-bg)] py-1 text-[10px] font-bold text-[var(--danger)]"
                      >
                        Batal
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_branch" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Cabang *
              </label>
              <select
                id="koi_branch"
                required
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="pond-input px-2.5 py-2 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.public_id} value={b.public_id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_pond" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Kolam
              </label>
              <select
                id="koi_pond"
                value={pondId}
                onChange={(e) => setPondId(e.target.value)}
                className="pond-input px-2.5 py-2 text-sm"
              >
                <option value="">Tanpa Kolam</option>
                {ponds.map((p) => (
                  <option key={p.public_id} value={p.public_id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="koi_sku" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Kode / SKU *
              </label>
              <input
                id="koi_sku"
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_variety" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Varietas *
              </label>
              <input
                id="koi_variety"
                type="text"
                required
                placeholder="Kohaku / Showa / Sanke"
                value={variety}
                onChange={(e) => setVariety(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1">
              <label htmlFor="koi_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Ikan Koi *
              </label>
              <input
                id="koi_name"
                type="text"
                required
                placeholder="Contoh: Kohaku Maruten Blitar"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="koi_size" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Ukuran (cm) *
              </label>
              <input
                id="koi_size"
                type="number"
                step="0.1"
                min="1"
                required
                value={sizeCm}
                onChange={(e) => setSizeCm(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_gender" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Jenis Kelamin
              </label>
              <select
                id="koi_gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as KoiGender)}
                className="pond-input px-2.5 py-2 text-sm"
              >
                <option value="unknown">Belum Tahu</option>
                <option value="female">Betina (Female)</option>
                <option value="male">Jantan (Male)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="koi_cost" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Harga Modal / HPP (Rp)
              </label>
              <input
                id="koi_cost"
                type="number"
                min="0"
                step="1000"
                required
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_sell" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Harga Jual (Rp) *
              </label>
              <input
                id="koi_sell"
                type="number"
                min="1000"
                step="1000"
                required
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="koi_promo" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Harga Promo (Opsional)
              </label>
              <input
                id="koi_promo"
                type="number"
                min="1000"
                step="1000"
                value={promoPrice}
                onChange={(e) => setPromoPrice(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_stock" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Stok (ekor) *
              </label>
              <input
                id="koi_stock"
                type="number"
                min="0"
                required
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="koi_status" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Status
              </label>
              <select
                id="koi_status"
                value={status}
                onChange={(e) => setStatus(e.target.value as KoiStatus)}
                className="pond-input px-2.5 py-2 text-sm"
              >
                <option value="available">Tersedia (Available)</option>
                <option value="reserved">Dipesan (Reserved)</option>
                <option value="quarantine">Karantina (Quarantine)</option>
                <option value="sold">Terjual (Sold)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="koi_breeder" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Breeder / Farm Asal
              </label>
              <input
                id="koi_breeder"
                type="text"
                value={breeder}
                onChange={(e) => setBreeder(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1">
              <label htmlFor="koi_video" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Link Video (YouTube / TikTok / Instagram)
              </label>
              <input
                id="koi_video"
                type="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1.5">
              <label htmlFor="koi_desc" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Catatan / Keterangan Ikan
              </label>
              <textarea
                id="koi_desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="pond-input px-3 py-2 text-sm"
              />
              <VoiceMicButton
                value={description}
                onChange={setDescription}
                label="Dikte Keterangan Ikan"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingMedia}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : editingKoi ? 'Simpan Perubahan' : 'Simpan Ikan Koi'}
          </button>
        </form>
      </BottomSheetModal>

      {/* Bottom-Sheet / Modal Pengaturan Toko Marketplace Lapis 1 */}
      <BottomSheetModal
        open={showStoreModal}
        title="Pengaturan Toko Marketplace (Lapis 1)"
        onClose={() => setShowStoreModal(false)}
      >
        <form onSubmit={(e) => void handleSaveStoreSettings(e)} method="POST" className="space-y-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="store_slug" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Slug Toko Publik *
            </label>
            <input
              id="store_slug"
              type="text"
              required
              value={storeSlug}
              onChange={(e) => setStoreSlug(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="store_city" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Kota Farm
            </label>
            <input
              id="store_city"
              type="text"
              value={storeCity}
              onChange={(e) => setStoreCity(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="store_wa" className="text-xs font-bold text-[var(--blue-navy-text)]">
              Nomor WhatsApp Order
            </label>
            <input
              id="store_wa"
              type="tel"
              placeholder="081234567890"
              value={storeWhatsapp}
              onChange={(e) => setStoreWhatsapp(e.target.value)}
              className="pond-input px-3.5 py-2"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Profil Toko'}
          </button>
        </form>
      </BottomSheetModal>
    </AppShell>
  )
}
