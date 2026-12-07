import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatRupiah, normalizeWhatsappNumber } from '../utils/formatters'
import { resolveMediaUrl } from '../utils/media'

export interface PaymentChannelInfoBoxProps {
  method: string
  qrisImageUrl?: string | null
  bankName?: string | null
  bankAccountNumber?: string | null
  bankAccountHolder?: string | null
  amount?: number | string | null
  farmName?: string | null
  customerName?: string | null
  customerWhatsapp?: string | null
  referenceLabel?: string | null
  settingsProfilePath?: string
  onZoomQris?: () => void
  compact?: boolean
}

function parseMoneyNumber(val: number | string | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0
  const num = Number(val)
  return Number.isFinite(num) ? num : 0
}

export function PaymentChannelInfoBox({
  method,
  qrisImageUrl,
  bankName,
  bankAccountNumber,
  bankAccountHolder,
  amount,
  farmName,
  customerName,
  customerWhatsapp,
  referenceLabel,
  settingsProfilePath = '/app/settings/profile',
  onZoomQris,
  compact = false,
}: PaymentChannelInfoBoxProps) {
  const [copiedAccount, setCopiedAccount] = useState(false)

  const normMethod = (method || '').toLowerCase()
  if (normMethod !== 'qris' && normMethod !== 'transfer') {
    return null
  }

  if (normMethod === 'qris') {
    const resolvedQris = resolveMediaUrl(qrisImageUrl)
    return (
      <div
        data-testid="payment-channel-qris-box"
        className={`flex flex-col items-center gap-2 rounded-[14px] border border-[#2EC5E6]/75 bg-[#E6F4FB] ${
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
              className="inline-flex min-h-[36px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-2.5 text-[11px] font-extrabold text-[#0A6EBD] hover:bg-[#EFF8FD]"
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
              className="mt-2 inline-flex min-h-[40px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white hover:bg-[#063A5E]"
            >
              Upload QRIS Sekarang &rarr;
            </Link>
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
    lines.push('')
    lines.push('Mohon kirim bukti transfer setelah selesai. Terima kasih.')

    const waNumber = normalizeWhatsappNumber(customerWhatsapp)
    const encoded = encodeURIComponent(lines.join('\n'))
    return waNumber ? `https://wa.me/${waNumber}?text=${encoded}` : `https://wa.me/?text=${encoded}`
  }

  return (
    <div
      data-testid="payment-channel-transfer-box"
      className={`rounded-[14px] border border-[#0A6EBD]/30 bg-[#E6F4FB] ${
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

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              data-testid="payment-channel-copy-account-btn"
              onClick={() => void handleCopyAccountNumber()}
              className="pond-btn-secondary inline-flex min-h-[44px] w-full items-center justify-center border border-[#0A6EBD]/30 bg-white px-3 text-[12.5px] font-extrabold text-[#063A5E]"
            >
              {copiedAccount ? 'No. Rekening Tersalin ✓' : 'Salin No. Rekening'}
            </button>

            <a
              href={buildWhatsappShareUrl()}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="payment-channel-whatsapp-btn"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] bg-[#16A34A] px-3 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-[#15803D]"
            >
              Kirim Info ke WhatsApp
            </a>
          </div>
        </div>
      ) : (
        <div className="rounded-[12px] border border-dashed border-[#0A6EBD]/40 bg-white px-3 py-3 text-center">
          <p className="text-[12px] font-bold text-[#063A5E]">
            Rekening transfer outlet belum diatur.
          </p>
          <p className="mt-0.5 text-[11px] text-[#5B7A8C]">
            Isi Nama Bank, No. Rekening &amp; Atas Nama di Pengaturan Profil Farm agar tampil otomatis.
          </p>
          <Link
            to={settingsProfilePath}
            className="mt-2 inline-flex min-h-[40px] items-center rounded-[10px] bg-[#0A6EBD] px-3 text-[11.5px] font-extrabold text-white hover:bg-[#063A5E]"
          >
            Atur Rekening Sekarang &rarr;
          </Link>
        </div>
      )}
    </div>
  )
}
