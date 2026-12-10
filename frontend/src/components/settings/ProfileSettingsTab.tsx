import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiRequest } from '../../services/api'
import type { ProfileSettings, TenantAddonsSummary } from '../../types/niatra'
import { MARKETPLACE_ADDON_CODE, useAccess } from '../../utils/access'
import { resolveMediaUrl } from '../../utils/media'
import { uploadQrisImageWithMitigation } from '../../utils/qrisUpload'
import { GpsAddressCaptureButton } from '../GpsAddressCaptureButton'

const MARKETPLACE_PUBLIC_URL = 'https://nuhago.id/niatra/marketplace'

interface ProfileSettingsTabProps {
  profile: ProfileSettings | null
  isOwner: boolean
  onProfileUpdated: (next: ProfileSettings) => void
  onFeedback: (type: 'ok' | 'err', text: string) => void
  onRefreshUser: () => Promise<unknown>
}

export function ProfileSettingsTab({
  profile,
  isOwner,
  onProfileUpdated,
  onFeedback,
  onRefreshUser,
}: ProfileSettingsTabProps) {
  const { hasAddon } = useAccess()
  const marketplaceAddonActive = hasAddon(MARKETPLACE_ADDON_CODE)
  const [name, setName] = useState('')
  const [storeCity, setStoreCity] = useState('')
  const [storeWhatsapp, setStoreWhatsapp] = useState('')
  const [farmAddress, setFarmAddress] = useState('')
  const [bankName, setBankName] = useState('')
  const [bankAccountNumber, setBankAccountNumber] = useState('')
  const [bankAccountHolder, setBankAccountHolder] = useState('')
  const [qrisImageUrl, setQrisImageUrl] = useState<string | null>(null)
  const [isPublicMarketplace, setIsPublicMarketplace] = useState(false)
  const [storeSlug, setStoreSlug] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [uploadingQris, setUploadingQris] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [addonsSummary, setAddonsSummary] = useState<TenantAddonsSummary | null>(null)

  useEffect(() => {
    if (!isOwner) return
    let active = true
    void apiRequest<TenantAddonsSummary>('/v1/settings/addons')
      .then((res) => {
        if (active) setAddonsSummary(res)
      })
      .catch(() => {
        // Abaikan bila belum dimuat
      })
    return () => {
      active = false
    }
  }, [isOwner])

  useEffect(() => {
    if (!profile) return
    setName(profile.name || '')
    setStoreCity(profile.store_city || '')
    setStoreWhatsapp(profile.store_whatsapp || '')
    setFarmAddress(profile.farm_address || '')
    setBankName(profile.bank_name || '')
    setBankAccountNumber(profile.bank_account_number || '')
    setBankAccountHolder(profile.bank_account_holder || '')
    setQrisImageUrl(profile.qris_image_url ?? null)
    setIsPublicMarketplace(profile.is_public_marketplace)
    setStoreSlug(profile.store_slug || '')
  }, [profile])

  async function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !isOwner || uploadingLogo) return

    setUploadingLogo(true)
    onFeedback('ok', 'Mengompresi dan menyimpan logo farm ke WebP...')
    try {
      const formData = new FormData()
      formData.append('file', file)
      const updated = await apiRequest<ProfileSettings>('/v1/settings/logo', {
        method: 'POST',
        body: formData,
      })
      const cacheBusted = updated.logo_url
        ? {
            ...updated,
            logo_url: `${updated.logo_url}${updated.logo_url.includes('?') ? '&' : '?'}t=${Date.now()}`,
          }
        : updated
      onProfileUpdated(cacheBusted)
      await onRefreshUser()
      onFeedback('ok', 'Logo Farm berhasil diperbarui ke format WebP.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal mengunggah logo farm.',
      )
    } finally {
      setUploadingLogo(false)
    }
  }

  async function handleQrisChange(event: ChangeEvent<HTMLInputElement>) {
    const inputEl = event.currentTarget
    const file = inputEl.files?.[0]
    if (!file || !isOwner || uploadingQris) {
      inputEl.value = ''
      return
    }

    setUploadingQris(true)
    onFeedback('ok', 'Menyiapkan dan menyimpan gambar QRIS outlet ke WebP...')
    try {
      const updated = await uploadQrisImageWithMitigation(file)
      setQrisImageUrl(updated.qris_image_url)
      if (profile) {
        onProfileUpdated({
          ...profile,
          qris_image_url: updated.qris_image_url,
          qris_image_path: updated.qris_image_path,
        })
      }
      await onRefreshUser()
      onFeedback('ok', 'Gambar QRIS outlet berhasil diperbarui.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal mengunggah gambar QRIS.',
      )
    } finally {
      try {
        inputEl.value = ''
      } catch {
        // Abaikan bila WebView sudah me-reset input
      }
      setUploadingQris(false)
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || saving) return
    setSaving(true)
    try {
      const updated = await apiRequest<ProfileSettings>('/v1/settings/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: name.trim(),
          store_city: storeCity.trim() || null,
          store_whatsapp: storeWhatsapp.trim() || null,
          farm_address: farmAddress.trim() || null,
          bank_name: bankName.trim() || null,
          bank_account_number: bankAccountNumber.trim() || null,
          bank_account_holder: bankAccountHolder.trim() || null,
          is_public_marketplace: marketplaceAddonActive ? isPublicMarketplace : false,
          store_slug: marketplaceAddonActive ? storeSlug.trim() || null : undefined,
        }),
      })
      onProfileUpdated(updated)
      await onRefreshUser()
      onFeedback('ok', 'Profil Farm, Rekening Transfer & pengaturan berhasil disimpan.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan profil farm.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleCopyMarketplaceUrl() {
    try {
      await navigator.clipboard.writeText(MARKETPLACE_PUBLIC_URL)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
    } catch {
      onFeedback('err', 'Salin manual link: ' + MARKETPLACE_PUBLIC_URL)
    }
  }

  const logoSrc = resolveMediaUrl(profile?.logo_url)
  const qrisSrc = resolveMediaUrl(qrisImageUrl ?? profile?.qris_image_url)

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-[8px] lg:gap-4">
      {!isOwner && (
        <div className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-2.5 lg:p-3">
          <p className="pond-body font-semibold text-[var(--blue-deep)]">
            Mode Baca Saja: Hanya Pemilik (Owner) yang dapat mengubah Profil Farm &amp; Logo.
          </p>
        </div>
      )}

      {/* Logo & Identitas Farm */}
      <section className="pond-card p-3 lg:p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-[68px] w-[68px] shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg)] lg:h-[84px] lg:w-[84px]">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Logo Farm"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="pond-meta px-1 text-center font-bold text-[var(--text-muted)]">
                Logo 1:1
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Logo Farm / Usaha</h2>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              Rasio 1:1 otomatis dikompresi WebP (&lt;150 KB), tampil di struk kasir.
            </p>
            {isOwner && (
              <label className="mt-2 inline-flex min-h-[34px] cursor-pointer items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12px] font-bold text-[var(--blue-pond)] transition hover:bg-[var(--aqua-soft)]">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleLogoChange}
                  disabled={uploadingLogo}
                  className="hidden"
                />
                {uploadingLogo ? 'Mengunggah...' : logoSrc ? 'Ganti Logo Farm' : '+ Upload Logo'}
              </label>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 lg:mt-4 lg:grid-cols-2 lg:gap-3">
          <div>
            <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Nama Farm / Usaha
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={150}
              disabled={!isOwner}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Farm Koi Nusantara"
              className="pond-input w-full px-3 text-[13.5px] font-medium disabled:opacity-65"
            />
          </div>

          <div className="grid grid-cols-2 gap-[6px]">
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Kota
              </label>
              <input
                type="text"
                maxLength={100}
                disabled={!isOwner}
                value={storeCity}
                onChange={(e) => setStoreCity(e.target.value)}
                placeholder="Blitar"
                className="pond-input w-full px-3 text-[13.5px] font-medium disabled:opacity-65"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                No. WhatsApp
              </label>
              <input
                type="text"
                maxLength={30}
                disabled={!isOwner}
                value={storeWhatsapp}
                onChange={(e) => setStoreWhatsapp(e.target.value)}
                placeholder="081234567890"
                className="pond-input w-full px-3 text-[13.5px] font-medium disabled:opacity-65"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <label className="block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Alamat Lengkap Farm
            </label>
            <textarea
              rows={2}
              maxLength={500}
              disabled={!isOwner}
              value={farmAddress}
              onChange={(e) => setFarmAddress(e.target.value.slice(0, 500))}
              placeholder="Jl. Raya Kolam Koi No. 12, Kec. Sanankulon, Blitar"
              className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[13.5px] font-medium text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)] focus:shadow-[var(--shadow-focus)] disabled:opacity-65"
            />
            <GpsAddressCaptureButton
              value={farmAddress}
              disabled={!isOwner}
              onChange={(nextAddr) => setFarmAddress(nextAddr.slice(0, 500))}
              label="Ambil Alamat GPS Farm"
            />
          </div>
        </div>
      </section>

      {/* QRIS & Rekening Transfer Utama */}
      <section className="pond-card border-[var(--blue-pond)]/30 p-3 lg:p-5">
        <h2 className="pond-h2 text-[var(--blue-navy-text)]">QRIS Statis &amp; Rekening Transfer Outlet</h2>
        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
          Otomatis tampil di Kasir POS, Wizard Penjualan, Kuitansi, &amp; Pelunasan dengan tombol kirim WhatsApp.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="flex items-center gap-3 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3 lg:col-span-5">
            <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[var(--border)] bg-white">
              {qrisSrc ? (
                <img src={qrisSrc} alt="QRIS Outlet" className="h-full w-full object-contain" />
              ) : (
                <span className="pond-meta font-bold text-[var(--text-muted)]">QRIS</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold text-[var(--blue-navy-text)]">Gambar QRIS</p>
              {isOwner && (
                <label className="mt-1.5 inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] border border-[#0A6EBD]/35 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD]">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/*"
                    onChange={handleQrisChange}
                    disabled={uploadingQris}
                    className="hidden"
                  />
                  {uploadingQris ? 'Mengunggah...' : qrisSrc ? 'Ganti QRIS' : '+ Upload QRIS'}
                </label>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-7">
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">Nama Bank</label>
              <input
                type="text"
                maxLength={80}
                disabled={!isOwner}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="BCA / BRI / Mandiri"
                className="pond-input min-h-[44px] w-full px-3 text-[13px] disabled:opacity-65"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">Nomor Rekening</label>
              <input
                type="text"
                maxLength={60}
                disabled={!isOwner}
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                placeholder="1234567890"
                className="pond-input min-h-[44px] w-full px-3 font-mono text-[13px] font-bold disabled:opacity-65"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">Atas Nama (a.n.)</label>
              <input
                type="text"
                maxLength={120}
                disabled={!isOwner}
                value={bankAccountHolder}
                onChange={(e) => setBankAccountHolder(e.target.value)}
                placeholder="a.n. Nama Pemilik"
                className="pond-input min-h-[44px] w-full px-3 text-[13px] disabled:opacity-65"
              />
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2">
          <p className="text-[12px] font-bold text-[#063A5E]">
            Payment Gateway Online:{' '}
            <span className="text-[#0A6EBD]">
              {profile?.active_payment_gateways && profile.active_payment_gateways.length > 0
                ? profile.active_payment_gateways
                    .map(
                      (gw) =>
                        `${gw.display_name} (${gw.environment === 'production' ? 'Live' : 'Sandbox'})`,
                    )
                    .join(' • ')
                : 'Belum diaktifkan'}
            </span>
          </p>
          {isOwner && (
            <Link
              to="/app/settings/integrations/payment"
              className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11.5px] font-extrabold text-[#0A6EBD]"
            >
              Atur Payment Gateway &rarr;
            </Link>
          )}
        </div>
      </section>

      {/* Kartu Khusus Saklar Lapis 1 Marketplace */}
      <section className="pond-card border-[var(--blue-pond)]/25 p-3 lg:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
              Privasi Lapis 1
            </span>
            <h2 className="pond-h2 mt-1 text-[var(--blue-navy-text)]">
              Tampilkan Farm di Marketplace Publik
            </h2>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              Jika mati (OFF), seluruh item Anda aman tersimpan privat untuk kasir internal saja.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={marketplaceAddonActive && isPublicMarketplace}
            aria-label="Saklar Lapis 1 Marketplace"
            disabled={!isOwner || !marketplaceAddonActive}
            onClick={() => {
              if (!marketplaceAddonActive) return
              setIsPublicMarketplace((prev) => !prev)
            }}
            className={`relative mt-1 inline-flex h-[32px] w-[58px] shrink-0 items-center rounded-full border p-0.5 transition disabled:cursor-not-allowed disabled:opacity-55 ${
              marketplaceAddonActive && isPublicMarketplace
                ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)]'
                : 'border-[var(--border)] bg-[var(--blue-water-bg)]'
            }`}
          >
            <span
              className={`inline-block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                marketplaceAddonActive && isPublicMarketplace ? 'translate-x-[26px]' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {!marketplaceAddonActive && (
          <div className="mt-3 flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3.5 py-2.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12px] font-semibold text-[#355E78]">
              Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.
            </p>
            {isOwner && (
              <Link
                to="/app/settings/addons"
                className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-3.5 text-[12px] font-extrabold"
              >
                Buka Toko Add-On
              </Link>
            )}
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-2 lg:gap-3">
          <div>
            <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Slug URL Toko
            </label>
            <input
              type="text"
              maxLength={100}
              disabled={!isOwner || !marketplaceAddonActive}
              value={storeSlug}
              onChange={(e) => setStoreSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              placeholder={
                marketplaceAddonActive ? 'farm-koi-blitar' : 'Terkunci — butuh Add-On Toko Online'
              }
              className="pond-input w-full px-3 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:bg-[#F1F6FA]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Pratinjau Link Marketplace Publik
            </label>
            <div className="flex items-center gap-[6px]">
              <div className="flex h-[40px] min-w-0 flex-1 items-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[12px] font-semibold text-[var(--blue-deep)]">
                <span className="truncate">{MARKETPLACE_PUBLIC_URL}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyMarketplaceUrl}
                className="h-[40px] shrink-0 rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80"
              >
                {copiedLink ? 'Tersalin' : 'Salin'}
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>{storeSlug ? `Slug aktif: @${storeSlug}` : 'Slug otomatis saat disimpan'}</span>
              <Link to="/marketplace" className="font-bold text-[var(--blue-pond)] hover:underline">
                Buka Marketplace →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {isOwner && addonsSummary && (
        <section className="pond-card p-3 lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">Paket Utama &amp; Add-On Farm</h2>
              <p className="pond-meta text-[var(--text-muted)]">
                Kuota cabang: {addonsSummary.active_branch_count} / {addonsSummary.effective_max_branches} cabang
              </p>
            </div>
            <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2.5 py-0.5 font-bold text-white">
              Core ERP Aktif
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-2.5">
            {addonsSummary.addons.map((addon) => (
              <div
                key={addon.addon_code}
                className="flex items-start justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5"
              >
                <div className="min-w-0">
                  <p className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">{addon.name}</p>
                  <p className="pond-meta mt-0.5 line-clamp-2 text-[var(--text-muted)]">
                    {addon.description}
                  </p>
                </div>
                <span
                  className={`pond-chip pond-meta shrink-0 px-2 py-0.5 font-bold ${
                    addon.is_effectively_active
                      ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                      : 'bg-white text-[var(--text-muted)] border border-[var(--border)]'
                  }`}
                >
                  {addon.is_effectively_active ? 'Aktif' : 'Belum Aktif'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {isOwner && (
        <button
          type="submit"
          disabled={saving}
          className="pond-btn-primary w-full px-4 text-[14px] disabled:opacity-60"
        >
          {saving ? 'Menyimpan Profil...' : 'Simpan Profil'}
        </button>
      )}
    </form>
  )
}
