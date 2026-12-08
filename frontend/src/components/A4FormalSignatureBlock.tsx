import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Link } from 'react-router-dom'
import {
  ensureSignedQrSigner,
  resolveSignatureQrUrl,
  resolveSignatureVerifyRelativePath,
  type DocumentQrMetadata,
} from '../services/signatureService'
import type { SignerInfoDto } from '../types/niatra'

interface A4FormalSignatureBlockProps {
  signer?: SignerInfoDto | null
  docMeta?: DocumentQrMetadata | null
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
  docMeta,
  city,
  dateLabel,
  vendorName,
  className = '',
}: A4FormalSignatureBlockProps) {
  const [resolvedSigner, setResolvedSigner] = useState<SignerInfoDto | null>(signer ?? null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [resolvingQr, setResolvingQr] = useState(false)

  useEffect(() => {
    let active = true
    setResolvedSigner(signer ?? null)
    const directUrl = resolveSignatureQrUrl(signer)
    if (directUrl || !docMeta || !docMeta.docNumber.trim()) {
      return () => {
        active = false
      }
    }
    setResolvingQr(true)
    void ensureSignedQrSigner(signer, docMeta)
      .then((nextSigner) => {
        if (active && nextSigner) {
          setResolvedSigner(nextSigner)
        }
      })
      .finally(() => {
        if (active) setResolvingQr(false)
      })
    return () => {
      active = false
    }
  }, [
    signer,
    docMeta?.docType,
    docMeta?.docNumber,
    docMeta?.docPublicId,
    docMeta?.docDate,
    docMeta?.branchPublicId,
    docMeta?.staffUserPublicId,
  ])

  const activeSigner = resolvedSigner ?? signer
  const qrVerifyUrl = resolveSignatureQrUrl(activeSigner)
  const verifyRelPath = resolveSignatureVerifyRelativePath(activeSigner)
  const isMissingSignature =
    Boolean(activeSigner?.missing_signature) ||
    activeSigner?.signature_status === 'missing_signature' ||
    (!qrVerifyUrl && !activeSigner?.signature_url && !resolvingQr)

  useEffect(() => {
    let active = true
    if (!qrVerifyUrl) {
      setQrDataUrl(null)
      return () => {
        active = false
      }
    }
    void QRCode.toDataURL(qrVerifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 192,
      color: {
        dark: '#063A5E',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl(null)
      })
    return () => {
      active = false
    }
  }, [qrVerifyUrl])

  const displayName = (activeSigner?.signer_name || vendorName || 'Pemilik / Owner').trim()
  const baseRole = (activeSigner?.signer_role_label || 'Pemilik / Owner').trim()
  const isFallbackOwner =
    Boolean(activeSigner?.is_fallback_owner) ||
    activeSigner?.signature_status === 'fallback_owner'
  const displayRole =
    isFallbackOwner && !baseRole.toLowerCase().includes('owner')
      ? `${baseRole} (Owner)`
      : baseRole
  const placeLabel = (city || '').trim() || 'Indonesia'
  const dateText = (dateLabel || '').trim() || defaultTodayId()

  return (
    <div
      data-testid="a4-formal-signature-block"
      className={`mt-5 flex justify-end break-inside-avoid [break-inside:avoid] ${className}`}
    >
      <div className="w-[244px] rounded-[12px] border border-[#C6DDF0] bg-[#FAFDFE] px-3.5 py-2.5 text-center">
        <p className="text-[10.5px] font-medium text-[#4A6A7C]">
          {placeLabel}, {dateText}
        </p>
        <p className="mt-0.5 text-[11px] font-extrabold text-[#063A5E]">
          Mengetahui / Disahkan oleh,
        </p>

        <div className="my-2 flex min-h-[96px] flex-col items-center justify-center">
          {qrDataUrl && !isMissingSignature ? (
            <>
              <div className="rounded-[10px] border border-[#2EC5E6] bg-white p-1.5 shadow-[0_2px_8px_rgba(10,110,189,0.08)]">
                <img
                  src={qrDataUrl}
                  alt={`QR Tanda Tangan Terenkripsi ${displayName}`}
                  data-testid="a4-signature-qr-img"
                  className="h-[82px] w-[82px] object-contain"
                />
              </div>
              <p className="mt-1 text-[9.5px] font-extrabold tracking-wide text-[#0A6EBD]">
                {isFallbackOwner
                  ? 'TTD Owner (Fallback) · Terenkripsi'
                  : 'TTD Digital Terenkripsi'}
              </p>
              <p className="text-[9px] font-medium text-[#4A6A7C]">
                Scan QR untuk cek keaslian dokumen
              </p>
              {verifyRelPath && (
                <Link
                  to={verifyRelPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="a4-signature-verify-link"
                  className="mt-1 inline-flex min-h-[26px] items-center rounded-full border border-[#0A6EBD]/30 bg-[#E6F4FB] px-2.5 text-[9.5px] font-bold text-[#0A6EBD] hover:bg-[#D4ECFA] print:hidden"
                >
                  Cek Keaslian QR
                </Link>
              )}
            </>
          ) : isMissingSignature ? (
            <div
              data-testid="a4-signature-missing-alert"
              className="w-full rounded-[10px] border border-dashed border-[#DC2626]/45 bg-[#FEF2F2] px-2.5 py-2 text-center"
            >
              <p className="text-[10.5px] font-extrabold text-[#DC2626]">
                Tanda Tangan Belum Diatur
              </p>
              <p className="mt-0.5 text-[9.5px] leading-snug text-[#7F1D1D]">
                QR pengesahan belum aktif karena TTD Owner/Staf kosong.
              </p>
              <Link
                to="/app/settings/profile"
                data-testid="a4-signature-setup-link"
                className="mt-1.5 inline-flex min-h-[30px] items-center justify-center rounded-[8px] bg-[#0A6EBD] px-2.5 text-[10px] font-bold text-white hover:bg-[#063A5E] print:hidden"
              >
                Atur di Setting
              </Link>
            </div>
          ) : (
            <div className="flex h-[84px] w-[180px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[#94B4C7] bg-white px-2">
              <p className="text-[10px] font-bold text-[#063A5E]">
                {resolvingQr ? 'Menyiapkan QR Terenkripsi...' : 'QR Tanda Tangan Terenkripsi'}
              </p>
              <p className="mt-0.5 text-[9px] text-[#5B7A8C]">
                Silakan cetak atau ekspor PDF A4
              </p>
            </div>
          )}
        </div>

        <div className="mx-3 border-b border-[#0A6EBD]" />
        <p className="mt-1 text-[11.5px] font-extrabold text-[#063A5E]">{displayName}</p>
        <p className="text-[10px] font-bold text-[#0A6EBD]">{displayRole}</p>
      </div>
    </div>
  )
}
