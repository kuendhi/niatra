import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ActivePaymentGatewaySummary } from '../types/niatra'
import { formatRupiah, normalizeWhatsappNumber } from '../utils/formatters'
import { resolveMediaUrl } from '../utils/media'
import { TransactionImagePicker } from './TransactionImagePicker'

export interface PaymentChannelInfoBoxProps {
  method: string
  qrisImageUrl?: string | null
  bankName?: string | null
  bankAccountNumber?: string | null
  bankAccountHolder?: string | null
  paymentGateways?: ActivePaymentGatewaySummary[] | null
  amount?: number | string | null
  farmName?: string | null
  customerName?: string | null
  customerWhatsapp?: string | null
  referenceLabel?: string | null
  settingsProfilePath?: string
  onZoomQris?: () => void
  compact?: boolean
  proofAttachmentUrl?: string | null
  onProofAttachmentChange?: (url: string | null) => void
  onProofProcessingChange?: (busy: boolean) => void
  allowOfflineProofDataUrl?: boolean
  proofTestId?: string
}

function parseMoneyNumber(val: number | string | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0
  const num = Number(val)
  return Number.isFinite(num) ? num : 0
}

function formatGatewayBannerText(gateways?: ActivePaymentGatewaySummary[] | null): string {
  if (!gateways || gateways.length === 0) return ''
  const active = gateways.filter((g) => g.is_active)
  if (active.length === 0) return ''
  return active
    .map((gw) => {
      const mode = gw.environment === 'production' ? 'Production' : 'Sandbox'
      const primary = gw.is_primary ? 'Utama' : ''
      const merchant = gw.merchant_code ? ` · Kode: ${gw.merchant_code}` : ''
      const meta = [primary, mode].filter(Boolean).join(', ')
      return `${gw.display_name}${meta ? ` (${meta})` : ''}${merchant}`
    })
    .join(' | ')
}

