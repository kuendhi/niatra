import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { NiatraBrandMark } from '../components/NiatraLogoLoader'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { PublicMarketplaceKoiItem, PublicMarketplaceListResponse } from '../types/niatra'
import {
  buildWhatsappOrderUrl,
  detectVideoPlatformLabel,
  extractYouTubeEmbedUrl,
  formatRupiah,
} from '../utils/formatters'
import { resolveMediaUrl } from '../utils/media'

const CATEGORY_CHIPS = ['Semua', 'Kohaku', 'Showa', 'Sanke', 'Shiro', 'Lainnya'] as const
const MAIN_VARIETIES = new Set(['kohaku', 'showa', 'sanke', 'shiro'])

export function MarketplacePage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const [items, setItems] = useState<PublicMarketplaceKoiItem[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [searchText, setSearchText] = useState('')
  const [activeChip, setActiveChip] = useState<string>('Semua')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Detail Bottom-Sheet / Modal
  const [selectedKoi, setSelectedKoi] = useState<PublicMarketplaceKoiItem | null>(null)
  const [activePhotoIndex, setActivePhotoIndex] = useState(0)
  const [videoActivated, setVideoActivated] = useState(false)

  const loadMarketplace = useCallback(async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const params = new URLSearchParams()
      params.set('page', String(page))
      params.set('page_size', activeChip === 'Lainnya' ? '48' : '20')
      if (searchText.trim()) params.set('q', searchText.trim())
      if (activeChip !== 'Semua' && activeChip !== 'Lainnya') {
        params.set('variety', activeChip)
      }

      const data = await apiRequest<PublicMarketplaceListResponse>(
        `/public/marketplace/items?${params.toString()}`,
        { method: 'GET' },
        false,
      )
      const filtered =
        activeChip === 'Lainnya'
          ? data.items.filter((i) => !MAIN_VARIETIES.has(i.variety.trim().toLowerCase()))
          : data.items
      setItems(filtered)
      setTotalPages(data.total_pages)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal memuat Marketplace Koi Niatra.',
      )
    } finally {
      setLoading(false)
    }
  }, [page, activeChip, searchText])

  useEffect(() => {
    void loadMarketplace()
  }, [loadMarketplace])

  // Buka detail otomatis jika ada ?item=<public_id>
  useEffect(() => {
    const itemId = searchParams.get('item')
    if (!itemId) return
    let active = true
    ;(async () => {
      try {
        const detail = await apiRequest<PublicMarketplaceKoiItem>(
          `/public/marketplace/items/${encodeURIComponent(itemId)}`,
          { method: 'GET' },
          false,
        )
        if (!active) return
        setSelectedKoi(detail)
        setActivePhotoIndex(0)
        setVideoActivated(false)
      } catch {
        // Abaikan jika tautan item tidak tersedia lagi
      }
    })()
    return () => {
      active = false
    }
  }, [searchParams])

  function openKoiDetail(item: PublicMarketplaceKoiItem) {
    setSelectedKoi(item)
    setActivePhotoIndex(0)
    setVideoActivated(false)
  }

  function closeKoiDetail() {
    setSelectedKoi(null)
    setVideoActivated(false)
    if (searchParams.has('item')) {
      const next = new URLSearchParams(searchParams)
      next.delete('item')
      setSearchParams(next, { replace: true })
    }
  }

  const selectedMediaList = useMemo(() => {
    if (!selectedKoi) return []
    if (selectedKoi.media.length > 0) return selectedKoi.media
    if (selectedKoi.primary_photo_url) {
      return [{ url: selectedKoi.primary_photo_url, sort_order: 1, is_primary: true }]
    }
    return []
  }, [selectedKoi])

  const youtubeEmbed = useMemo(
    () => extractYouTubeEmbedUrl(selectedKoi?.video_url),
    [selectedKoi?.video_url],
  )

  return (
    <div className="min-h-dvh bg-[var(--blue-water-bg)] text-[var(--blue-navy-text)]">
      {/* Hero Gradasi Biru Kolam: Ultra-Compact di HP, Lega di PC */}
      <header className="pond-hero px-[8px] py-2 shadow-[var(--shadow-card)] lg:px-[24px] lg:py-5">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-1.5 lg:gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <NiatraBrandMark sizeClass="h-9 w-[80px] px-1.5 lg:h-11 lg:w-[96px] lg:px-2" />
              <div className="min-w-0">
                <h1 className="pond-h1 truncate text-white">Marketplace Koi Niatra</h1>
                <p className="pond-body hidden text-[var(--aqua-soft)] lg:block">
                  Temukan ikan koi pilihan langsung dari kolam petani terpercaya.
                </p>
              </div>
            </div>
            <Link
              to={user ? (user.role === 'superadmin' ? '/superadmin' : '/app') : '/login'}
              className="pond-chip pond-meta inline-flex min-h-[32px] shrink-0 items-center bg-white/15 px-3 py-1 font-bold text-white hover:bg-white/25 lg:min-h-[38px] lg:px-4 lg:text-[13px]"
            >
              {user ? 'Dashboard' : 'Masuk Petani'}
            </Link>
          </div>

          <search className="w-full">
            <label htmlFor="marketplace-search" className="sr-only">
              Cari ikan koi atau kota farm
            </label>
            <input
              id="marketplace-search"
              type="search"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value)
                setPage(1)
              }}
              placeholder="Cari koi, varietas, farm, atau kota..."
              className="h-[40px] w-full rounded-[12px] border border-white/30 bg-white px-3 py-1.5 text-[13px] text-[var(--blue-navy-text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-white lg:h-[44px] lg:text-[14px]"
            />
          </search>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-[8px] px-[8px] py-[8px] lg:gap-4 lg:px-[24px] lg:py-[24px]">
        {/* Chip Kategori Scroll Horizontal */}
        <div
          aria-label="Filter Varietas Koi"
          className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 lg:gap-2"
        >
          {CATEGORY_CHIPS.map((chip) => {
            const active = activeChip === chip
            return (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setActiveChip(chip)
                  setPage(1)
                }}
                className={`pond-chip pond-meta min-h-[30px] shrink-0 px-3 py-1 font-bold transition lg:min-h-[34px] lg:px-3.5 lg:text-[12px] ${
                  active
                    ? 'bg-[var(--blue-pond)] text-white shadow-xs'
                    : 'border border-[var(--border)] bg-[var(--white)] text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                }`}
              >
                {chip}
              </button>
            )
          })}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="pond-body rounded-[14px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-2.5 font-semibold text-[var(--danger)]"
          >
            {errorMsg}
          </div>
        )}

        {/* Grid Katalog Publik: HP 2 Kolom Rapat (gap 6px, padding 6px), PC 4-5 Kolom */}
        {loading ? (
          <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 xl:grid-cols-5 lg:gap-4">
            <CardLoadingSkeleton variant="detail" label="Menyiapkan koi petani..." />
            <CardLoadingSkeleton variant="detail" label="Menyiapkan foto koi..." />
            <CardLoadingSkeleton variant="detail" label="Menyiapkan harga jual..." />
            <CardLoadingSkeleton variant="detail" label="Menyiapkan status kolam..." />
          </div>
        ) : items.length === 0 ? (
          <div className="pond-card flex max-h-[120px] min-h-[100px] flex-col items-center justify-center p-3 text-center">
            <p className="pond-h2 text-[var(--blue-navy-text)]">
              Belum ada koi yang tayang saat ini
            </p>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              Coba ganti kata kunci atau pilih kategori varietas lain.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 xl:grid-cols-5 lg:gap-4">
            {items.map((item, idx) => {
              const displayPrice = item.promo_price || item.sell_price
              const priceText = formatRupiah(displayPrice)
              const waUrl = buildWhatsappOrderUrl({
                phone: item.store.store_whatsapp,
                koiName: item.name,
                sizeCm: item.size_cm,
                priceText,
                publicId: item.public_id,
              })

              return (
                <article
                  key={item.public_id}
                  className="pond-card flex flex-col overflow-hidden transition hover:shadow-[var(--shadow-card-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => openKoiDetail(item)}
                    className="relative block aspect-square max-h-[118px] w-full overflow-hidden bg-[var(--blue-water-bg-2)] text-left lg:max-h-none"
                  >
                    {item.primary_photo_url ? (
                      <img
                        src={resolveMediaUrl(item.primary_photo_url)}
                        alt={item.name}
                        fetchPriority={idx < 2 ? 'high' : undefined}
                        loading={idx >= 2 ? 'lazy' : undefined}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="pond-meta flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                        Foto Koi
                      </div>
                    )}
                    <span className="pond-chip pond-meta absolute top-1.5 left-1.5 bg-[var(--blue-deep)]/85 px-2 py-0.5 font-bold text-white">
                      {item.variety} &bull; {item.size_cm} cm
                    </span>
                  </button>

                  <div className="flex flex-1 flex-col justify-between p-[6px] lg:p-3">
                    <div>
                      <h2 className="pond-body line-clamp-1 font-extrabold text-[var(--blue-navy-text)]">
                        {item.name}
                      </h2>
                      <p className="pond-meta mt-0.5 truncate font-medium text-[var(--text-muted)]">
                        {item.store.name}
                        {item.store.store_city ? ` • ${item.store.store_city}` : ''}
                      </p>

                      <div className="mt-1">
                        <p className="pond-price">{priceText}</p>
                        {item.promo_price && (
                          <p className="pond-meta text-[var(--text-muted)] line-through">
                            {formatRupiah(item.sell_price)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => openKoiDetail(item)}
                        className="pond-btn-secondary min-h-[34px] w-full px-2 py-1 text-[11px] lg:text-[12px]"
                      >
                        Detail
                      </button>
                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pond-btn-primary flex min-h-[42px] w-full items-center justify-center px-2 py-1 text-center text-[11.5px] lg:text-[12.5px]"
                        >
                          Pesan via WhatsApp
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openKoiDetail(item)}
                          className="pond-btn-primary min-h-[42px] w-full px-2 py-1 text-[11.5px] lg:text-[12.5px]"
                        >
                          Lihat Info Farm
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="pond-btn-secondary min-h-11 px-4 text-xs disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <span className="text-xs font-bold text-[var(--blue-deep)]">
              Hal {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="pond-btn-secondary min-h-11 px-4 text-xs disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        )}

        {/* Footer Legal Publik Marketplace */}
        <footer className="pond-card mx-auto mt-2 flex w-full max-w-xl flex-col items-center justify-center gap-2.5 px-4 py-3.5 text-center lg:px-5">
          <div className="space-y-1 text-center">
            <p className="text-[12.5px] font-extrabold text-[#063A5E] lg:text-[13.5px]">
              Ketentuan Resmi &amp; Dukungan Niatra
            </p>
            <p className="text-[11px] leading-relaxed font-medium text-[var(--text-muted)] lg:text-[12px]">
              Dikembangkan oleh AI Lab Blitar / Abadi Innovation Lab Blitar &bull; Support:{' '}
              <a
                href="mailto:quendhi@gmail.com"
                className="font-bold text-[#0A6EBD] underline hover:text-[#063A5E]"
              >
                quendhi@gmail.com
              </a>{' '}
              &bull; Website:{' '}
              <a
                href="https://www.aplikasi.cv"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0A6EBD] underline hover:text-[#063A5E]"
              >
                www.aplikasi.cv
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link
              to="/terms-and-conditions"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
            >
              Terms &amp; Conditions
            </Link>
            <Link
              to="/terms-of-service"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-4 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
            >
              Terms of Service
            </Link>
          </div>
        </footer>
      </main>

      {/* Bottom-Sheet (HP) / Modal (PC) Detail Koi Publik */}
      <BottomSheetModal
        open={Boolean(selectedKoi)}
        title={selectedKoi ? selectedKoi.name : 'Detail Koi'}
        onClose={closeKoiDetail}
      >
        {selectedKoi && (
          <div className="space-y-3">
            {/* Galeri 1-4 Foto WebP */}
            {selectedMediaList.length > 0 && (
              <div>
                <div className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)]">
                  <img
                    src={resolveMediaUrl(selectedMediaList[activePhotoIndex]?.url)}
                    alt={selectedKoi.name}
                    className="aspect-square w-full object-cover"
                  />
                </div>
                {selectedMediaList.length > 1 && (
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {selectedMediaList.map((m, idx) => (
                      <button
                        key={m.url}
                        type="button"
                        onClick={() => setActivePhotoIndex(idx)}
                        className={`overflow-hidden rounded-[10px] border-2 ${
                          idx === activePhotoIndex
                            ? 'border-[var(--blue-pond)]'
                            : 'border-[var(--border)]'
                        }`}
                      >
                        <img
                          src={resolveMediaUrl(m.url)}
                          alt={`${selectedKoi.name} ${idx + 1}`}
                          fetchPriority="low"
                          loading="lazy"
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Info Utama & Harga */}
            <div className="rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="pond-chip bg-[var(--aqua-soft)] px-3 py-1 text-xs font-bold text-[var(--blue-pond)]">
                  {selectedKoi.variety} &bull; {selectedKoi.size_cm} cm
                </span>
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  SKU: {selectedKoi.sku}
                </span>
              </div>

              <div className="mt-2 flex items-baseline gap-2">
                <p className="pond-price text-xl lg:text-2xl">
                  {formatRupiah(selectedKoi.promo_price || selectedKoi.sell_price)}
                </p>
                {selectedKoi.promo_price && (
                  <p className="text-sm text-[var(--text-muted)] line-through">
                    {formatRupiah(selectedKoi.sell_price)}
                  </p>
                )}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs text-[var(--blue-navy-text)]">
                <p>
                  <strong>Farm:</strong> {selectedKoi.store.name}
                </p>
                <p>
                  <strong>Kota:</strong> {selectedKoi.store.store_city || '-'}
                </p>
                <p>
                  <strong>Kelamin:</strong> {selectedKoi.gender}
                </p>
                <p>
                  <strong>Stok:</strong> {selectedKoi.stock_qty} ekor
                </p>
                {selectedKoi.breeder && (
                  <p>
                    <strong>Breeder:</strong> {selectedKoi.breeder}
                  </p>
                )}
                {selectedKoi.certificate_info && (
                  <p>
                    <strong>Sertifikat:</strong> {selectedKoi.certificate_info}
                  </p>
                )}
              </div>

              {selectedKoi.description && (
                <p className="mt-2 text-xs text-[var(--text-muted)] lg:text-sm">
                  {selectedKoi.description}
                </p>
              )}
            </div>

            {/* Lazy-Load Video Preview: Hanya muat saat diklik */}
            {selectedKoi.video_url && (
              <div className="rounded-[14px] border border-[var(--border)] bg-[var(--white)] p-3">
                {!videoActivated ? (
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[var(--blue-navy-text)]">
                        Video {detectVideoPlatformLabel(selectedKoi.video_url)} Tersedia
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Hemat kuota: video baru dimuat saat tombol diklik.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVideoActivated(true)}
                      className="pond-btn-secondary min-h-11 shrink-0 px-3.5 py-2 text-xs"
                    >
                      Putar Video
                    </button>
                  </div>
                ) : youtubeEmbed ? (
                  <div className="aspect-video w-full overflow-hidden rounded-[12px] bg-[var(--blue-deep)]">
                    <iframe
                      src={youtubeEmbed}
                      title={`Video ${selectedKoi.name}`}
                      className="h-full w-full border-0"
                      allow="autoplay; encrypted-media; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  </div>
                ) : (
                  <a
                    href={selectedKoi.video_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pond-btn-secondary flex w-full items-center justify-center px-4 py-2.5 text-sm"
                  >
                    Buka Video di {detectVideoPlatformLabel(selectedKoi.video_url)} &rarr;
                  </a>
                )}
              </div>
            )}

            {/* Tombol WhatsApp Besar (min 48px) */}
            {(() => {
              const priceText = formatRupiah(selectedKoi.promo_price || selectedKoi.sell_price)
              const waUrl = buildWhatsappOrderUrl({
                phone: selectedKoi.store.store_whatsapp,
                koiName: selectedKoi.name,
                sizeCm: selectedKoi.size_cm,
                priceText,
                publicId: selectedKoi.public_id,
              })
              return waUrl ? (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pond-btn-primary flex min-h-12 w-full items-center justify-center px-5 py-3 text-base"
                >
                  Pesan via WhatsApp ({selectedKoi.store.store_whatsapp})
                </a>
              ) : (
                <div className="rounded-[12px] bg-[var(--blue-water-bg-2)] p-3 text-center text-xs font-semibold text-[var(--text-muted)]">
                  Nomor WhatsApp farm belum diisi oleh penjual.
                </div>
              )
            })()}
          </div>
        )}
      </BottomSheetModal>
    </div>
  )
}
