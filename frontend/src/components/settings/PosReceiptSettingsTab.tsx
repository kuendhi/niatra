import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../services/api'
import type { PosSettings, ProfileSettings } from '../../types/niatra'
import { resolveMediaUrl, sanitizeUniversalFooterNote } from '../../utils/media'
import { VoiceMicButton } from '../VoiceMicButton'
import { ThermalPrinterTesterCard } from './ThermalPrinterTesterCard'

interface PosReceiptSettingsTabProps {
  posSettings: PosSettings | null
  profile: ProfileSettings | null
  canEdit: boolean
  onPosUpdated: (next: PosSettings) => void
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(value))
}

export function PosReceiptSettingsTab({
  posSettings,
  profile,
  canEdit,
  onPosUpdated,
  onFeedback,
}: PosReceiptSettingsTabProps) {
  const [isPkp, setIsPkp] = useState(false)
  const [npwpNumber, setNpwpNumber] = useState('')
  const [umkmTaxEnabled, setUmkmTaxEnabled] = useState(false)
  const [umkmTaxPercent, setUmkmTaxPercent] = useState('0.50')
  const [taxEnabled, setTaxEnabled] = useState(false)
  const [taxPercent, setTaxPercent] = useState('11.00')
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('58mm')
  const [showLogo, setShowLogo] = useState(true)
  const [showWhatsapp, setShowWhatsapp] = useState(true)
  const [headerNote, setHeaderNote] = useState('')
  const [footerNote, setFooterNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!posSettings) return
    setIsPkp(Boolean(posSettings.is_pkp))
    setNpwpNumber(posSettings.npwp_number || '')
    setUmkmTaxEnabled(Boolean(posSettings.umkm_final_tax_enabled))
    setUmkmTaxPercent(String(posSettings.umkm_final_tax_percent ?? '0.50'))
    setTaxEnabled(posSettings.tax_enabled)
    setTaxPercent(
      Number(posSettings.tax_percent || 0) > 0 ? String(posSettings.tax_percent) : '11.00',
    )
    setPaperSize(posSettings.receipt_paper_size || '58mm')
    setShowLogo(posSettings.receipt_show_logo)
    setShowWhatsapp(posSettings.receipt_show_whatsapp)
    setHeaderNote(posSettings.receipt_header_note || '')
    setFooterNote(
      posSettings.receipt_footer_note
        ? sanitizeUniversalFooterNote(posSettings.receipt_footer_note)
        : '',
    )
  }, [posSettings])

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || saving) return

    const parsedTax = Number(taxPercent || '0')
    const parsedUmkm = Number(umkmTaxPercent || '0.5')
    if (
      Number.isNaN(parsedTax) ||
      parsedTax < 0 ||
      parsedTax > 100 ||
      Number.isNaN(parsedUmkm) ||
      parsedUmkm < 0 ||
      parsedUmkm > 100
    ) {
      onFeedback('err', 'Persentase pajak harus antara 0% sampai 100%.')
      return
    }

    const effectiveTaxOn = isPkp && taxEnabled
    setSaving(true)
    try {
      const updated = await apiRequest<PosSettings>('/v1/settings/pos', {
        method: 'PUT',
        body: JSON.stringify({
          is_pkp: isPkp,
          npwp_number: isPkp ? npwpNumber.trim() || null : null,
          tax_enabled: effectiveTaxOn,
          tax_percent: effectiveTaxOn ? parsedTax.toFixed(2) : '0.00',
          umkm_final_tax_enabled: !isPkp && umkmTaxEnabled,
          umkm_final_tax_percent: parsedUmkm.toFixed(2),
          receipt_paper_size: paperSize,
          receipt_show_logo: showLogo,
          receipt_show_whatsapp: showWhatsapp,
          receipt_header_note: headerNote.trim() || null,
          receipt_footer_note: footerNote.trim() || null,
        }),
      })
      onPosUpdated(updated)
      onFeedback('ok', 'Pengaturan Status Pajak, Kasir, & Struk berhasil disimpan.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan kasir & struk.',
      )
    } finally {
      setSaving(false)
    }
  }

  const sampleSubtotal = 1500000
  const effectiveTaxRate =
    isPkp && taxEnabled ? Math.min(100, Math.max(0, Number(taxPercent || 0))) : 0
  const sampleTaxAmount = (sampleSubtotal * effectiveTaxRate) / 100
  const sampleGrandTotal = sampleSubtotal + sampleTaxAmount
  const logoSrc = resolveMediaUrl(profile?.logo_url)

  return (
    <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-[1fr_320px] lg:items-start lg:gap-4">
      <form onSubmit={handleSave} className="flex flex-col gap-[8px] lg:gap-4">
        {!canEdit && (
          <div className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-2.5 lg:p-3">
            <p className="pond-body font-semibold text-[var(--blue-deep)]">
              Mode Baca Saja: Hanya Pemilik atau Admin Cabang yang dapat mengubah Kasir &amp; Struk.
            </p>
          </div>
        )}

        {/* Status Pajak Usaha (PKP / Non-PKP) & PPN / UMKM */}
        <section className="pond-card p-3 lg:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                  {isPkp ? 'PKP' : 'Non-PKP'}
                </span>
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  Status Pajak Usaha (PKP / Non-PKP)
                </h2>
              </div>
              <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                Aktifkan PKP bila Farm memungut PPN; biarkan Non-PKP untuk rekap PPh Final UMKM.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPkp}
              aria-label="Status PKP Pengusaha Kena Pajak"
              disabled={!canEdit}
              onClick={() => {
                const next = !isPkp
                setIsPkp(next)
                if (!next) {
                  setTaxEnabled(false)
                } else {
                  setTaxEnabled(true)
                }
              }}
              className={`relative mt-0.5 inline-flex h-[32px] w-[58px] shrink-0 items-center rounded-full border p-0.5 transition disabled:opacity-60 ${
                isPkp
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)]'
                  : 'border-[var(--border)] bg-[var(--blue-water-bg)]'
              }`}
            >
              <span
                className={`inline-block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                  isPkp ? 'translate-x-[26px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {isPkp ? (
            <div className="mt-3 space-y-2.5 border-t border-[var(--border-soft)] pt-3">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                  Nomor NPWP Usaha
                </label>
                <input
                  type="text"
                  maxLength={40}
                  disabled={!canEdit}
                  value={npwpNumber}
                  onChange={(e) => setNpwpNumber(e.target.value)}
                  placeholder="01.234.567.8-901.000"
                  className="pond-input w-full px-3 text-[13.5px] font-semibold"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
                <div>
                  <p className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                    Pungut PPN pada Nota Kasir
                  </p>
                  <p className="pond-meta text-[var(--text-muted)]">
                    Tarif PPN otomatis ditambahkan di struk pelanggan.
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={taxEnabled}
                  onChange={(e) => setTaxEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--blue-pond)]"
                />
              </div>

              {taxEnabled && (
                <div className="max-w-[220px]">
                  <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Persentase PPN (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      disabled={!canEdit}
                      value={taxPercent}
                      onChange={(e) => setTaxPercent(e.target.value)}
                      className="pond-input w-full pr-8 pl-3 text-[14px] font-bold"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[13px] font-bold text-[var(--text-muted)]">
                      %
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5 border-t border-[var(--border-soft)] pt-3">
              <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
                <div>
                  <p className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                    Rekap Pajak UMKM Final (PP 55/23)
                  </p>
                  <p className="pond-meta text-[var(--text-muted)]">
                    Tidak memungut PPN di nota pembeli; hanya hitung estimasi rekap omzet internal.
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={umkmTaxEnabled}
                  onChange={(e) => setUmkmTaxEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--blue-pond)]"
                />
              </div>

              {umkmTaxEnabled && (
                <div className="max-w-[220px]">
                  <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Tarif PPh Final UMKM (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="100"
                      disabled={!canEdit}
                      value={umkmTaxPercent}
                      onChange={(e) => setUmkmTaxPercent(e.target.value)}
                      className="pond-input w-full pr-8 pl-3 text-[14px] font-bold"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[13px] font-bold text-[var(--text-muted)]">
                      %
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Preferensi Struk */}
        <section className="pond-card p-3 lg:p-5">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Preferensi Kertas &amp; Struk</h2>
          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
            Sesuaikan dengan printer thermal Bluetooth/USB kasir Anda.
          </p>

          <div className="mt-3">
            <span className="mb-1.5 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Lebar Kertas Thermal
            </span>
            <div className="grid grid-cols-2 gap-[6px]">
              {(['58mm', '80mm'] as const).map((size) => {
                const active = paperSize === size
                return (
                  <button
                    key={size}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setPaperSize(size)}
                    className={`h-[40px] rounded-[12px] border text-[13.5px] font-bold transition ${
                      active
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                        : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                    }`}
                  >
                    Kertas {size}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-[6px]">
            <label className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 py-2">
              <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Tampil Logo
              </span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={showLogo}
                onChange={(e) => setShowLogo(e.target.checked)}
                className="h-4 w-4 accent-[var(--blue-pond)]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 py-2">
              <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                Tampil No. WA
              </span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={showWhatsapp}
                onChange={(e) => setShowWhatsapp(e.target.checked)}
                className="h-4 w-4 accent-[var(--blue-pond)]"
              />
            </label>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="flex flex-col gap-1.5">
              <label className="block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Header / Sapaan Atas Struk
              </label>
              <input
                type="text"
                maxLength={255}
                disabled={!canEdit}
                value={headerNote}
                onChange={(e) => setHeaderNote(e.target.value.slice(0, 255))}
                placeholder="Spesialis Koi Berkualitas & Karantina Terjamin"
                className="pond-input w-full px-3 text-[13.5px]"
              />
              <VoiceMicButton
                value={headerNote}
                disabled={!canEdit}
                onChange={(nextVal) => setHeaderNote(nextVal.slice(0, 255))}
                label="Dikte Header Struk"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Footer / Catatan Bawah Struk
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                disabled={!canEdit}
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value.slice(0, 1000))}
                placeholder="Terima kasih atas kepercayaan Anda."
                className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[13.5px] text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)]"
              />
              <VoiceMicButton
                value={footerNote}
                disabled={!canEdit}
                onChange={(nextVal) => setFooterNote(nextVal.slice(0, 1000))}
                label="Dikte Footer Struk"
              />
            </div>
          </div>
        </section>

        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="pond-btn-primary w-full px-4 text-[14px] disabled:opacity-60"
          >
            {saving ? 'Menyimpan Pengaturan...' : 'Simpan Kasir & Struk'}
          </button>
        )}
      </form>

      {/* Live Mini Receipt Preview + Tester Printer Thermal */}
      <div className="flex flex-col gap-[8px] lg:sticky lg:top-[56px] lg:gap-4">
        <aside className="pond-card p-3 lg:p-4">
          <div className="flex items-center justify-between">
            <h3 className="pond-h2 text-[var(--blue-navy-text)]">Pratinjau Struk ({paperSize})</h3>
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
              Live
            </span>
          </div>

          <div className="mt-2.5 flex justify-center rounded-[14px] bg-[var(--blue-water-bg)] p-3">
            <div
              id="niatra-thermal-receipt"
              className={`w-full rounded-[10px] border border-dashed border-[var(--border)] bg-white p-3 font-mono text-[11px] leading-snug text-[#0B2A3F] shadow-sm transition-all ${
                paperSize === '58mm' ? 'max-w-[228px]' : 'max-w-[290px]'
              }`}
            >
            <div className="flex flex-col items-center text-center">
              {showLogo && logoSrc && (
                <img
                  src={logoSrc}
                  alt="Logo Struk"
                  className="mb-1.5 h-10 w-10 rounded-md border border-[var(--border)] bg-white p-0.5 object-contain"
                />
              )}
              <p className="text-[12.5px] font-extrabold uppercase">
                {profile?.name || 'USAHA NIATRA'}
              </p>
              {profile?.store_city && <p className="text-[10px]">{profile.store_city}</p>}
              {profile?.farm_address && (
                <p className="mt-0.5 line-clamp-2 text-[10px] text-[#5B7A8C]">
                  {profile.farm_address}
                </p>
              )}
              {showWhatsapp && profile?.store_whatsapp && (
                <p className="mt-0.5 text-[10px] font-semibold">WA: {profile.store_whatsapp}</p>
              )}
              {headerNote.trim() && (
                <p className="mt-1 border-t border-dashed border-[#D6EBF7] pt-1 text-[10px] italic">
                  {headerNote.trim()}
                </p>
              )}
            </div>

            <div className="my-2 border-y border-dashed border-[#D6EBF7] py-1.5">
              <div className="flex justify-between">
                <span>Contoh Produk / Layanan</span>
                <span className="font-bold">1x</span>
              </div>
              <div className="flex justify-between text-[10px] text-[#5B7A8C]">
                <span>@ Rp 1.500.000</span>
                <span className="font-bold text-[#0B2A3F]">{formatRupiah(sampleSubtotal)}</span>
              </div>
            </div>

            <div className="space-y-0.5 text-[10.5px]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatRupiah(sampleSubtotal)}</span>
              </div>
              {isPkp && taxEnabled && (
                <div className="flex justify-between">
                  <span>PPN ({effectiveTaxRate.toFixed(1)}%)</span>
                  <span>{formatRupiah(sampleTaxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-dashed border-[#D6EBF7] pt-1 text-[12px] font-extrabold text-[#0A6EBD]">
                <span>TOTAL</span>
                <span>{formatRupiah(sampleGrandTotal)}</span>
              </div>
            </div>

            <p className="mt-2 border-t border-dashed border-[#D6EBF7] pt-1.5 text-center text-[10px] text-[#5B7A8C]">
              {footerNote.trim() || 'Terima kasih atas kepercayaan Anda.'}
            </p>
          </div>
        </div>
      </aside>

        <ThermalPrinterTesterCard paperSize={paperSize} />
      </div>
    </div>
  )
}
