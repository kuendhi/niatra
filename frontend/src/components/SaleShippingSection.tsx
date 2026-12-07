import {
  type PosBootstrapPackingFee,
  type PosBootstrapShippingRate,
  type ShippingPayer,
} from '../services/posService'
import { formatRupiah } from '../utils/formatters'
import { GpsAddressCaptureButton } from './GpsAddressCaptureButton'
import { RupiahInput } from './RupiahInput'
import { TransactionImagePicker } from './TransactionImagePicker'

export function getTodayLocalIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseIsoDateParts(isoDate: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null
  return [y, m, d]
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parts = parseIsoDateParts(isoDate)
  if (!parts || !Number.isFinite(days)) return ''
  const [y, m, d] = parts
  const dt = new Date(Date.UTC(y, m - 1, d + Math.max(0, Math.round(days))))
  const ry = dt.getUTCFullYear()
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const rd = String(dt.getUTCDate()).padStart(2, '0')
  return `${ry}-${rm}-${rd}`
}

export function diffDaysIsoDate(startIso: string, endIso: string): number | null {
  const startParts = parseIsoDateParts(startIso)
  const endParts = parseIsoDateParts(endIso)
  if (!startParts || !endParts) return null
  const startUtc = Date.UTC(startParts[0], startParts[1] - 1, startParts[2])
  const endUtc = Date.UTC(endParts[0], endParts[1] - 1, endParts[2])
  return Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000))
}

export function isArrivalDateBeforeShipping(
  hasShipping: boolean,
  shippingDate: string,
  estimatedArrivalDate: string,
): boolean {
  if (!hasShipping) return false
  if (!shippingDate.trim() || !estimatedArrivalDate.trim()) return false
  return estimatedArrivalDate.trim() < shippingDate.trim()
}

export interface SaleShippingSectionProps {
  hasShipping: boolean
  onHasShippingChange: (next: boolean) => void
  shippingProvider: string
  onShippingProviderChange: (next: string) => void
  shippingFeeInput: string
  onShippingFeeChange: (next: string) => void
  shippingPayer: ShippingPayer
  onShippingPayerChange: (next: ShippingPayer) => void
  packingName: string
  onPackingNameChange: (next: string) => void
  packingFeeInput: string
  onPackingFeeChange: (next: string) => void
  packingPayer: ShippingPayer
  onPackingPayerChange: (next: ShippingPayer) => void
  estimatedShippingDays: string
  onEstimatedShippingDaysChange: (next: string) => void
  shippingDate: string
  onShippingDateChange: (next: string) => void
  estimatedArrivalDate: string
  onEstimatedArrivalDateChange: (next: string) => void
  shippingReceiptUrl: string | null
  onShippingReceiptUrlChange: (next: string | null) => void
  shippingRecipientPhone?: string
  onShippingRecipientPhoneChange?: (next: string) => void
  shippingAddress?: string
  onShippingAddressChange?: (next: string) => void
  onImageBusyChange?: (busy: boolean) => void
  shippingRates?: PosBootstrapShippingRate[]
  packingFees?: PosBootstrapPackingFee[]
  testIdPrefix?: string
}

