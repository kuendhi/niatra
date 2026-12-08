import { useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Link } from 'react-router-dom'
import {
  clearSignatureQrMemo,
  getSettingsSignatureOverview,
  issueSignatureQrToken,
  resolveSignatureQrUrl,
  resolveSignatureVerifyRelativePath,
} from '../services/signatureService'
import type {
  SignatureOverviewResponseDto,
  SignatureQrTokenResponseDto,
} from '../types/niatra'
import { resolveMediaUrl } from '../utils/media'

interface SignatureQrSettingsCardProps {
  refreshTrigger?: number
  showTeamLink?: boolean
  showProfileLink?: boolean
  onSelectOwnerScroll?: () => void
  onSelectStaffById?: (userPublicId: string) => void
  dataTestId?: string
}

export function SignatureQrSettingsCard({
  refreshTrigger = 0,
  showTeamLink = false,
  showProfileLink = false,
  onSelectOwnerScroll,
  onSelectStaffById,
  dataTestId = 'signature-qr-settings-card',
}: SignatureQrSettingsCardProps) {
  const [overview, setOverview] = useState<SignatureOverviewResponseDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedStaffId, setSelectedStaffId] = useState<string>('')
  const [previewRes, setPreviewRes] = useState<SignatureQrTokenResponseDto | null>(null)
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string | null>(null)
  const [generatingPreview, setGeneratingPreview] = useState(false)

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      clearSignatureQrMemo()
      const data = await getSettingsSignatureOverview()
      setOverview(data)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat status tanda tangan QR usaha.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview, refreshTrigger])

  const generatePreviewQr = useCallback(async (staffPublicId: string) => {
    setGeneratingPreview(true)
    try {
      const todayIso = new Date().toISOString().slice(0, 10)
      const res = await issueSignatureQrToken({
        doc_type: 'customer_invoice',
        doc_number: 'PRATINJAU-QR-001',
        doc_date: todayIso,
        staff_user_public_id: staffPublicId || null,
      })
      setPreviewRes(res)
      const targetUrl = resolveSignatureQrUrl(res.signer_info) || res.qr_verify_url
      if (targetUrl) {
        const dataUrl = await QRCode.toDataURL(targetUrl, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: 220,
          color: { dark: '#063A5E', light: '#FFFFFF' },
        })
        setPreviewQrDataUrl(dataUrl)
      } else {
        setPreviewQrDataUrl(null)
      }
    } catch {
      setPreviewRes(null)
      setPreviewQrDataUrl(null)
    } finally {
      setGeneratingPreview(false)
    }
  }, [])

  useEffect(() => {
    if (overview) {
      void generatePreviewQr(selectedStaffId)
    }
  }, [overview, selectedStaffId, generatePreviewQr])

  const verifyPath = resolveSignatureVerifyRelativePath(previewRes?.signer_info ?? null)
  const ownerThumb = resolveMediaUrl(overview?.owner_signature_url)

  return (
    <section
      data-testid={dataTestId}
      className="pond-card anim-panel-enter flex flex-col gap-3 border border-[#0A6EBD]/30 bg-white p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
              Pengesahan QR Tanda Tangan Terenkripsi
            </h2>
            {overview && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                  overview.missing_signature
                    ? 'bg-[#FEE2E2] text-[#DC2626]'
                    : 'bg-[#E6F4FB] text-[#0A6EBD]'
                }`}
              >
                {overview.missing_signature
                  ? 'Perlu Atur Tanda Tangan'
                  : 'QR Terenkripsi Siap'}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            Saat mencetak nota atau PDF A4, tanda tangan basah otomatis dikonversi menjadi kode QR aman agar tidak mudah disalahgunakan & bisa dicek keasliannya.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {showTeamLink && (
            <Link
              to="/app/settings/team"
              className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12px] font-bold text-[#0A6EBD]"
            >
              Atur TTD Tim
            </Link>
          )}
          {showProfileLink && (
            <Link
              to="/app/settings/profile"
              className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12px] font-bold text-[#0A6EBD]"
            >
              Atur Tanda Tangan
            </Link>
          )}
        </div>
      </div>

      {loading && (
        <div className="rounded-[12px] border border-[var(--border)] bg-[#F5FAFD] p-3 text-[12px] font-semibold text-[#47677A]">
          Memeriksa status tanda tangan & generator QR terenkripsi...
        </div>
      )}

      {error && (
        <div className="rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
          {error}
        </div>
      )}

      {!loading && overview && (
        <>
          {/* Alert jika Owner belum mengatur tanda tangan sama sekali */}
          {overview.missing_signature ? (
            <div
              data-testid="signature-qr-missing-banner"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-[#DC2626]/40 bg-[#FEF2F2] p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-extrabold text-[#DC2626]">
                  Tanda Tangan Belum Diatur
                </p>
                <p className="mt-0.5 text-[11.5px] text-[#7F1D1D]">
                  {overview.setup_notice}
                </p>
              </div>
              {onSelectOwnerScroll ? (
                <button
                  type="button"
                  onClick={onSelectOwnerScroll}
                  className="min-h-[44px] rounded-[10px] bg-[#DC2626] px-3.5 text-[12px] font-extrabold text-white hover:bg-[#B91C1C]"
                >
                  Atur Tanda Tangan Sekarang
                </button>
              ) : (
                <Link
                  to="/app/settings/profile"
                  className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#DC2626] px-3.5 text-[12px] font-extrabold text-white hover:bg-[#B91C1C]"
                >
                  Atur TTD di Profil Usaha
                </Link>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#2EC5E6]/50 bg-[#E6F4FB]/70 p-2.5">
              <div className="flex items-center gap-2.5">
                {ownerThumb && (
                  <div className="flex h-[48px] w-[108px] shrink-0 items-center justify-center rounded-[8px] border border-[#0A6EBD]/25 bg-white p-1">
                    <img
                      src={ownerThumb}
                      alt="Pratinjau Tanda Tangan Usaha"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[12px] font-extrabold text-[#063A5E]">
                    Pengesahan Utama Usaha Aktif ({overview.owner_signer_name})
                  </p>
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Staf yang belum memiliki tanda tangan pribadi otomatis memakai pengesahan QR utama usaha.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Konverter / Uji Pratinjau QR Terenkripsi */}
          <div className="grid grid-cols-1 gap-3 rounded-[12px] border border-[var(--border)] bg-[#F5FAFD] p-3 md:grid-cols-[1fr_auto] md:items-center">
            <div className="space-y-2">
              <label className="block text-[11.5px] font-extrabold text-[#063A5E]">
                Uji Konversi TTD Menjadi QR Terenkripsi
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  data-testid="signature-qr-preview-select"
                  className="pond-input mt-1 min-h-[44px] bg-white text-[12.5px] font-semibold"
                >
                  <option value="">
                    Pengguna Saat Ini / Default Owner ({overview.owner_signer_name})
                  </option>
                  {overview.staff_signatures.map((st) => (
                    <option key={st.user_public_id} value={st.user_public_id}>
                      {st.full_name} —{' '}
                      {st.has_own_signature
                        ? 'Tanda Tangan Pribadi'
                        : st.missing_signature
                          ? 'Belum Ada TTD'
                          : 'Pengesahan Usaha'}
                    </option>
                  ))}
                </select>
              </label>

              {previewRes && (
                <div className="space-y-1 text-[11.5px] text-[#355E78]">
                  <p>
                    Penandatangan Dokumen:{' '}
                    <strong className="text-[#063A5E]">
                      {previewRes.signer_info.signer_name}
                    </strong>{' '}
                    ({previewRes.signer_info.signer_role_label})
                  </p>
                  <p>
                    Status QR:{' '}
                    <span className="font-bold text-[#0A6EBD]">
                      {previewRes.signature_status === 'ready'
                        ? 'Aktif (Tanda Tangan Pribadi Terenkripsi)'
                        : previewRes.signature_status === 'fallback_owner'
                          ? 'Aktif (Pengesahan QR Usaha Terenkripsi)'
                          : 'Belum Ada TTD (Menunggu Pengaturan Usaha)'}
                    </span>
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={generatingPreview}
                  onClick={() => void generatePreviewQr(selectedStaffId)}
                  data-testid="signature-qr-refresh-btn"
                  className="pond-btn-secondary min-h-[44px] px-3.5 text-[12px] font-bold text-[#0A6EBD]"
                >
                  {generatingPreview ? 'Menyusun QR...' : 'Buat Ulang Pratinjau QR'}
                </button>
                {verifyPath && (
                  <Link
                    to={verifyPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="signature-qr-test-verify-link"
                    className="pond-btn-primary inline-flex min-h-[44px] items-center px-3.5 text-[12px] font-extrabold text-white"
                  >
                    Uji Scan di Halaman Publik
                  </Link>
                )}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#C6DDF0] bg-white p-3 text-center">
              {previewQrDataUrl ? (
                <>
                  <img
                    src={previewQrDataUrl}
                    alt="Pratinjau QR Verifikasi Tanda Tangan"
                    data-testid="signature-qr-preview-img"
                    className="h-[116px] w-[116px] object-contain"
                  />
                  <p className="mt-1.5 text-[10px] font-extrabold text-[#063A5E]">
                    Pratinjau QR Dokumen
                  </p>
                  <p className="text-[9.5px] font-semibold text-[#0A6EBD]">
                    Terenkripsi &amp; Anti-Duplikasi
                  </p>
                </>
              ) : (
                <div className="flex h-[116px] w-[116px] items-center justify-center text-[11px] font-semibold text-[#5B7A8C]">
                  Memuat QR...
                </div>
              )}
            </div>
          </div>

          {/* Ringkasan Status TTD Tim */}
          {overview.staff_signatures.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-extrabold text-[#063A5E]">
                Status Tanda Tangan Seluruh Staf ({overview.staff_signatures.length} Orang)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {overview.staff_signatures.map((st) => (
                  <div
                    key={st.user_public_id}
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[#FAFDFE] px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-extrabold text-[#063A5E]">
                        {st.full_name}
                      </p>
                      <p className="truncate text-[10.5px] text-[var(--text-muted)]">
                        {st.role_label}
                        {st.branch_name ? ` · ${st.branch_name}` : ''}
                      </p>
                    </div>
                    {onSelectStaffById ? (
                      <button
                        type="button"
                        onClick={() => onSelectStaffById(st.user_public_id)}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${
                          st.has_own_signature
                            ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                            : st.missing_signature
                              ? 'bg-[#FEE2E2] text-[#DC2626]'
                              : 'bg-[#EFF8FD] text-[#063A5E]'
                        }`}
                      >
                        {st.has_own_signature
                          ? 'TTD Sendiri'
                          : st.missing_signature
                            ? 'Atur TTD'
                            : 'Pengesahan Usaha'}
                      </button>
                    ) : (
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          st.has_own_signature
                            ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                            : st.missing_signature
                              ? 'bg-[#FEE2E2] text-[#DC2626]'
                              : 'bg-[#EFF8FD] text-[#063A5E]'
                        }`}
                      >
                        {st.has_own_signature
                          ? 'TTD Sendiri'
                          : st.missing_signature
                            ? 'Belum Ada TTD'
                            : 'Pengesahan Usaha'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
