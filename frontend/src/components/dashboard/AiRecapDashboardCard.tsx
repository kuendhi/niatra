import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../stores/authStore'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import {
  generateAiRecap,
  getAiRecapStatus,
  type AiRecapItemDto,
  type AiRecapStatusDto,
  type AiRecapType,
} from '../../services/aiRecapService'
import { formatTanggalId, formatTanggalJamId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { AiRecapA4Print } from '../AiRecapA4Print'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'

function formatRecapTime(raw?: string | null): string {
  return formatTanggalJamId(raw)
}

function AccordionChevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  )
}

export function AiRecapDashboardCard() {
  const { user } = useAuth()
  const aiAdviceHeading = getBusinessModeConfig(user?.tenant?.business_mode).menuLabels
    .aiAdviceHeading
  const [statusData, setStatusData] = useState<AiRecapStatusDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [generatingType, setGeneratingType] = useState<AiRecapType | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [printRecap, setPrintRecap] = useState<AiRecapItemDto | null>(null)
  const [dailyInsightOpen, setDailyInsightOpen] = useState(false)
  const [spendingInsightOpen, setSpendingInsightOpen] = useState(false)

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

  async function handleGenerate(recapType: AiRecapType) {
    if (generatingType || !statusData?.can_generate) return
    setGeneratingType(recapType)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const item = await generateAiRecap(recapType)
      const label =
        recapType === 'spending_expansion'
          ? 'Analisa Belanja Aman & Ekspansi'
          : 'Rekap Kegiatan Harian'
      setSuccessMsg(`${label} ke-${item.run_sequence} hari ini berhasil dibuat & disimpan.`)
      await loadStatus()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat analisa AI.')
    } finally {
      setGeneratingType(null)
    }
  }

  const latestDaily = statusData?.latest_daily_recap ?? null
  const latestSpending = statusData?.latest_spending_recap ?? null
  const isConnected = statusData?.is_connected ?? false
  const usedToday = statusData?.used_today ?? 0
  const maxQuota = statusData?.max_daily_quota ?? 3
  const remainingQuota = statusData?.remaining_quota ?? Math.max(0, maxQuota - usedToday)

  return (
    <section
      data-testid="dashboard-ai-recap-card"
      className="pond-card anim-panel-enter flex flex-col gap-2.5 border border-[#0A6EBD]/30 bg-white p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
              AI REKAP
            </span>
            <h2 className="text-[14.5px] font-extrabold text-[#063A5E] lg:text-[16px]">
              Insight AI Harian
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
            Pilih tombol insight terpisah sesuai kebutuhan agar hemat token (kuota gabungan maks 3x/hari).
          </p>
        </div>

        <Link
          to="/app/ai-recaps"
          data-testid="ai-recap-log-link"
          className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3 text-[12px] font-bold text-[#0A6EBD]"
        >
          Log &amp; Cetak A4 &rarr;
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
        <CardLoadingSkeleton
          variant="detail"
          rows={2}
          wrapped={false}
          label="Memeriksa API AI..."
          className="rounded-[12px] bg-[#EFF8FD] p-3"
        />
      ) : !isConnected ? (
        <div
          data-testid="ai-recap-disconnected-box"
          className="flex flex-col gap-2.5 rounded-[12px] border border-[#F59E0B]/40 bg-[#FEF3C7]/60 p-3 text-[12px] text-[#92400E]"
        >
          <p className="font-bold text-[#B45309]">
            {statusData?.connection_message ||
              'API AI belum terkoneksi. Aktifkan & hubungkan API Key AI di Pengaturan Vendor agar Insight Harian dan Belanja & Ekspansi dapat dibuat.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled
              className="pond-btn-primary min-h-[38px] px-3 text-[12px] opacity-45"
            >
              Insight Rekap Hari Ini
            </button>
            <button
              type="button"
              disabled
              className="pond-btn-secondary min-h-[38px] px-3 text-[12px] opacity-55"
            >
              Insight Belanja &amp; Ekspansi
            </button>
            <Link
              to="/app/settings/profile"
              className="pond-btn-primary anim-bounce-btn inline-flex min-h-[38px] items-center px-3.5 text-[12px] font-extrabold"
            >
              Atur API AI di Pengaturan
            </Link>
            <Link
              to="/app/ai-recaps"
              className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[38px] items-center px-3 text-[12px] font-bold"
            >
              Buka Log
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Baris 2 Tombol Insight Terpisah (Hemat Token) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/40 bg-[#EFF8FD] px-3 py-2.5">
            <div className="text-[12px] text-[#0B2A3F]">
              <p className="font-bold text-[#063A5E]">
                Terhubung: {(statusData?.ai_provider || 'AI').toUpperCase()}
                {statusData?.ai_model ? ` (${statusData.ai_model})` : ''}
              </p>
              <p className="text-[11px] text-[#5B7A8C]">
                {remainingQuota > 0
                  ? `Terpakai ${usedToday}/${maxQuota} kali hari ini. Pilih analisa spesifik:`
                  : `Batas maksimal ${maxQuota} kali hari ini tercapai. Buka arsip log atau cetak A4.`}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(generatingType) || remainingQuota <= 0}
                onClick={() => void handleGenerate('daily_summary')}
                data-testid="ai-recap-generate-btn"
                className="pond-btn-primary anim-bounce-btn min-h-[44px] px-3.5 text-[12px] font-extrabold disabled:opacity-55"
              >
                {generatingType === 'daily_summary'
                  ? 'Menganalisa...'
                  : 'Insight Rekap Hari Ini'}
              </button>
              <button
                type="button"
                disabled={Boolean(generatingType) || remainingQuota <= 0}
                onClick={() => void handleGenerate('spending_expansion')}
                data-testid="ai-spending-generate-btn"
                className="anim-bounce-btn min-h-[44px] rounded-[12px] border border-[#063A5E] bg-[#063A5E] px-3.5 text-[12px] font-extrabold text-white hover:bg-[#0A6EBD] disabled:opacity-55"
              >
                {generatingType === 'spending_expansion'
                  ? 'Menganalisa...'
                  : 'Insight Belanja & Ekspansi'}
              </button>
            </div>
          </div>

          {/* Hasil Analisa Belanja Aman & Ekspansi (Accordion Toggle Ringkas) */}
          {latestSpending && latestSpending.spending_meta && (
            <div
              data-testid="dashboard-ai-spending-box"
              className="overflow-hidden rounded-[12px] border border-[#0A6EBD]/35 bg-[#EFF8FD]"
            >
              <button
                type="button"
                aria-expanded={spendingInsightOpen}
                onClick={() => setSpendingInsightOpen((prev) => !prev)}
                data-testid="ai-spending-accordion-toggle"
                className={`flex min-h-[48px] w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition ${
                  spendingInsightOpen ? 'bg-[#D9F0FB]/70' : 'hover:bg-[#E6F4FB]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-[#063A5E] px-2 py-0.5 text-[10px] font-extrabold text-white">
                      BELANJA &amp; EKSPANSI &bull; KE-{latestSpending.run_sequence}
                    </span>
                    <span className="text-[12.5px] font-extrabold text-[#063A5E]">
                      Batas Aman: {formatRupiah(latestSpending.spending_meta.max_safe_spend_amount)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] font-semibold text-[#5B7A8C]">
                    {latestSpending.spending_meta.stance_label} &bull; Ketuk untuk{' '}
                    {spendingInsightOpen ? 'menutup' : 'lihat'} rincian
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-[#0A6EBD]">
                  <span className="text-[11px] font-extrabold">
                    {spendingInsightOpen ? 'Tutup' : 'Buka'}
                  </span>
                  <AccordionChevron open={spendingInsightOpen} />
                </div>
              </button>

              {spendingInsightOpen && (
                <div
                  data-testid="ai-spending-accordion-body"
                  className="flex flex-col gap-2 border-t border-[#0A6EBD]/20 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11.5px] font-bold text-[#5B7A8C]">
                        Rekomendasi Belanja Maksimal Dana Aman
                      </p>
                      <p className="text-[19px] font-extrabold text-[#063A5E] lg:text-[22px]">
                        {formatRupiah(latestSpending.spending_meta.max_safe_spend_amount)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                          latestSpending.spending_meta.stance_code === 'HOLD_SPENDING'
                            ? 'bg-[#FEE2E2] text-[#DC2626]'
                            : latestSpending.spending_meta.stance_code === 'CAUTIOUS_LIMITED'
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : 'bg-[#0A6EBD] text-white'
                        }`}
                      >
                        {latestSpending.spending_meta.stance_label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPrintRecap(latestSpending)}
                        className="pond-btn-secondary min-h-[38px] px-3 text-[11.5px]"
                      >
                        Cetak A4
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                      <p className="text-[11px] font-extrabold text-[#0A6EBD]">
                        Alasan Belanja / Tidak Belanja
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-[#0B2A3F]">
                        {latestSpending.spending_meta.spend_decision_stance}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                      <p className="text-[11px] font-extrabold text-[#063A5E]">
                        Strategi Belanja Aman &amp; Jaga Portofolio
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-[#0B2A3F]">
                        {latestSpending.spending_meta.safe_shopping_strategy}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5 sm:col-span-2">
                      <p className="text-[11px] font-extrabold text-[#0A6EBD]">
                        Analisa Peluang Ekspansi Bisnis
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-[#0B2A3F]">
                        {latestSpending.spending_meta.expansion_analysis}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Hasil Rekap Kegiatan Harian Terbaru (Accordion Toggle Ringkas) */}
          {latestDaily && (
            <div
              data-testid="dashboard-ai-daily-box"
              className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[#EFF8FD]"
            >
              <button
                type="button"
                aria-expanded={dailyInsightOpen}
                onClick={() => setDailyInsightOpen((prev) => !prev)}
                data-testid="ai-daily-insight-accordion-toggle"
                className={`flex min-h-[48px] w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition ${
                  dailyInsightOpen ? 'bg-[#D9F0FB]/70' : 'hover:bg-[#E6F4FB]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                      INSIGHT HARIAN &bull; KE-{latestDaily.run_sequence}
                    </span>
                    <span className="text-[12.5px] font-extrabold text-[#063A5E]">
                      Rekap Harian ({formatTanggalId(latestDaily.recap_date)})
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] font-semibold text-[#5B7A8C]">
                    Dibuat {formatRecapTime(latestDaily.created_at)} &bull; Ketuk untuk{' '}
                    {dailyInsightOpen ? 'menutup' : 'buka'} ringkasan &amp; saran
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-[#0A6EBD]">
                  <span className="text-[11px] font-extrabold">
                    {dailyInsightOpen ? 'Tutup' : 'Buka'}
                  </span>
                  <AccordionChevron open={dailyInsightOpen} />
                </div>
              </button>

              {dailyInsightOpen && (
                <div
                  data-testid="ai-daily-insight-accordion-body"
                  className="flex flex-col gap-2 border-t border-[var(--border)] bg-white p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-[#5B7A8C]">
                    <span className="font-extrabold text-[#0A6EBD]">
                      Rekap Harian: ke-{latestDaily.run_sequence} ({formatTanggalId(latestDaily.recap_date)}) &bull;{' '}
                      {formatRecapTime(latestDaily.created_at)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPrintRecap(latestDaily)}
                      className="min-h-[36px] rounded-[8px] px-2 font-extrabold text-[#063A5E] hover:bg-[#EFF8FD] hover:underline"
                    >
                      Cetak A4 &rarr;
                    </button>
                  </div>

                  {latestDaily.summary_text && (
                    <p className="rounded-[10px] border border-[#0A6EBD]/20 bg-[#E6F4FB] px-3 py-2 text-[12.5px] font-bold text-[#063A5E]">
                      {latestDaily.summary_text}
                    </p>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                        1. Penjualan &amp; Transaksi
                      </p>
                      <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                        {latestDaily.insights_json.sales_insight}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                        2. Pemasukan, Kas &amp; Pengeluaran
                      </p>
                      <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                        {latestDaily.insights_json.cashflow_insight}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[#F59E0B]/35 bg-[#FEF3C7]/40 p-2.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#B45309]">
                        3. Piutang &amp; Jatuh Tempo
                      </p>
                      <p className="mt-1 text-[12px] leading-snug text-[#0B2A3F]">
                        {latestDaily.insights_json.receivables_insight}
                      </p>
                    </div>

                    <div className="rounded-[12px] border border-[#063A5E]/25 bg-[#D9F0FB]/55 p-2.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#063A5E]">
                        {aiAdviceHeading}
                      </p>
                      <p className="mt-1 text-[12px] leading-snug text-[#063A5E]">
                        {latestDaily.insights_json.farmer_advice}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <AiRecapA4Print
        open={printRecap !== null}
        recap={printRecap}
        onClose={() => setPrintRecap(null)}
      />
    </section>
  )
}
