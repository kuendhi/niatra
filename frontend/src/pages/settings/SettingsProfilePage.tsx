import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { getOutletAddonStore } from '../../services/addonStoreService'
import {
  getTenantAiConfig,
  saveTenantAiConfig,
  type TenantAiConfigDto,
} from '../../services/aiRecapService'
import { useAuth } from '../../stores/authStore'
import type { ActivePaymentGatewaySummary, ProfileSettings } from '../../types/niatra'
import { MARKETPLACE_ADDON_CODE, matchesAddonCode, useAccess } from '../../utils/access'
import { readClipboardTextForPaste } from '../../utils/androidBridge'
import { resolveMediaUrl } from '../../utils/media'
import { uploadQrisImageWithMitigation } from '../../utils/qrisUpload'
import { WetSignaturePadCard } from '../../components/WetSignaturePadCard'
import { SignatureQrSettingsCard } from '../../components/SignatureQrSettingsCard'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'

const MARKETPLACE_PUBLIC_URL = 'https://nuhago.id/niatra/marketplace'

export function SettingsProfilePage() {
  const { user, refreshUser } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const aiAddonActive = hasAddon('ai_assistant')
  const marketplaceAddonActive = hasAddon(MARKETPLACE_ADDON_CODE)
  const canViewSettings = canAccess('settings', 'view')
  const isOwner = user?.role === 'owner'

  const canEditQris =
    isOwner || user?.role === 'branch_admin' || canAccess('settings', 'create_edit')

  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [qrisImageUrl, setQrisImageUrl] = useState<string | null>(null)
  const [ownerSignatureUrl, setOwnerSignatureUrl] = useState<string | null>(null)
  const [ownerSignerName, setOwnerSignerName] = useState<string | null>(null)
  const [sigRefreshKey, setSigRefreshKey] = useState(0)
  const [bankName, setBankName] = useState('')
  const [bankAccountNumber, setBankAccountNumber] = useState('')
  const [bankAccountHolder, setBankAccountHolder] = useState('')
  const [activeGateways, setActiveGateways] = useState<ActivePaymentGatewaySummary[]>([])
  const [name, setName] = useState('')
  const [storeCity, setStoreCity] = useState('')
  const [storeWhatsapp, setStoreWhatsapp] = useState('')
  const [farmAddress, setFarmAddress] = useState('')
  const [isPublicMarketplace, setIsPublicMarketplace] = useState(false)
  const [biometricLoginEnabled, setBiometricLoginEnabled] = useState(false)
  const [storeSlug, setStoreSlug] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [uploadingQris, setUploadingQris] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)

  const [aiConfig, setAiConfig] = useState<TenantAiConfigDto | null>(null)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [aiProvider, setAiProvider] = useState('gemini')
  const [aiModel, setAiModel] = useState('')
  const [aiApiKey, setAiApiKey] = useState('')
  const [savingAi, setSavingAi] = useState(false)
  const [aiOrderPending, setAiOrderPending] = useState(false)
  const [marketplaceOrderPending, setMarketplaceOrderPending] = useState(false)
  const [aiFeedback, setAiFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [aiKeyPasteNote, setAiKeyPasteNote] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const aiKeyInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!canViewSettings) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    void Promise.all([
      apiRequest<ProfileSettings>('/v1/settings/profile'),
      getTenantAiConfig().catch(() => null),
      isOwner ? getOutletAddonStore().catch(() => null) : Promise.resolve(null),
    ])
      .then(([res, aiRes, storeRes]) => {
        if (!active) return
        setLogoUrl(res.logo_url)
        setQrisImageUrl(res.qris_image_url ?? null)
        setOwnerSignatureUrl(res.owner_signature_url ?? null)
        setOwnerSignerName(res.owner_signer_name ?? null)
        setBankName(res.bank_name || '')
        setBankAccountNumber(res.bank_account_number || '')
        setBankAccountHolder(res.bank_account_holder || '')
        setActiveGateways(res.active_payment_gateways || [])
        setName(res.name || '')
        setStoreCity(res.store_city || '')
        setStoreWhatsapp(res.store_whatsapp || '')
        setFarmAddress(res.farm_address || '')
        setIsPublicMarketplace(res.is_public_marketplace)
        setBiometricLoginEnabled(Boolean(res.biometric_login_enabled))
        setStoreSlug(res.store_slug || '')
        if (aiRes) {
          setAiConfig(aiRes)
          setAiEnabled(aiRes.ai_api_enabled)
          setAiProvider(aiRes.ai_provider || 'gemini')
          setAiModel(aiRes.ai_model || '')
        }
        const pendingAi = Boolean(
          storeRes?.recent_orders?.some(
            (ord) =>
              matchesAddonCode(ord.runtime_addon_code || ord.addon_code, 'ai_assistant') &&
              ['pending', 'waiting_verification', 'paid'].includes(ord.payment_status),
          ),
        )
        setAiOrderPending(pendingAi)
        const pendingMkt = Boolean(
          storeRes?.recent_orders?.some(
            (ord) =>
              matchesAddonCode(ord.runtime_addon_code || ord.addon_code, MARKETPLACE_ADDON_CODE) &&
              ['pending', 'waiting_verification', 'paid'].includes(ord.payment_status),
          ),
        )
        setMarketplaceOrderPending(pendingMkt)
      })
      .catch((err) => {
        if (!active) return
        setFeedback({
          type: 'err',
          text: err instanceof ApiError ? err.message : 'Gagal memuat profil farm.',
        })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [canViewSettings, isOwner])

  async function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !isOwner || uploadingLogo) return

    setUploadingLogo(true)
    setFeedback({ type: 'ok', text: 'Mengompresi dan menyimpan logo farm ke WebP...' })
    try {
      const formData = new FormData()
      formData.append('file', file)
      const updated = await apiRequest<ProfileSettings>('/v1/settings/logo', {
        method: 'POST',
        body: formData,
      })
      const bustedUrl = updated.logo_url
        ? `${updated.logo_url}${updated.logo_url.includes('?') ? '&' : '?'}t=${Date.now()}`
        : null
      setLogoUrl(bustedUrl)
      await refreshUser()
      setFeedback({ type: 'ok', text: 'Logo Farm berhasil diperbarui ke format WebP.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengunggah logo farm.',
      })
    } finally {
      setUploadingLogo(false)
    }
  }

  async function handleQrisChange(event: ChangeEvent<HTMLInputElement>) {
    const inputEl = event.currentTarget
    const file = inputEl.files?.[0]
    if (!file || !canEditQris || uploadingQris) {
      inputEl.value = ''
      return
    }

    setUploadingQris(true)
    setFeedback({ type: 'ok', text: 'Menyiapkan dan menyimpan gambar QRIS outlet ke WebP...' })
    try {
      const updated = await uploadQrisImageWithMitigation(file)
      setQrisImageUrl(updated.qris_image_url)
      await refreshUser()
      setFeedback({
        type: 'ok',
        text: 'Gambar QRIS outlet berhasil disimpan dan otomatis muncul di semua pembayaran.',
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Gagal mengunggah gambar QRIS outlet. Pastikan file gambar valid lalu coba lagi.',
      })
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
    setFeedback(null)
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
          biometric_login_enabled: biometricLoginEnabled,
          store_slug: marketplaceAddonActive ? storeSlug.trim() || null : undefined,
        }),
      })
      setLogoUrl(updated.logo_url)
      setQrisImageUrl(updated.qris_image_url ?? qrisImageUrl)
      setBankName(updated.bank_name || '')
      setBankAccountNumber(updated.bank_account_number || '')
      setBankAccountHolder(updated.bank_account_holder || '')
      setActiveGateways(updated.active_payment_gateways || activeGateways)
      setStoreSlug(updated.store_slug || '')
      setOwnerSignatureUrl(updated.owner_signature_url ?? ownerSignatureUrl)
      setOwnerSignerName(updated.owner_signer_name ?? ownerSignerName)
      await refreshUser()
      setFeedback({
        type: 'ok',
        text: 'Profil Farm, Rekening Transfer & pengaturan berhasil disimpan.',
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan profil farm.',
      })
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
      setFeedback({ type: 'err', text: `Salin manual link: ${MARKETPLACE_PUBLIC_URL}` })
    }
  }

  const logoSrc = resolveMediaUrl(logoUrl)
  const qrisSrc = resolveMediaUrl(qrisImageUrl)
  const modeCfg = getBusinessModeConfig(user?.tenant?.business_mode)
  const modeLabels = modeCfg.menuLabels

  return (
    <AppShell title={modeLabels.profileMenu} subtitle={`Logo, Identitas & Mode ${modeCfg.label}`}>
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Profil Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka Pengaturan Usaha."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title={`${modeLabels.profileMenu} (${modeCfg.label})`}
            subtitle="Logo WebP, kontak WhatsApp, alamat, serta saklar Lapis 1 Marketplace Publik."
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="detail" label="Menyiapkan profil farm & logo..." />
              <CardLoadingSkeleton variant="detail" label="Menyiapkan pengaturan AI & marketplace..." />
            </div>
          ) : (
            <>
              <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-[8px] lg:gap-4">
              {!isOwner && (
                <div className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-2.5 lg:p-3">
                  <p className="pond-body font-semibold text-[var(--blue-deep)]">
                    Mode Baca Saja: Hanya Pemilik (Owner) yang dapat mengubah Profil Farm &amp; Logo.
                  </p>
                </div>
              )}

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
                      Rasio 1:1 otomatis dikompresi WebP (&lt;150 KB), tampil di header &amp; struk.
                    </p>
                    {isOwner && (
                      <label className="anim-bounce-btn mt-2 inline-flex min-h-[36px] cursor-pointer items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]">
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handleLogoChange(e)}
                          disabled={uploadingLogo}
                          className="hidden"
                        />
                        {uploadingLogo
                          ? 'Mengunggah...'
                          : logoSrc
                            ? 'Ganti Logo Farm'
                            : '+ Upload Logo'}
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
                      className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[13.5px] font-medium text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)] disabled:opacity-65"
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

              {/* Pengaturan QRIS & Rekening Transfer Utama Outlet/Vendor */}
              <section
                data-testid="settings-qris-bank-card"
                className="pond-card border-[var(--blue-pond)]/30 p-3 lg:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                      Pembayaran Otomatis
                    </span>
                    <h2 className="pond-h2 mt-1 text-[var(--blue-navy-text)]">
                      QRIS Statis &amp; Rekening Transfer Outlet
                    </h2>
                    <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                      Foto QRIS dan info rekening ini otomatis muncul di Kasir POS, Wizard Penjualan, Kuitansi, Piutang, dan siap dikirim ke WhatsApp pembeli.
                    </p>
                  </div>
                  <Link
                    to="/app/settings/payment-methods"
                    className="inline-flex min-h-[38px] items-center rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2.5 text-[11.5px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                  >
                    Kelola Banyak Rekening &rarr;
                  </Link>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
                  <div className="flex items-center gap-3 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3 lg:col-span-5">
                    <div className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[var(--border)] bg-white">
                      {qrisSrc ? (
                        <img
                          src={qrisSrc}
                          alt="QRIS Outlet"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="pond-meta px-1 text-center font-bold text-[var(--text-muted)]">
                          QRIS
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                        Gambar QRIS Outlet
                      </p>
                      <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                        Otomatis dikompresi WebP &amp; langsung tampil saat metode QRIS dipilih.
                      </p>
                      {canEditQris && (
                        <label className="anim-bounce-btn mt-2 inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] border border-[#0A6EBD]/35 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#E6F4FB]">
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/*"
                            onChange={(e) => void handleQrisChange(e)}
                            disabled={uploadingQris}
                            data-testid="settings-qris-file-input"
                            className="hidden"
                          />
                          {uploadingQris
                            ? 'Mengunggah QRIS...'
                            : qrisSrc
                              ? 'Ganti Gambar QRIS'
                              : '+ Upload Gambar QRIS'}
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:col-span-7">
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                        Nama Bank
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        disabled={!isOwner}
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        data-testid="settings-bank-name-input"
                        placeholder="BCA / BRI / Mandiri"
                        className="pond-input min-h-[44px] w-full px-3 text-[13.5px] font-medium disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                        Nomor Rekening
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        disabled={!isOwner}
                        value={bankAccountNumber}
                        onChange={(e) => setBankAccountNumber(e.target.value)}
                        data-testid="settings-bank-number-input"
                        placeholder="1234567890"
                        className="pond-input min-h-[44px] w-full px-3 font-mono text-[13.5px] font-bold disabled:opacity-65"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                        Nama Pemilik Rekening (a.n.)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        disabled={!isOwner}
                        value={bankAccountHolder}
                        onChange={(e) => setBankAccountHolder(e.target.value)}
                        data-testid="settings-bank-holder-input"
                        placeholder="a.n. Nama Pemilik"
                        className="pond-input min-h-[44px] w-full px-3 text-[13.5px] font-medium disabled:opacity-65"
                      />
                    </div>
                  </div>
                </div>

                {/* Status Sinkronisasi Payment Gateway Existing */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12px] font-bold text-[#063A5E]">
                      Payment Gateway Online:{' '}
                      <span className="text-[#0A6EBD]">
                        {activeGateways.length > 0
                          ? activeGateways
                              .map(
                                (gw) =>
                                  `${gw.display_name} (${gw.environment === 'production' ? 'Live' : 'Sandbox'}${gw.is_primary ? ', Utama' : ''})`,
                              )
                              .join(' • ')
                          : 'Belum ada yang diaktifkan'}
                      </span>
                    </p>
                    <p className="pond-meta text-[#5B7A8C]">
                      Gateway yang diaktifkan otomatis tersinkron ke alur pembayaran &amp; ringkasan WhatsApp tagihan.
                    </p>
                  </div>
                  {isOwner && (
                    <Link
                      to="/app/settings/integrations/payment"
                      className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                    >
                      Atur Payment Gateway &rarr;
                    </Link>
                  )}
                </div>
              </section>

              <section className="pond-card border-[var(--blue-pond)]/25 p-3 lg:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                        Privasi Lapis 1
                      </span>
                      {!marketplaceAddonActive && (
                        <span className="pond-chip pond-meta border border-[#2EC5E6]/70 bg-[#EFF8FD] px-2 py-0.5 font-extrabold text-[#063A5E]">
                          {marketplaceOrderPending ? 'Menunggu ACC' : 'Perlu Add-On'}
                        </span>
                      )}
                    </div>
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
                    data-testid="settings-profile-marketplace-switch"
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
                        marketplaceAddonActive && isPublicMarketplace
                          ? 'translate-x-[26px]'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {!marketplaceAddonActive && (
                  <div
                    data-testid="settings-profile-marketplace-locked-banner"
                    className="mt-3 flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3.5 py-2.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <p className="text-[12px] font-semibold leading-relaxed text-[#355E78]">
                      {marketplaceOrderPending
                        ? 'Pesanan Add-On Toko Online (Marketplace) masih menunggu verifikasi & ACC Super Admin. Pengaturan marketplace akan terbuka otomatis setelah aktif.'
                        : 'Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.'}
                    </p>
                    {isOwner && (
                      <Link
                        to="/app/settings/addons"
                        data-testid="settings-profile-marketplace-goto-addons-btn"
                        className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-3.5 text-[12px] font-extrabold"
                      >
                        {marketplaceOrderPending ? 'Cek Status Add-On' : 'Buka Toko Add-On'}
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
                      onChange={(e) =>
                        setStoreSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                      }
                      placeholder={
                        marketplaceAddonActive
                          ? 'farm-koi-blitar'
                          : 'Terkunci — butuh Add-On Toko Online'
                      }
                      className="pond-input w-full px-3 text-[13.5px] font-medium disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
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
                        onClick={() => void handleCopyMarketplaceUrl()}
                        className="anim-bounce-btn h-[40px] shrink-0 rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80"
                      >
                        {copiedLink ? 'Tersalin' : 'Salin'}
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{storeSlug ? `Slug aktif: @${storeSlug}` : 'Slug otomatis saat disimpan'}</span>
                      <Link to="/marketplace" className="font-bold text-[var(--blue-pond)] hover:underline">
                        Buka Marketplace &rarr;
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Status Sinkronisasi Payment Gateway Existing */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12px] font-bold text-[#063A5E]">
                      Payment Gateway Online:{' '}
                      <span className="text-[#0A6EBD]">
                        {activeGateways.length > 0
                          ? activeGateways
                              .map(
                                (gw) =>
                                  `${gw.display_name} (${gw.environment === 'production' ? 'Live' : 'Sandbox'}${gw.is_primary ? ', Utama' : ''})`,
                              )
                              .join(' • ')
                          : 'Belum ada yang diaktifkan'}
                      </span>
                    </p>
                    <p className="pond-meta text-[#5B7A8C]">
                      Gateway yang diaktifkan otomatis tersinkron ke alur pembayaran &amp; ringkasan WhatsApp tagihan.
                    </p>
                  </div>
                  {isOwner && (
                    <Link
                      to="/app/settings/integrations/payment"
                      className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                    >
                      Atur Payment Gateway &rarr;
                    </Link>
                  )}
                </div>
              </section>

              {/* Pengaturan Login Sidik Jari Android (Per Owner / Vendor) */}
              <section
                data-testid="settings-biometric-vendor-card"
                className="pond-card border-[var(--blue-pond)]/25 p-3 lg:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                      Keamanan Aplikasi Android
                    </span>
                    <h2 className="pond-h2 mt-1 text-[var(--blue-navy-text)]">
                      Izinkan Login Sidik Jari (Biometrik)
                    </h2>
                    <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                      Jika aktif (ON), Owner dan staf pada farm ini bisa masuk di Aplikasi Android Niatra memakai sidik jari selain PIN 6 angka. Pengaturan khusus per outlet juga bisa diatur di menu Cabang &amp; Kolam.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={biometricLoginEnabled}
                    aria-label="Saklar Login Sidik Jari Vendor"
                    data-testid="settings-biometric-vendor-switch"
                    disabled={!isOwner}
                    onClick={() => setBiometricLoginEnabled((prev) => !prev)}
                    className={`relative mt-1 inline-flex h-[32px] w-[58px] shrink-0 items-center rounded-full border p-0.5 transition disabled:opacity-60 ${
                      biometricLoginEnabled
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)]'
                        : 'border-[var(--border)] bg-[var(--blue-water-bg)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                        biometricLoginEnabled ? 'translate-x-[26px]' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </section>

              {isOwner && (
                <button
                  type="submit"
                  disabled={saving}
                  className="pond-btn-primary w-full min-h-[44px] px-4 text-[14px] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan Profil...' : 'Simpan Profil'}
                </button>
              )}
            </form>

            {/* Tanda Tangan Basah Owner / Outlet (Fallback Otomatis ke QR Dokumen Resmi) */}
            <div id="niatra-owner-signature-section">
              <WetSignaturePadCard
                dataTestId="owner-wet-signature-card"
                title="Tanda Tangan Basah Pemilik (Owner / Outlet)"
                subtitle="Otomatis dikonversi menjadi kode QR terenkripsi pada kuitansi & PDF A4 bila petugas belum punya tanda tangan sendiri."
                signatureUrl={ownerSignatureUrl}
                signerName={ownerSignerName || name || user?.full_name || 'Pemilik / Owner'}
                signerRoleLabel="Pemilik / Owner"
                canEdit={isOwner}
                onSaveDrawn={async (dataUrl) => {
                  const updated = await apiRequest<ProfileSettings>('/v1/settings/signature/draw', {
                    method: 'POST',
                    body: JSON.stringify({ image_data_url: dataUrl }),
                  })
                  setOwnerSignatureUrl(updated.owner_signature_url ?? null)
                  setOwnerSignerName(updated.owner_signer_name ?? null)
                  setSigRefreshKey((k) => k + 1)
                  await refreshUser()
                }}
                onUploadFile={async (file) => {
                  const formData = new FormData()
                  formData.append('file', file)
                  const updated = await apiRequest<ProfileSettings>('/v1/settings/signature', {
                    method: 'POST',
                    body: formData,
                  })
                  setOwnerSignatureUrl(updated.owner_signature_url ?? null)
                  setOwnerSignerName(updated.owner_signer_name ?? null)
                  setSigRefreshKey((k) => k + 1)
                  await refreshUser()
                }}
                onDelete={async () => {
                  const updated = await apiRequest<ProfileSettings>('/v1/settings/signature', {
                    method: 'DELETE',
                  })
                  setOwnerSignatureUrl(updated.owner_signature_url ?? null)
                  setOwnerSignerName(updated.owner_signer_name ?? null)
                  setSigRefreshKey((k) => k + 1)
                  await refreshUser()
                }}
              />
            </div>

            <SignatureQrSettingsCard
              refreshTrigger={sigRefreshKey}
              showTeamLink={isOwner}
              onSelectOwnerScroll={() => {
                document
                  .getElementById('niatra-owner-signature-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            />

            {/* Pengaturan API AI Vendor untuk Rekapitulasi Harian */}
            <section
              data-testid="settings-ai-config-card"
              className="pond-card anim-panel-enter flex flex-col gap-3 border border-[#0A6EBD]/30 bg-white p-3 lg:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
                      Pengaturan API AI (Rekap Harian)
                    </h2>
                    <span
                      data-testid="settings-ai-status-badge"
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                        !aiAddonActive
                          ? 'bg-[#EFF8FD] text-[#063A5E] border border-[#2EC5E6]/70'
                          : aiConfig?.is_connected
                            ? 'bg-[#0A6EBD] text-white'
                            : 'bg-[#FEF3C7] text-[#B45309]'
                      }`}
                    >
                      {!aiAddonActive
                        ? aiOrderPending
                          ? 'Menunggu ACC'
                          : 'Perlu Add-On'
                        : aiConfig?.is_connected
                          ? 'Terkoneksi'
                          : 'Belum Terkoneksi'}
                    </span>
                  </div>
                  <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                    API Key disimpan aman &amp; terisolasi khusus farm Anda (maksimal 3x rekap/hari).
                  </p>
                </div>
                {aiAddonActive ? (
                  <Link
                    to="/app/ai-recaps"
                    className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3 text-[11.5px] font-bold text-[#0A6EBD]"
                  >
                    Buka Log Rekap AI &rarr;
                  </Link>
                ) : isOwner ? (
                  <Link
                    to="/app/settings/addons"
                    data-testid="settings-profile-goto-addons-btn"
                    className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center px-3.5 text-[12px] font-extrabold"
                  >
                    {aiOrderPending ? 'Cek Status Add-On' : 'Pesan & Aktifkan Add-On'}
                  </Link>
                ) : null}
              </div>

              {!aiAddonActive && (
                <div
                  data-testid="settings-profile-ai-locked-banner"
                  className="rounded-[12px] border border-[#2EC5E6]/70 bg-[#EFF8FD] px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-[#063A5E]"
                >
                  {aiOrderPending
                    ? 'Pesanan Add-On Asisten AI Anda masih menunggu persetujuan Super Admin. Pengisian dan penyimpanan API Key akan terbuka otomatis setelah add-on aktif.'
                    : 'Input API belum bisa dilakukan karena add-on Asisten AI belum dipesan atau aktif untuk usaha Anda. Silakan pesan dan aktifkan add-on terlebih dahulu di menu Add-On.'}
                </div>
              )}

              {aiFeedback && (
                <div
                  className={`rounded-[10px] border px-3 py-2 text-[12px] font-semibold ${
                    aiFeedback.type === 'ok'
                      ? 'border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#063A5E]'
                      : 'border-[#DC2626]/35 bg-[#FEE2E2] text-[#DC2626]'
                  }`}
                >
                  {aiFeedback.text}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2.5">
                <div>
                  <p className="text-[12.5px] font-bold text-[#063A5E]">Aktifkan Rekapitulasi AI</p>
                  <p className="text-[11px] text-[#5B7A8C]">
                    Hidupkan agar tombol Buat Rekap AI aktif di Dashboard Owner.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  disabled={!isOwner || !aiAddonActive}
                  onChange={(e) => setAiEnabled(e.target.checked)}
                  data-testid="settings-ai-enabled-toggle"
                  className="h-5 w-5 accent-[#0A6EBD] disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[#063A5E]">
                    Provider AI
                  </label>
                  <select
                    value={aiProvider}
                    disabled={!isOwner || !aiAddonActive}
                    onChange={(e) => setAiProvider(e.target.value)}
                    data-testid="settings-ai-provider-select"
                    className="pond-input w-full disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI (ChatGPT)</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="groq">Groq</option>
                    <option value="deepseek">DeepSeek</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="custom_compatible">Custom Compatible (OpenAI)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[#063A5E]">
                    Model (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    disabled={!isOwner || !aiAddonActive}
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    placeholder={
                      aiAddonActive
                        ? 'Contoh: gemini-3.5-flash-lite / gpt-4o-mini'
                        : 'Terkunci sebelum add-on AI aktif'
                    }
                    data-testid="settings-ai-model-input"
                    className="pond-input w-full disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12px] font-bold text-[#063A5E]">
                    API Key Vendor{' '}
                    {aiConfig?.has_api_key && aiConfig.api_key_masked && (
                      <span className="ml-1 font-semibold text-[#0A6EBD]">
                        (Tersimpan: {aiConfig.api_key_masked})
                      </span>
                    )}
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <input
                      ref={aiKeyInputRef}
                      type="password"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      data-allow-paste={isOwner && aiAddonActive ? 'true' : undefined}
                      disabled={!isOwner || !aiAddonActive}
                      value={aiApiKey}
                      onChange={(e) => {
                        setAiApiKey(e.target.value)
                        if (aiKeyPasteNote) setAiKeyPasteNote(null)
                      }}
                      placeholder={
                        !aiAddonActive
                          ? 'Terkunci — pesan & aktifkan Add-On Asisten AI dahulu'
                          : aiConfig?.has_api_key
                            ? 'Biarkan kosong bila tidak ingin mengganti API Key tersimpan'
                            : 'Tempel API Key dari penyedia AI Anda'
                      }
                      data-testid="settings-ai-key-input"
                      className="pond-input min-h-[44px] min-w-0 flex-1 select-text px-3 disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
                    />
                    {isOwner && (
                      <button
                        type="button"
                        disabled={!aiAddonActive}
                        data-testid="settings-ai-key-paste-btn"
                        onClick={async () => {
                          if (!aiAddonActive) return
                          setAiKeyPasteNote(null)
                          const res = await readClipboardTextForPaste()
                          if (res.ok && res.text) {
                            setAiApiKey(res.text.trim())
                            setAiKeyPasteNote({ type: 'ok', text: 'Kunci API sudah ditempel.' })
                            return
                          }
                          aiKeyInputRef.current?.focus()
                          if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                            window.requestAnimationFrame(() => aiKeyInputRef.current?.focus())
                          }
                          setAiKeyPasteNote({
                            type: 'err',
                            text:
                              res.reason === 'empty'
                                ? 'Belum ada tulisan yang disalin di HP. Salin dulu kunci API, lalu tekan Tempel atau ketuk tahan kotak di atas untuk menempel.'
                                : 'HP menolak tempel otomatis. Tekan ulang tombol Tempel atau ketuk tahan kotak kunci di atas untuk menempel tanpa mengetik satu per satu.',
                          })
                        }}
                        className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Tempel
                      </button>
                    )}
                  </div>
                  {aiKeyPasteNote && (
                    <p
                      role="status"
                      className={`mt-1 text-[11px] font-semibold leading-snug ${
                        aiKeyPasteNote.type === 'ok' ? 'text-[#0A6EBD]' : 'text-[#B45309]'
                      }`}
                    >
                      {aiKeyPasteNote.text}
                    </p>
                  )}
                </div>
              </div>

              {isOwner && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingAi || !aiAddonActive}
                    data-testid="settings-ai-save-btn"
                    onClick={async () => {
                      if (!aiAddonActive) {
                        setAiFeedback({
                          type: 'err',
                          text: aiOrderPending
                            ? 'Pesanan Add-On Asisten AI Anda masih menunggu persetujuan Super Admin.'
                            : 'Input API belum bisa dilakukan karena add-on Asisten AI belum dipesan atau aktif.',
                        })
                        return
                      }
                      if (savingAi) return
                      setSavingAi(true)
                      setAiFeedback(null)
                      try {
                        const updated = await saveTenantAiConfig({
                          ai_api_enabled: aiEnabled,
                          ai_provider: aiProvider,
                          ai_model: aiModel.trim() || null,
                          ai_api_key: aiApiKey.trim() || undefined,
                        })
                        setAiConfig(updated)
                        setAiApiKey('')
                        setAiFeedback({
                          type: 'ok',
                          text: updated.is_connected
                            ? 'Pengaturan API AI tersimpan & status Terkoneksi.'
                            : `Tersimpan (${updated.connection_label}).`,
                        })
                      } catch (err) {
                        setAiFeedback({
                          type: 'err',
                          text:
                            err instanceof ApiError
                              ? err.message
                              : 'Gagal menyimpan konfigurasi API AI.',
                        })
                      } finally {
                        setSavingAi(false)
                      }
                    }}
                    className="pond-btn-primary min-h-[44px] px-4 text-[12.5px] font-extrabold disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {savingAi
                      ? 'Menyimpan...'
                      : aiAddonActive
                        ? 'Simpan Pengaturan AI'
                        : 'Simpan Terkunci (Butuh Add-On)'}
                  </button>
                  <Link
                    to="/app/settings/integrations/ai"
                    className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12px]"
                  >
                    Multi-LLM Lanjutan
                  </Link>
                </div>
              )}
            </section>
          </>
          )}
        </div>
      )}
    </AppShell>
  )
}
