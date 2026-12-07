import type { SignerInfoDto } from '../types/niatra'
import { resolveMediaUrl } from '../utils/media'

interface A4FormalSignatureBlockProps {
  signer?: SignerInfoDto | null
  city?: string | null
  dateLabel?: string | null
  vendorName?: string | null
  className?: string
}

function defaultTodayId(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

export function A4FormalSignatureBlock({
  signer,
  city,
  dateLabel,
  vendorName,
  className = '',
}: A4FormalSignatureBlockProps) {
  const sigSrc = resolveMediaUrl(signer?.signature_url ?? null)
  const displayName = (signer?.signer_name || vendorName || 'Pemilik / Owner').trim()
  const baseRole = (signer?.signer_role_label || 'Pemilik / Owner').trim()
  const displayRole =
    signer?.is_fallback_owner && !baseRole.toLowerCase().includes('owner')
      ? `${baseRole} (Owner)`
      : baseRole
  const placeLabel = (city || '').trim() || 'Indonesia'
  const dateText = (dateLabel || '').trim() || defaultTodayId()

  return (
    <div
      data-testid="a4-formal-signature-block"
      className={`mt-5 flex justify-end break-inside-avoid [break-inside:avoid] ${className}`}
    >
      <div className="w-[228px] rounded-[10px] border border-[#C6DDF0] bg-[#FAFDFE] px-3.5 py-2.5 text-center">
        <p className="text-[10.5px] font-medium text-[#4A6A7C]">
          {placeLabel}, {dateText}
        </p>
        <p className="mt-0.5 text-[11px] font-extrabold text-[#063A5E]">
          Mengetahui / Disahkan oleh,
        </p>

        <div className="my-1.5 flex h-[56px] items-center justify-center">
          {sigSrc ? (
            <img
              src={sigSrc}
              alt={`Tanda tangan ${displayName}`}
              className="max-h-[54px] max-w-[172px] object-contain"
            />
          ) : (
            <span className="text-[10px] font-semibold italic text-[#7B97A8]">
              (Tanda Tangan Basah)
            </span>
          )}
        </div>

        <div className="mx-3 border-b border-[#0A6EBD]" />
        <p className="mt-1 text-[11.5px] font-extrabold text-[#063A5E]">{displayName}</p>
        <p className="text-[10px] font-bold text-[#0A6EBD]">{displayRole}</p>
      </div>
    </div>
  )
}
