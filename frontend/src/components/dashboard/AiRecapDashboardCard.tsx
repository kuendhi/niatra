import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  generateAiRecap,
  getAiRecapStatus,
  type AiRecapStatusDto,
} from '../../services/aiRecapService'

function formatRecapTime(raw?: string | null): string {
  if (!raw) return '-'
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
}

export function AiRecapDashboardCard() {
  const [statusData, setStatusData] = useState<AiRecapStatusDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const loadStatus = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getAiRecapStatus()
      setStatusData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status Rekap AI gagal dimuat.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function handleGenerate() {
    if (generating || !statusData?.can_generate) return
    setGenerating(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const item = await generateAiRecap()
      setSuccessMsg(`Rekapitulasi AI ke-${item.run_sequence} hari ini berhasil dibuat & disimpan.`)
      await loadStatus()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat Rekapitulasi AI.')
    } finally {
      setGenerating(false)
    }
  }

  const latest = statusData?.latest_recap ?? null
  const isConnected = statusData?.is_connected ?? false
  const usedToday = statusData?.used_today ?? 0
  const maxQuota = statusData?.max_daily_quota ?? 3
  const remainingQuota = statusData?.remaining_quota ?? Math.max(0, maxQuota - usedToday)

  return (
    <section
      data-testid="dashboard-ai-recap-card"
      className="pond-card flex flex-col gap-2.5 border border-[#0A6EBD]/30 bg-white p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
              AI REKAP
            </span>
            <h2 className="text-[14.5px] font-extrabold text-[#063A5E] lg:text-[16px]">
              Rekapitulasi Kegiatan Hari Ini (AI)
            </h2>
            {statusData && (
              <span
                data-testid="ai-recap-quota-badge"
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                  isConnected
                    ? remainingQuota > 0
                      ? 'bg-[#D9F0FB] text-[#0A6EBD]'
                      : 'bg-[#FEF3C7] text-[#B45309]'
                    : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                {isConnected ? `Sisa ${remainingQuota}/${maxQuota} hari ini` : 'Belum Terkoneksi'}
              </span>
            )}
          </div>
          <p className="pond-meta mt-0.5 text-[#5B7A8C]">
            Analisa otomatis terpecah dari fakta database hari ini (maksimal 3x/hari agar hemat token).
          </p>
        </div>

        <Link
          to="/app/ai-recaps"
          data-testid="ai-recap-log-link"
          className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px] font-bold text-[#0A6EBD]"
        >
          Log Rekapitulasi &rarr;
        </Link>
      </div>

      {errorMsg && (
        <div className="rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-[10px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
          {successMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-[12px] bg-[#EFF8FD] px-3 py-3 text-center text-[12px] text-[#5B7A8C]">
          Memeriksa koneksi API AI &amp; kuota hari ini...
        </div>
      ) : !isConnected ? (
        <div
          data-testid="ai-recap-disconnected-box"
          className="flex flex-col gap-2 rounded-[12px] border border-[#F59E0B]/40 bg-[#FEF3C7]/60 p-3 text-[12px] text-[#92400E]"
        >
          <p className="font-bold text-[#B45309]">
            {statusData?.connection_message ||
              'API AI belum terkoneksi. Hubungkan API Key AI di Pengaturan Vendor agar fitur Rekapitulasi Harian dapat digunakan.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/app/settings/profile"
              className="pond-btn-primary inline-flex min-h-[38px] items-center px-3.5 text-[12px] font-extrabold"
            >
              Atur API AI di Pengaturan
            </Link>
            <Link
              to="/app/ai-recaps"
              className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px] font-bold"
            >
              Buka Log Rekapitulasi
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/40 bg-[#EFF8FD] px-3 py-2.5">
            <div className="text-[12px] text-[#0B2A3F]">
              <p className="font-bold text-[#063A5E]">
                Terhubung: {(statusData?.ai_provider || 'AI').toUpperCase()}
                {statusData?.ai_model ? ` (${statusData.ai_model})` : ''}
              </p>
              <p className="text-[11px] text-[#5B7A8C]">
                {remainingQuota > 0
                  ? `Terpakai ${usedToday}/${maxQuota} kali hari ini. Klik tombol untuk analisa terbaru.`
                  : `Batas maksimal ${maxQuota} kali hari ini sudah tercapai. Buka arsip log tersimpan.`}
              </p>
            </div>

            <button
              type="button"
              disabled={generating || remainingQuota <= 0}
              onClick={() => void handleGenerate()}
              data-testid="ai-recap-generate-btn"
              className="pond-btn-primary min-h-[42px] px-4 text-[12.5px] font-extrabold disabled:opacity-55"
            >
              {generating
                ? 'Menganalisa...'
                : remainingQuota <= 0
                  ? `Kuota ${maxQuota}/${maxQuota} Penuh`
                  : 'Buat Rekap Hari Ini'}
            </button>
          </div>

          {latest && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-[#5B7A8C]">
                <span className="font-extrabold text-[#0A6EBD]">
                  Hasil Terakhir: Rekap ke-{latest.run_sequence} ({latest.recap_date})
                </span>
                <span>{formatRecapTime(latest.created_at)}</span>
              </div>

              {latest.summary_text && (
                <p className="rounded-[10px] border border-[#0A6EBD]/20 bg-[#E6F4FB] px-3 py-2 text-[12.5px] font-bold text-[#063A5E]">
                  {latest.summary_text}
                </p>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                    1. Penjualan &amp; Transaksi
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                    {latest.insights_json.sales_insight}
                  </p>
                </div>

                <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                    2. Pemasukan, Kas &amp; Pengeluaran
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                    {latest.insights_json.cashflow_insight}
                  </p>
                </div>

                <div className="rounded-[12px] border border-[#F59E0B]/35 bg-[#FEF3C7]/40 p-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#B45309]">
                    3. Piutang &amp; Jatuh Tempo
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                    {latest.insights_json.receivables_insight}
                  </p>
                </div>

                <div className="rounded-[12px] border border-[#063A5E]/25 bg-[#D9F0FB]/55 p-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#063A5E]">
                    4. Saran Praktis untuk Petani
                  </p>
                  <p className="mt-1 text-[12px] leading-snug text-[#063A5E]">
                    {latest.insights_json.farmer_advice}
                  </p>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