export function SaleShippingSection({
  hasShipping,
  onHasShippingChange,
  shippingProvider,
  onShippingProviderChange,
  shippingFeeInput,
  onShippingFeeChange,
  shippingPayer,
  onShippingPayerChange,
  packingName,
  onPackingNameChange,
  packingFeeInput,
  onPackingFeeChange,
  packingPayer,
  onPackingPayerChange,
  estimatedShippingDays,
  onEstimatedShippingDaysChange,
  shippingDate,
  onShippingDateChange,
  estimatedArrivalDate,
  onEstimatedArrivalDateChange,
  shippingReceiptUrl,
  onShippingReceiptUrlChange,
  shippingRecipientPhone = '',
  onShippingRecipientPhoneChange,
  shippingAddress = '',
  onShippingAddressChange,
  onImageBusyChange,
  shippingRates = [],
  packingFees = [],
  testIdPrefix = 'sale-shipping',
}: SaleShippingSectionProps) {
  const invalidDates = isArrivalDateBeforeShipping(
    hasShipping,
    shippingDate,
    estimatedArrivalDate,
  )

  function handleToggleShipping(next: boolean) {
    onHasShippingChange(next)
    if (next) {
      const baseShipDate = shippingDate.trim() || getTodayLocalIsoDate()
      if (!shippingDate.trim()) {
        onShippingDateChange(baseShipDate)
      }
      const parsedDays = Number(estimatedShippingDays)
      if (
        estimatedShippingDays.trim() !== '' &&
        Number.isFinite(parsedDays) &&
        parsedDays >= 0 &&
        !estimatedArrivalDate.trim()
      ) {
        onEstimatedArrivalDateChange(addDaysToIsoDate(baseShipDate, parsedDays))
      }
    }
  }

  function handleShippingDateInput(nextDate: string) {
    onShippingDateChange(nextDate)
    if (!nextDate) return
    const parsedDays = Number(estimatedShippingDays)
    if (
      estimatedShippingDays.trim() !== '' &&
      Number.isFinite(parsedDays) &&
      parsedDays >= 0 &&
      parsedDays <= 365
    ) {
      onEstimatedArrivalDateChange(addDaysToIsoDate(nextDate, parsedDays))
    }
  }

  function handleEstimatedDaysInput(raw: string) {
    const cleaned = raw.replace(/[^\d]/g, '')
    if (!cleaned) {
      onEstimatedShippingDaysChange('')
      return
    }
    const clamped = Math.min(365, Math.max(0, Number(cleaned)))
    onEstimatedShippingDaysChange(String(clamped))
    const baseDate = shippingDate.trim() || getTodayLocalIsoDate()
    if (!shippingDate.trim()) {
      onShippingDateChange(baseDate)
    }
    onEstimatedArrivalDateChange(addDaysToIsoDate(baseDate, clamped))
  }

  function handleArrivalDateInput(nextArrival: string) {
    onEstimatedArrivalDateChange(nextArrival)
    if (!nextArrival) return
    const baseDate = shippingDate.trim() || getTodayLocalIsoDate()
    if (!shippingDate.trim()) {
      onShippingDateChange(baseDate)
    }
    const diff = diffDaysIsoDate(baseDate, nextArrival)
    if (diff !== null && diff >= 0 && diff <= 365) {
      onEstimatedShippingDaysChange(String(diff))
    }
  }

  return (
    <div className="flex flex-col gap-2.5" data-testid={`${testIdPrefix}-section`}>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
          <span className="pond-meta font-bold uppercase text-[var(--blue-navy-text)]">
            Opsi Pengiriman
          </span>
          <span className="pond-chip bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
            {hasShipping ? 'Dikirim / Pakai Ongkir' : 'Ambil di Tempat'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-[12px] bg-[#EFF8FD] p-1 border border-[var(--border-soft)]">
          <button
            type="button"
            data-testid={`${testIdPrefix}-toggle-off`}
            aria-pressed={!hasShipping}
            onClick={() => handleToggleShipping(false)}
            className={`anim-bounce-btn min-h-[42px] rounded-[10px] px-2.5 text-[12px] font-bold ${
              !hasShipping
                ? 'bg-[#0A6EBD] text-white shadow-sm'
                : 'text-[#5B7A8C] hover:bg-white/70'
            }`}
          >
            Tidak Ada Pengiriman
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-toggle-on`}
            aria-pressed={hasShipping}
            onClick={() => handleToggleShipping(true)}
            className={`anim-bounce-btn min-h-[42px] rounded-[10px] px-2.5 text-[12px] font-bold ${
              hasShipping
                ? 'bg-[#0A6EBD] text-white shadow-sm'
                : 'text-[#5B7A8C] hover:bg-white/70'
            }`}
          >
            Ada Pengiriman
          </button>
        </div>
      </div>

      {hasShipping && (
        <div className="anim-panel-enter flex flex-col gap-2.5 border-t border-[var(--border-soft)] pt-2.5">
          {/* Ongkos Kirim & Penanggung */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="pond-meta font-bold text-[#0B2A3F]">
                Ongkos Kirim Ekspedisi
              </label>
              <span className="pond-chip bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                {shippingPayer === 'buyer'
                  ? 'Titipan ongkir pembeli (non-pajak)'
                  : 'Beban ongkir ditanggung vendor'}
              </span>
            </div>

            {shippingRates.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {shippingRates.map((rate) => (
                  <button
                    key={rate.public_id}
                    type="button"
                    onClick={() => {
                      onShippingProviderChange(rate.provider_name)
                      onShippingFeeChange(String(Math.round(Number(rate.base_fee))))
                    }}
                    className="pond-chip anim-bounce-btn border border-[var(--border)] bg-[#EFF8FD] px-2.5 py-1 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                  >
                    {rate.provider_name} · {formatRupiah(rate.base_fee)}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <input
                type="text"
                data-testid={`${testIdPrefix}-provider`}
                value={shippingProvider}
                onChange={(e) => onShippingProviderChange(e.target.value)}
                placeholder="Kurir / Ekspedisi (Bus, Kereta, KIB)"
                className="pond-input min-h-[42px] px-2.5"
              />
              <RupiahInput
                testId={`${testIdPrefix}-fee`}
                value={shippingFeeInput}
                onChange={onShippingFeeChange}
                placeholder="Biaya Ongkir"
                className="min-h-[42px]"
              />
            </div>

            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid={`${testIdPrefix}-payer-buyer`}
                aria-pressed={shippingPayer === 'buyer'}
                onClick={() => onShippingPayerChange('buyer')}
                className={`min-h-[38px] rounded-[10px] border px-2 text-[11px] font-bold transition ${
                  shippingPayer === 'buyer'
                    ? 'border-[#0A6EBD] bg-[#E6F4FB] text-[#063A5E]'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Ongkir Ditanggung Pembeli
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-payer-vendor`}
                aria-pressed={shippingPayer === 'vendor'}
                onClick={() => onShippingPayerChange('vendor')}
                className={`min-h-[38px] rounded-[10px] border px-2 text-[11px] font-bold transition ${
                  shippingPayer === 'vendor'
                    ? 'border-[#0A6EBD] bg-[#063A5E] text-white'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Ongkir Ditanggung Vendor / Outlet
              </button>
            </div>
          </div>

          {/* Packing & Penanggung */}
          <div className="border-t border-[var(--border-soft)] pt-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="pond-meta font-bold text-[#0B2A3F]">
                Biaya Packing &amp; Oksigen
              </label>
              <span className="pond-chip bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                {packingPayer === 'buyer'
                  ? 'Masuk tagihan & DPP pembeli'
                  : 'Beban packing ditanggung vendor'}
              </span>
            </div>

            {packingFees.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {packingFees.map((pack) => (
                  <button
                    key={pack.public_id}
                    type="button"
                    onClick={() => {
                      onPackingNameChange(pack.pack_name)
                      onPackingFeeChange(String(Math.round(Number(pack.fee_amount))))
                    }}
                    className="pond-chip anim-bounce-btn border border-[var(--border)] bg-[#EFF8FD] px-2.5 py-1 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                  >
                    {pack.pack_name} · {formatRupiah(pack.fee_amount)}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <input
                type="text"
                data-testid={`${testIdPrefix}-packing-name`}
                value={packingName}
                onChange={(e) => onPackingNameChange(e.target.value)}
                placeholder="Jenis Packing (Sterofoam / Plastik)"
                className="pond-input min-h-[42px] px-2.5"
              />
              <RupiahInput
                testId={`${testIdPrefix}-packing-fee`}
                value={packingFeeInput}
                onChange={onPackingFeeChange}
                placeholder="Biaya Packing"
                className="min-h-[42px]"
              />
            </div>

            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid={`${testIdPrefix}-packing-payer-buyer`}
                aria-pressed={packingPayer === 'buyer'}
                onClick={() => onPackingPayerChange('buyer')}
                className={`min-h-[38px] rounded-[10px] border px-2 text-[11px] font-bold transition ${
                  packingPayer === 'buyer'
                    ? 'border-[#0A6EBD] bg-[#E6F4FB] text-[#063A5E]'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Packing Ditanggung Pembeli
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-packing-payer-vendor`}
                aria-pressed={packingPayer === 'vendor'}
                onClick={() => onPackingPayerChange('vendor')}
                className={`min-h-[38px] rounded-[10px] border px-2 text-[11px] font-bold transition ${
                  packingPayer === 'vendor'
                    ? 'border-[#0A6EBD] bg-[#063A5E] text-white'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C]'
                }`}
              >
                Packing Ditanggung Vendor / Outlet
              </button>
            </div>
          </div>

          {/* Jadwal Kirim & Estimasi Sampai */}
          <div className="border-t border-[var(--border-soft)] pt-2">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              <div>
                <label className="pond-meta font-bold text-[#0B2A3F]">
                  Tanggal Dikirim
                </label>
                <input
                  type="date"
                  data-testid={`${testIdPrefix}-date`}
                  value={shippingDate}
                  onChange={(e) => handleShippingDateInput(e.target.value)}
                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                />
              </div>
              <div>
                <label className="pond-meta font-bold text-[#0B2A3F]">
                  Estimasi Lama (Hari)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  inputMode="numeric"
                  data-testid={`${testIdPrefix}-days`}
                  value={estimatedShippingDays}
                  onChange={(e) => handleEstimatedDaysInput(e.target.value)}
                  placeholder="Contoh: 2"
                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                />
              </div>
              <div>
                <label className="pond-meta font-bold text-[#0B2A3F]">
                  Perkiraan Sampai
                </label>
                <input
                  type="date"
                  data-testid={`${testIdPrefix}-arrival-date`}
                  min={shippingDate || undefined}
                  value={estimatedArrivalDate}
                  onChange={(e) => handleArrivalDateInput(e.target.value)}
                  className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                />
              </div>
            </div>

            {invalidDates && (
              <div
                role="alert"
                data-testid={`${testIdPrefix}-date-error`}
                className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-1.5 text-[11.5px] font-bold text-[#EF4444]"
              >
                Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman.
              </div>
            )}
          </div>

          {/* Snapshot Alamat Tujuan & Kontak Penerima */}
          {(onShippingAddressChange || onShippingRecipientPhoneChange) && (
            <div className="space-y-1.5 border-t border-[var(--border-soft)] pt-2">
              {onShippingRecipientPhoneChange && (
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    No. HP/WA Penerima Tujuan (Opsional)
                  </label>
                  <input
                    type="tel"
                    data-testid={`${testIdPrefix}-recipient-phone`}
                    value={shippingRecipientPhone}
                    onChange={(e) => onShippingRecipientPhoneChange(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                  />
                </div>
              )}
              {onShippingAddressChange && (
                <div className="flex flex-col gap-1.5">
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    Alamat Lengkap Tujuan Pengiriman
                  </label>
                  <textarea
                    rows={2}
                    data-testid={`${testIdPrefix}-address`}
                    value={shippingAddress}
                    onChange={(e) => onShippingAddressChange(e.target.value)}
                    placeholder="Contoh: Jl. Merdeka No. 10, Kec..., Kota..., / Stasiun Tujuan"
                    className="pond-input w-full p-2.5"
                  />
                  <GpsAddressCaptureButton
                    value={shippingAddress}
                    onChange={(nextAddr) => onShippingAddressChange(nextAddr)}
                    label="Ambil Alamat GPS"
                  />
                </div>
              )}
            </div>
          )}

          {/* Lampiran Resi <= 200 KB */}
          <div className="border-t border-[var(--border-soft)] pt-2">
            <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
              Foto / Lampiran Resi Pengiriman (Opsional, Maks 200 KB)
            </label>
            <TransactionImagePicker
              compact
              attachmentUrl={shippingReceiptUrl}
              onChange={onShippingReceiptUrlChange}
              onProcessingChange={onImageBusyChange}
              label="Lampirkan Foto Resi / Surat Jalan"
              testId={`${testIdPrefix}-receipt`}
            />
          </div>
        </div>
      )}
    </div>
  )
}