export function PaymentChannelInfoBox({
  method,
  qrisImageUrl,
  bankName,
  bankAccountNumber,
  bankAccountHolder,
  paymentGateways,
  amount,
  farmName,
  customerName,
  customerWhatsapp,
  referenceLabel,
  settingsProfilePath = '/app/settings/profile',
  onZoomQris,
  compact = false,
  proofAttachmentUrl,
  onProofAttachmentChange,
  onProofProcessingChange,
  allowOfflineProofDataUrl = false,
  proofTestId,
}: PaymentChannelInfoBoxProps) {
  const [copiedAccount, setCopiedAccount] = useState(false)

  const normMethod = (method || '').toLowerCase()
  const activeGateways = (paymentGateways || []).filter((g) => g.is_active)
  const gatewaySummaryText = formatGatewayBannerText(activeGateways)

  if (normMethod === 'payment_gateway') {
    const cleanNum = (bankAccountNumber || '').trim()
    const waGatewayLines: string[] = [
      customerName && customerName.trim() ? `Halo Kak *${customerName.trim()}*,` : 'Halo,',
      `Berikut info pembayaran online${farmName ? ` *${farmName.trim()}*` : ''}${
        referenceLabel ? ` (${referenceLabel.trim()})` : ''
      }:`,
      gatewaySummaryText
        ? `Gateway Aktif: *${gatewaySummaryText}*`
        : 'Metode: *Payment Gateway Online*',
    ]
    if (parseMoneyNumber(amount) > 0) {
      waGatewayLines.push(`Nominal Tagihan: *${formatRupiah(parseMoneyNumber(amount))}*`)
    }
    if (cleanNum && bankName) {
      waGatewayLines.push(`Alternatif Transfer ${bankName}: *${cleanNum}*`)
    }
    waGatewayLines.push('', 'Silakan lakukan pembayaran atau hubungi kami untuk bantuan. Terima kasih.')
    const waNum = normalizeWhatsappNumber(customerWhatsapp)
    const waHref = waNum
      ? `https://wa.me/${waNum}?text=${encodeURIComponent(waGatewayLines.join('\n'))}`
      : `https://wa.me/?text=${encodeURIComponent(waGatewayLines.join('\n'))}`

    return (
      <div
        data-testid="payment-channel-gateway-box"
        className={`anim-panel-enter rounded-[14px] border border-[#0A6EBD]/30 bg-[#E6F4FB] ${
          compact ? 'p-2.5' : 'p-3'
        } space-y-2`}
      >
        <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-3 py-2.5">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
            Pembayaran Online (Payment Gateway)
          </p>
          {gatewaySummaryText ? (
            <p className="mt-1 text-[13px] font-extrabold text-[#063A5E]">{gatewaySummaryText}</p>
          ) : (
            <div className="mt-1 space-y-1">
              <p className="text-[12px] font-bold text-[#063A5E]">
                Belum ada Payment Gateway yang diaktifkan di Pengaturan.
              </p>
              <Link
                to="/app/settings/integrations/payment"
                className="anim-bounce-btn inline-flex min-h-[40px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white hover:bg-[#063A5E]"
              >
                Aktifkan Payment Gateway &rarr;
              </Link>
            </div>
          )}
        </div>
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          className="anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3 text-[12.5px] font-extrabold text-white shadow-sm hover:bg-[#063A5E]"
        >
          Kirim Info Pembayaran ke WhatsApp
        </a>
      </div>
    )
  }

  if (normMethod !== 'qris' && normMethod !== 'transfer') {
    if (!gatewaySummaryText) return null
    return (
      <div
        data-testid="payment-channel-gateway-badge"
        className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2 text-[11.5px] font-semibold text-[#063A5E]"
      >
        <span className="font-extrabold text-[#0A6EBD]">Payment Gateway Aktif:</span>{' '}
        {gatewaySummaryText}
      </div>
    )
  }

  if (normMethod === 'qris') {
    const resolvedQris = resolveMediaUrl(qrisImageUrl)
    return (
      <div
        data-testid="payment-channel-qris-box"
        className={`anim-panel-enter flex flex-col items-center gap-2 rounded-[14px] border border-[#2EC5E6]/75 bg-[#E6F4FB] ${
          compact ? 'p-2.5' : 'p-3'
        } text-center`}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-[12px] font-extrabold text-[#063A5E]">
            Scan QRIS Pembayaran Outlet
          </span>
          {resolvedQris && onZoomQris && (
            <button
              type="button"
              onClick={onZoomQris}
              className="anim-bounce-btn inline-flex min-h-[36px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11px] font-extrabold text-[#0A6EBD] hover:bg-[#EFF8FD]"
            >
              Perbesar Layar
            </button>
          )}
        </div>

        {resolvedQris ? (
          <div className="flex flex-col items-center gap-1.5 rounded-[12px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm">
            <img
              src={resolvedQris}
              alt="QRIS Pembayaran Outlet"
              className={`${
                compact ? 'max-h-44' : 'max-h-56'
              } w-auto rounded-[8px] object-contain`}
            />
            <p className="text-[11px] font-semibold text-[#5B7A8C]">
              Tunjukkan QRIS ini ke pembeli untuk langsung di-scan.
            </p>
          </div>
        ) : (
          <div className="w-full rounded-[12px] border border-dashed border-[#0A6EBD]/40 bg-white px-3 py-3 text-center">
            <p className="text-[12px] font-bold text-[#063A5E]">
              Gambar QRIS outlet belum diunggah.
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B7A8C]">
              Unggah sekali di Pengaturan Outlet agar otomatis tampil di sini.
            </p>
            <Link
              to={settingsProfilePath}
              className="anim-bounce-btn mt-2 inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white hover:bg-[#063A5E]"
            >
              Upload QRIS Sekarang &rarr;
            </Link>
          </div>
        )}

        {gatewaySummaryText && (
          <div
            data-testid="payment-channel-gateway-badge"
            className="w-full rounded-[10px] border border-[#D6EBF7] bg-white px-2.5 py-1.5 text-left text-[11px] font-semibold text-[#063A5E]"
          >
            <span className="font-extrabold text-[#0A6EBD]">Gateway Online Aktif:</span>{' '}
            {gatewaySummaryText}
          </div>
        )}

        {onProofAttachmentChange && (
          <div className="w-full rounded-[12px] border border-[#D6EBF7] bg-white p-2.5 text-left">
            <p className="mb-1.5 text-[11px] font-extrabold text-[#063A5E]">
              Bukti Pembayaran QRIS (Opsional)
            </p>
            <TransactionImagePicker
              attachmentUrl={proofAttachmentUrl ?? null}
              onChange={onProofAttachmentChange}
              onProcessingChange={onProofProcessingChange}
              label="Lampirkan foto / screenshot bukti QRIS"
              compact={compact}
              allowOfflineDataUrl={allowOfflineProofDataUrl}
              showSquareCropToggle={false}
              autoCropMode="smart"
              testId={proofTestId || 'payment-proof-qris'}
            />
          </div>
        )}
      </div>
    )
  }

  // normMethod === 'transfer'
  const cleanBank = (bankName || '').trim()
  const cleanNumber = (bankAccountNumber || '').trim()
  const cleanHolder = (bankAccountHolder || '').trim()
  const hasBankInfo = Boolean(cleanBank && cleanNumber)

  async function handleCopyAccountNumber() {
    if (!cleanNumber) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cleanNumber)
      } else {
        const ta = document.createElement('textarea')
        ta.value = cleanNumber
        ta.style.position = 'fixed'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedAccount(true)
      setTimeout(() => setCopiedAccount(false), 2000)
    } catch {
      // Abaikan bila browser menolak akses clipboard
    }
  }

  function buildWhatsappShareUrl(): string {
    const moneyNum = parseMoneyNumber(amount)
    const lines: string[] = []
    if (customerName && customerName.trim()) {
      lines.push(`Halo Kak *${customerName.trim()}*,`)
    } else {
      lines.push('Halo,')
    }
    lines.push(
      `Berikut info rekening pembayaran${farmName ? ` *${farmName.trim()}*` : ''}${
        referenceLabel ? ` (${referenceLabel.trim()})` : ''
      }:`,
    )
    lines.push(`Bank: *${cleanBank}*`)
    lines.push(`No. Rekening: *${cleanNumber}*`)
    if (cleanHolder) {
      lines.push(`Atas Nama: *${cleanHolder}*`)
    }
    if (moneyNum > 0) {
      lines.push(`Nominal Transfer: *${formatRupiah(moneyNum)}*`)
    }
    if (gatewaySummaryText) {
      lines.push(`Gateway Pembayaran Online: ${gatewaySummaryText}`)
    }
    lines.push('')
    lines.push('Mohon kirim bukti transfer setelah selesai. Terima kasih.')

    const waNumber = normalizeWhatsappNumber(customerWhatsapp)
    const encoded = encodeURIComponent(lines.join('\n'))
    return waNumber ? `https://wa.me/${waNumber}?text=${encoded}` : `https://wa.me/?text=${encoded}`
  }

  return (
    <div
      data-testid="payment-channel-transfer-box"
      className={`anim-panel-enter rounded-[14px] border border-[#0A6EBD]/30 bg-[#E6F4FB] ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      {hasBankInfo ? (
        <div className="space-y-2.5">
          <div className="rounded-[12px] border border-[#D6EBF7] bg-white px-3 py-2.5">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
              Info Rekening Tujuan Transfer
            </p>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
              <span className="text-[13.5px] font-extrabold text-[#063A5E]">{cleanBank}</span>
              {cleanHolder && (
                <span className="text-[12px] font-bold text-[#0A6EBD]">a.n. {cleanHolder}</span>
              )}
            </div>
            <p
              data-testid="payment-channel-bank-number"
              className="mt-1 font-mono text-[16px] font-black tracking-wide text-[#063A5E] tabular-nums select-all"
            >
              {cleanNumber}
            </p>
          </div>

          {gatewaySummaryText && (
            <div
              data-testid="payment-channel-gateway-badge"
              className="rounded-[10px] border border-[#D6EBF7] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#063A5E]"
            >
              <span className="font-extrabold text-[#0A6EBD]">Gateway Online Aktif:</span>{' '}
              {gatewaySummaryText}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              data-testid="payment-channel-copy-account-btn"
              onClick={() => void handleCopyAccountNumber()}
              className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center border border-[#0A6EBD]/30 bg-white px-3 text-[12.5px] font-extrabold text-[#063A5E]"
            >
              {copiedAccount ? 'No. Rekening Tersalin ✓' : 'Salin No. Rekening'}
            </button>

            <a
              href={buildWhatsappShareUrl()}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="payment-channel-whatsapp-btn"
              className="anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3 text-[12.5px] font-extrabold text-white shadow-sm hover:bg-[#063A5E]"
            >
              Kirim Info ke WhatsApp
            </a>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="rounded-[12px] border border-dashed border-[#0A6EBD]/40 bg-white px-3 py-3 text-center">
            <p className="text-[12px] font-bold text-[#063A5E]">
              Rekening transfer outlet belum diatur.
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B7A8C]">
              Isi Nama Bank, No. Rekening &amp; Atas Nama di Pengaturan Profil Farm agar tampil otomatis.
            </p>
            <Link
              to={settingsProfilePath}
              className="anim-bounce-btn mt-2 inline-flex min-h-[44px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white hover:bg-[#063A5E]"
            >
              Atur Rekening Sekarang &rarr;
            </Link>
          </div>
          {gatewaySummaryText && (
            <div
              data-testid="payment-channel-gateway-badge"
              className="rounded-[10px] border border-[#D6EBF7] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#063A5E]"
            >
              <span className="font-extrabold text-[#0A6EBD]">Gateway Online Aktif:</span>{' '}
              {gatewaySummaryText}
            </div>
          )}
        </div>
      )}

      {onProofAttachmentChange && (
        <div className="mt-2.5 w-full rounded-[12px] border border-[#D6EBF7] bg-white p-2.5 text-left">
          <p className="mb-1.5 text-[11px] font-extrabold text-[#063A5E]">
            Bukti Transfer Bank (Opsional)
          </p>
          <TransactionImagePicker
            attachmentUrl={proofAttachmentUrl ?? null}
            onChange={onProofAttachmentChange}
            onProcessingChange={onProofProcessingChange}
            label="Lampirkan foto / screenshot bukti transfer"
            compact={compact}
            allowOfflineDataUrl={allowOfflineProofDataUrl}
            showSquareCropToggle={false}
            autoCropMode="smart"
            testId={proofTestId || 'payment-proof-transfer'}
          />
        </div>
      )}
    </div>
  )
}
