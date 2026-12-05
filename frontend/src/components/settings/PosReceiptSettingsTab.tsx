import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../services/api'
import type { PosSettings, ProfileSettings } from '../../types/niatra'
import { resolveMediaUrl } from '../../utils/media'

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
  const [taxEnabled, setTaxEnabled] = useState(false)
  const [taxPercent, setTaxPercent] = useState('0.00')
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('58mm')
  const [showLogo, setShowLogo] = useState(true)
  const [showWhatsapp, setShowWhatsapp] = useState(true)
  const [headerNote, setHeaderNote] = useState('')
  const [footerNote, setFooterNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!posSettings) return
    setTaxEnabled(posSettings.tax_enabled)
    setTaxPercent(String(posSettings.tax_percent ?? '0.00'))
    setPaperSize(posSettings.receipt_paper_size || '58mm')
    setShowLogo(posSettings.receipt_show_logo)
    setShowWhatsapp(posSettings.receipt_show_whatsapp)
    setHeaderNote(posSettings.receipt_header_note || '')
    setFooterNote(posSettings.receipt_footer_note || '')
  }, [posSettings])

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || saving) return

    const parsedTax = Number(taxPercent || '0')
    if (Number.isNaN(parsedTax) || parsedTax < 0 || parsedTax > 100) {
      onFeedback('err', 'Persentase pajak harus antara 0% sampai 100%.')
      return
    }

    setSaving(true)
    try {
      const updated = await apiRequest<PosSettings>('/v1/settings/pos', {
        method: 'PUT',
        body: JSON.stringify({
          tax_enabled: taxEnabled,
          tax_percent: taxEnabled ? parsedTax.toFixed(2) : '0.00',
          receipt_paper_size: paperSize,
          receipt_show_logo: showLogo,
          receipt_show_whatsapp: showWhatsapp,
          receipt_header_note: headerNote.trim() || null,
          receipt_footer_note: footerNote.trim() || null,
        }),
      })
      onPosUpdated(updated)
      onFeedback('ok', 'Pengaturan Kasir, Pajak, & Struk berhasil disimpan.')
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
  const effectiveTaxRate = taxEnabled ? Math.min(100, Math.max(0, Number(taxPercent || 0))) : 0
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

        {/* Pajak / PPN */}
        <section className="pond-card p-3 lg:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">Pajak / PPN Penjualan</h2>
              <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                Bawaan mati (OFF). Aktifkan jika farm memungut PPN pada nota kasir.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={taxEnabled}
              aria-label="Aktifkan Pajak PPN"
              disabled={!canEdit}
              onClick={() => setTaxEnabled((prev) => !prev)}
              className={`relative mt-0.5 inline-flex h-[32px] w-[58px] shrink-0 items-center rounded-full border p-0.5 transition disabled:opacity-60 ${
                taxEnabled
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)]'
                  : 'border-[var(--border)] bg-[var(--blue-water-bg)]'
              }`}
            >
              <span
                className={`inline-block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                  taxEnabled ? 'translate-x-[26px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {taxEnabled && (
            <div className="mt-3 max-w-[220px]">
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Persentase Pajak (%)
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
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Header / Sapaan Atas Struk
              </label>
              <input
                type="text"
                maxLength={255}
                disabled={!canEdit}
                value={headerNote}
                onChange={(e) => setHeaderNote(e.target.value)}
                placeholder="Spesialis Koi Berkualitas & Karantina Terjamin"
                className="pond-input w-full px-3 text-[13.5px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Footer / Catatan Doa Bawah Struk
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                disabled={!canEdit}
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                placeholder="Terima kasih telah berbelanja. Semoga koi sehat & membawa berkah."
                className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[13.5px] text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)]"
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

      {/* Live Mini Receipt Preview */}
      <aside className="pond-card p-3 lg:sticky lg:top-[56px] lg:p-4">
        <div className="flex items-center justify-between">
          <h3 className="pond-h2 text-[var(--blue-navy-text)]">Pratinjau Struk ({paperSize})</h3>
          <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
            Live
          </span>
        </div>

        <div className="mt-2.5 flex justify-center rounded-[14px] bg-[var(--blue-water-bg)] p-3">
          <div
            className={`w-full rounded-[10px] border border-dashed border-[var(--border)] bg-white p-3 font-mono text-[11px] leading-snug text-[#0B2A3F] shadow-sm transition-all ${
              paperSize === '58mm' ? 'max-w-[228px]' : 'max-w-[290px]'
            }`}
          >
            <div className="flex flex-col items-center text-center">
              {showLogo && logoSrc && (
                <img
                  src={logoSrc}
                  alt="Logo Struk"
                  className="mb-1.5 h-10 w-10 rounded-md object-cover"
                />
              )}
              <p className="text-[12.5px] font-extrabold uppercase">
                {profile?.name || 'FARM KOI NIATRA'}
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
                <span>Kohaku Maruten 35cm</span>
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
              {taxEnabled && (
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
              {footerNote.trim() ||
                'Terima kasih. Semoga ikan koi selalu sehat & membawa berkah.'}
            </p>
          </div>
        </div>
      </aside>
    </div>
  )
}
