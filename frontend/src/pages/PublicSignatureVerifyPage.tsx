import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../services/api'
import { verifyPublicSignatureQr } from '../services/signatureService'
import type { PublicSignatureVerifyResponseDto } from '../types/niatra'

export function PublicSignatureVerifyPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const tokenParam = (searchParams.get('token') || '').trim()

  const [loading, setLoading] = useState(Boolean(tokenParam))
  const [result, setResult] = useState<PublicSignatureVerifyResponseDto | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [manualToken, setManualToken] = useState(tokenParam)

  useEffect(() => {
    setManualToken(tokenParam)
    if (!tokenParam) {
      setLoading(false)
      setResult(null)
      setErrorMsg(null)
      return
    }

    let active = true
    setLoading(true)
    setErrorMsg(null)
    void verifyPublicSignatureQr(tokenParam)
      .then((res) => {
        if (!active) return
        setResult(res)
      })
      .catch((err) => {
        if (!active) return
        setResult(null)
        setErrorMsg(
          err instanceof ApiError
            ? err.message
            : 'Gagal memeriksa kode QR tanda tangan. Coba muat ulang beberapa saat lagi.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [tokenParam])

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault()
    const clean = manualToken.trim()
    if (!clean) return
    navigate(`/verify-signature?token=${encodeURIComponent(clean)}`)
  }

  const isVerifiedOfficial = Boolean(result?.valid && result?.status === 'valid')
  const isMissingSignature = result?.status === 'missing_signature'

  return (
    <div className="min-h-screen bg-[#E6F4FB] px-3 py-5 text-[#0B2A3F] sm:px-6 sm:py-8">
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-4">
        {/* Header Tema Biru Kolam */}
        <header className="pond-hero rounded-[20px] p-4 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[11px] font-extrabold tracking-wide text-white">
              NIATRA · VERIFIKASI RESMI QR
            </span>
            <Link
              to="/"
              className="inline-flex min-h-[38px] items-center rounded-full border border-white/30 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25"
            >
              Beranda Niatra
            </Link>
          </div>
          <h1 className="mt-3 text-[20px] font-extrabold leading-snug text-white sm:text-[24px]">
            Pemeriksaan Keaslian Tanda Tangan Dokumen
          </h1>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#D8EFFA] sm:text-[13.5px]">
            Halaman publik untuk memastikan nota, kuitansi, atau dokumen PDF benar-benar diterbitkan secara resmi dan terlindungi enkripsi server.
          </p>
        </header>

        {/* Loading State */}
        {loading && (
          <section
            data-testid="verify-signature-loading"
            className="pond-card rounded-[18px] border border-[#C6DDF0] bg-white p-5 text-center"
          >
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-[#E6F4FB] border-t-[#0A6EBD]" />
            <p className="mt-3 text-[14px] font-extrabold text-[#063A5E]">
              Memeriksa Keaslian Kode QR...
            </p>
            <p className="mt-1 text-[12px] text-[#4A6A7C]">
              Sedang mendekripsi token tanda tangan digital dengan kunci keamanan Niatra.
            </p>
          </section>
        )}

        {/* Tanpa Parameter Token */}
        {!loading && !tokenParam && !result && (
          <section
            data-testid="verify-signature-empty"
            className="pond-card rounded-[18px] border border-[#C6DDF0] bg-white p-4 sm:p-6"
          >
            <h2 className="text-[16px] font-extrabold text-[#063A5E]">
              Belum Ada Kode QR yang Dipindai
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[#47677A]">
              Silakan arahkan kamera HP Anda ke kode QR pada kuitansi, penawaran harga, atau file PDF A4 dari Niatra untuk memeriksa keasliannya secara otomatis.
            </p>

            <form onSubmit={handleManualSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Atau tempel kode token verifikasi QR di sini..."
                className="pond-input min-h-[44px] flex-1 bg-[#FAFDFE] text-[13px]"
              />
              <button
                type="submit"
                className="pond-btn-primary min-h-[44px] px-5 text-[13px] font-extrabold"
              >
                Periksa Token
              </button>
            </form>
          </section>
        )}

        {/* Hasil Terverifikasi Sah / Resmi / Terenkripsi */}
        {!loading && result && isVerifiedOfficial && (
          <section
            data-testid="verify-signature-valid"
            className="pond-card overflow-hidden rounded-[20px] border-2 border-[#0A6EBD] bg-white shadow-[var(--shadow-card)]"
          >
            <div className="border-b border-[#D6EBF7] bg-[#EFF8FD] p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[#0A6EBD] text-white shadow-sm">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-7 w-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 3 4 7v5c0 5 3.4 9.4 8 10.5 4.6-1.1 8-5.5 8-10.5V7l-8-4Z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex rounded-full bg-[#0A6EBD] px-3 py-0.5 text-[10.5px] font-extrabold tracking-wide text-white">
                    {result.verification_badge || 'TANDA TANGAN RESMI & SAH (TERENKRIPSI)'}
                  </span>
                  <h2 className="mt-1.5 text-[18px] font-extrabold text-[#063A5E]">
                    Dokumen Asli &amp; Sah Secara Sistem
                  </h2>
                </div>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-[#0B2A3F]">
                {result.message}
              </p>

              {/* Pilar Keamanan 3 Lapis */}
              <div className="mt-3 flex flex-wrap gap-2">
                {result.is_official && (
                  <span className="rounded-full border border-[#0A6EBD]/25 bg-white px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                    Resmi Terdaftar
                  </span>
                )}
                {result.is_legal && (
                  <span className="rounded-full border border-[#0A6EBD]/25 bg-white px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                    Sah Berlaku
                  </span>
                )}
                {result.is_encrypted && (
                  <span className="rounded-full border border-[#2EC5E6] bg-[#E6F4FB] px-3 py-1 text-[11px] font-extrabold text-[#0A6EBD]">
                    Terenkripsi Server
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5">
              <div className="rounded-[12px] border border-[#D6EBF7] bg-[#FAFDFE] p-3">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#4A6A7C]">
                  Penandatangan Resmi
                </p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E]">
                  {result.signer_name || 'Pemilik / Owner'}
                </p>
                <p className="text-[12px] font-bold text-[#0A6EBD]">
                  {result.signer_role_label || 'Pemilik Usaha'}
                </p>
                {result.is_fallback_owner && (
                  <p className="mt-1.5 inline-block rounded-full bg-[#E6F4FB] px-2.5 py-0.5 text-[10.5px] font-bold text-[#0A6EBD]">
                    Pengesahan Otomatis TTD Owner (Fallback)
                  </p>
                )}
              </div>

              <div className="rounded-[12px] border border-[#D6EBF7] bg-[#FAFDFE] p-3">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#4A6A7C]">
                  Penerbit / Nama Usaha
                </p>
                <p className="mt-1 text-[15px] font-extrabold text-[#063A5E]">
                  {result.business_name || 'Usaha Terdaftar Niatra'}
                </p>
                {result.outlet_name && (
                  <p className="text-[12px] font-semibold text-[#355E78]">
                    Outlet / Cabang: {result.outlet_name}
                  </p>
                )}
              </div>

              <div className="rounded-[12px] border border-[#D6EBF7] bg-[#FAFDFE] p-3">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#4A6A7C]">
                  Detail Dokumen
                </p>
                <p className="mt-1 text-[13.5px] font-extrabold text-[#063A5E]">
                  {result.document_type_label || 'Dokumen Resmi'}
                </p>
                <p className="mt-0.5 font-mono text-[13px] font-bold text-[#0A6EBD]">
                  No: {result.document_number || '-'}
                </p>
              </div>

              <div className="rounded-[12px] border border-[#D6EBF7] bg-[#FAFDFE] p-3">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#4A6A7C]">
                  Waktu Pengesahan
                </p>
                <p className="mt-1 text-[13px] font-bold text-[#063A5E]">
                  Tanggal Dokumen: {result.document_date || '-'}
                </p>
                <p className="mt-0.5 text-[12px] font-medium text-[#355E78]">
                  Terenkripsi: {result.signed_at_wib || '-'}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Token Dikenali Tapi Pemilik Usaha Belum Mengatur Tanda Tangan */}
        {!loading && result && isMissingSignature && (
          <section
            data-testid="verify-signature-missing"
            className="pond-card rounded-[18px] border-2 border-[#DC2626]/45 bg-white p-4 sm:p-5"
          >
            <span className="inline-flex rounded-full bg-[#FEE2E2] px-3 py-1 text-[11px] font-extrabold text-[#DC2626]">
              {result.verification_badge || 'TANDA TANGAN BELUM DIATUR'}
            </span>
            <h2 className="mt-2 text-[17px] font-extrabold text-[#063A5E]">
              Pengesahan Dokumen Belum Lengkap
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#47677A]">
              {result.message}
            </p>
            <div className="mt-3 rounded-[12px] border border-[#FEE2E2] bg-[#FEF2F2] p-3 text-[12.5px] text-[#7F1D1D]">
              <p>
                Usaha: <strong>{result.business_name || '-'}</strong> · Dokumen:{' '}
                <strong className="font-mono">{result.document_number || '-'}</strong>
              </p>
              <p className="mt-1">
                Pemilik usaha dapat mengatur tanda tangan digital melalui menu{' '}
                <strong>Pengaturan → Profil Usaha</strong> atau{' '}
                <strong>Pengaturan → Daftar Tim</strong>.
              </p>
            </div>
          </section>
        )}

        {/* QR Tidak Valid / Error */}
        {!loading && ((result && !isVerifiedOfficial && !isMissingSignature) || errorMsg) && (
          <section
            data-testid="verify-signature-invalid"
            className="pond-card rounded-[18px] border-2 border-[#DC2626]/45 bg-white p-4 sm:p-5"
          >
            <span className="inline-flex rounded-full bg-[#FEE2E2] px-3 py-1 text-[11px] font-extrabold text-[#DC2626]">
              {result?.verification_badge || 'QR TIDAK VALID'}
            </span>
            <h2 className="mt-2 text-[17px] font-extrabold text-[#063A5E]">
              Kode QR Tidak Dapat Diverifikasi
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#7F1D1D]">
              {result?.message ||
                errorMsg ||
                'Kode QR tanda tangan tidak dikenali, terpotong, atau telah dimodifikasi di luar sistem.'}
            </p>
          </section>
        )}

        {/* Footer Aksi Navigasi Publik */}
        <footer className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#C6DDF0] bg-white/90 px-4 py-3 text-[12px] text-[#4A6A7C]">
          <span>Verifikasi Publik Terenkripsi · Niatra ERP</span>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/marketplace"
              className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12px] font-bold text-[#0A6EBD] hover:bg-[#D4ECFA]"
            >
              Lihat Marketplace Koi
            </Link>
            <Link
              to="/login"
              className="pond-btn-primary inline-flex min-h-[44px] items-center px-4 text-[12px] font-extrabold text-white"
            >
              Masuk Pemilik Usaha
            </Link>
          </div>
        </footer>
      </div>
    </div>
  )
}
