import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AiRecapA4Print } from '../components/AiRecapA4Print'
import { AppShell } from '../components/AppShell'
import {
  generateAiRecap,
  getAiRecapDetail,
  getAiRecapStatus,
  listAiRecaps,
  type AiRecapItemDto,
  type AiRecapStatusDto,
  type AiRecapType,
} from '../services/aiRecapService'
import { useAccess } from '../utils/access'
import { formatRupiah } from '../utils/formatters'

function formatDateTime(raw?: string | null): string {
  if (!raw) return '-'
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
}

type LogGroupFilter = 'all' | AiRecapType

export function AiRecapLogPage() {
  const { canAccess } = useAccess()
  const canViewFinance = canAccess('finance_sak', 'view')

  const [groupFilter, setGroupFilter] = useState<LogGroupFilter>('all')
  const [filterDate, setFilterDate] = useState('')
  const [statusData, setStatusData] = useState<AiRecapStatusDto | null>(null)
  const [items, setItems] = useState<AiRecapItemDto[]>([])
  const [selected, setSelected] = useState<AiRecapItemDto | null>(null)
  const [printRecap, setPrintRecap] = useState<AiRecapItemDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [generatingType, setGeneratingType] = useState<AiRecapType | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const loadData = useCallback(async () => {
    if (!canViewFinance) {
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const [statusRes, listRes] = await Promise.all([
        getAiRecapStatus(),
        listAiRecaps({
          recap_date: filterDate || undefined,
          recap_type: groupFilter === 'all' ? '' : groupFilter,
          limit: 60,
        }),
      ])
      setStatusData(statusRes)
      setItems(listRes.items)
      if (listRes.items.length > 0) {
        setSelected((prev) => {
          if (prev) {
            const match = listRes.items.find((x) => x.public_id === prev.public_id)
            if (match) return match
          }
          return listRes.items[0]
        })
      } else {
        setSelected(null)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Log Rekapitulasi AI.')
    } finally {
      setLoading(false)
    }
  }, [canViewFinance, filterDate, groupFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function handleSelectItem(publicId: string) {
    setLoadingDetail(true)
    try {
      const detail = await getAiRecapDetail(publicId)
      setSelected(detail)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka detail rekap AI.')
    } finally {
      setLoadingDetail(false)
    }
  }

  async function handleGenerate(recapType: AiRecapType) {
    if (generatingType || !statusData?.can_generate) return
    setGeneratingType(recapType)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const created = await generateAiRecap(recapType)
      const label =
        recapType === 'spending_expansion'
          ? 'Analisa Belanja Aman & Ekspansi'
          : 'Rekap Harian'
      setSuccessMsg(`${label} ke-${created.run_sequence} (${created.recap_date}) berhasil dibuat.`)
      await loadData()
      setSelected(created)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat analisa AI.')
    } finally {
      setGeneratingType(null)
    }
  }

  return (
    <AppShell title="Log Rekapitulasi AI" subtitle="Arsip Analisa, Belanja Aman & Cetak A4">
      {!canViewFinance ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Log Rekapitulasi AI Khusus Keuangan"
          message="Peran akun Anda belum memiliki izin melihat analisa keuangan & Rekapitulasi AI."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header Status, Kuota & 2 Tombol Insight Terpisah */}
          <section className="pond-card flex flex-wrap items-center justify-between gap-2.5 bg-[#E6F4FB] p-3 lg:p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="pond-h1 text-[#063A5E]">Log Rekapitulasi AI &amp; Belanja</h1>
                {statusData && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                      statusData.is_connected
                        ? 'bg-[#0A6EBD] text-white'
                        : 'bg-[#FEF3C7] text-[#B45309]'
                    }`}
                  >
                    {statusData.is_connected
                      ? `Sisa ${statusData.remaining_quota}/${statusData.max_daily_quota} hari ini`
                      : 'API AI Belum Terkoneksi'}
                  </span>
                )}
              </div>
              <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                Kelompok log terpisah &amp; tombol hemat token. Setiap log siap dicetak pada kertas A4 ber-kop resmi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {statusData?.is_connected ? (
                <>
                  <button
                    type="button"
                    disabled={Boolean(generatingType) || !statusData.can_generate}
                    onClick={() => void handleGenerate('daily_summary')}
                    data-testid="ai-log-generate-btn"
                    className="pond-btn-primary min-h-[40px] px-3.5 text-[12px] font-extrabold disabled:opacity-55"
                  >
                    {generatingType === 'daily_summary'
                      ? 'Menganalisa...'
                      : 'Insight Rekap Hari Ini'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(generatingType) || !statusData.can_generate}
                    onClick={() => void handleGenerate('spending_expansion')}
                    data-testid="ai-log-generate-spending-btn"
                    className="min-h-[40px] rounded-[12px] bg-[#063A5E] px-3.5 text-[12px] font-extrabold text-white transition hover:bg-[#0A6EBD] disabled:opacity-55"
                  >
                    {generatingType === 'spending_expansion'
                      ? 'Menganalisa...'
                      : 'Insight Belanja & Ekspansi'}
                  </button>
                </>
              ) : (
                <Link
                  to="/app/settings/profile"
                  className="pond-btn-primary inline-flex min-h-[40px] items-center px-3.5 text-[12.5px] font-extrabold"
                >
                  Hubungkan API AI
                </Link>
              )}
              <Link
                to="/app"
                className="pond-btn-secondary inline-flex min-h-[40px] items-center px-3 text-[12px]"
              >
                &larr; Dashboard
              </Link>
            </div>
          </section>

          {errorMsg && (
            <div className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {successMsg}
            </div>
          )}

          {/* Kelompok / Tab Log Terpisah + Filter Tanggal */}
          <section className="pond-card flex flex-wrap items-center justify-between gap-2.5 p-3">
            <div
              role="tablist"
              aria-label="Kelompok Log Rekapitulasi AI"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: 'all', label: 'Semua Log' },
                  { id: 'daily_summary', label: 'Log Rekap Harian' },
                  { id: 'spending_expansion', label: 'Log Belanja & Ekspansi' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={groupFilter === tab.id}
                  data-testid={`ai-log-tab-${tab.id}`}
                  onClick={() => setGroupFilter(tab.id)}
                  className={`min-h-[36px] rounded-full px-3 text-[11.5px] font-extrabold transition ${
                    groupFilter === tab.id
                      ? 'bg-[#0A6EBD] text-white'
                      : 'border border-[var(--border)] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-bold text-[#063A5E]">Tanggal:</label>
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                data-testid="ai-log-date-filter"
                className="pond-input"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  className="pond-btn-secondary min-h-[36px] px-2.5 text-[11.5px]"
                >
                  Reset
                </button>
              )}
              <span className="pond-meta font-bold text-[#5B7A8C]">{items.length} Log</span>
            </div>
          </section>

          {loading ? (
            <div className="pond-card p-6 text-center text-[13px] text-[#5B7A8C]">
              Memuat arsip Rekapitulasi AI...
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card p-6 text-center text-[13px] text-[#5B7A8C]">
              Belum ada arsip log pada kelompok ini{filterDate ? ` untuk tanggal ${filterDate}` : ''}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-3 lg:gap-4">
              {/* Daftar Arsip Log per Kelompok */}
              <section
                data-testid="ai-log-list"
                className="pond-card flex flex-col divide-y divide-[var(--border-soft)] p-2.5 lg:col-span-1 lg:p-3"
              >
                {items.map((item) => {
                  const isActive = selected?.public_id === item.public_id
                  const isSpending = item.recap_type === 'spending_expansion'
                  return (
                    <div
                      key={item.public_id}
                      className={`flex flex-col gap-1.5 rounded-[10px] p-2.5 transition ${
                        isActive ? 'border-l-4 border-[#0A6EBD] bg-[#E6F4FB]' : 'hover:bg-[#EFF8FD]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelectItem(item.public_id)}
                        data-testid={`ai-log-item-${item.run_sequence}`}
                        className="flex w-full flex-col gap-1 text-left"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[12.5px] font-extrabold text-[#063A5E]">
                            {item.recap_date}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold text-white ${
                                isSpending ? 'bg-[#063A5E]' : 'bg-[#0A6EBD]'
                              }`}
                            >
                              {isSpending ? 'Belanja & Ekspansi' : 'Rekap Harian'}
                            </span>
                            <span className="rounded-full bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-extrabold text-[#063A5E]">
                              Ke-{item.run_sequence}
                            </span>
                          </div>
                        </div>
                        <p className="line-clamp-2 text-[11.5px] leading-snug text-[#0B2A3F]">
                          {item.summary_text || item.insights_json.sales_insight}
                        </p>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[10px] font-semibold text-[#5B7A8C]">
                          {(item.provider_used || 'AI').toUpperCase()} &bull;{' '}
                          {formatDateTime(item.created_at)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPrintRecap(item)}
                          data-testid={`ai-log-row-print-${item.run_sequence}`}
                          className="rounded-full border border-[#0A6EBD]/35 bg-white px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                        >
                          Cetak A4
                        </button>
                      </div>
                    </div>
                  )
                })}
              </section>

              {/* Panel Baca Detail Arsip */}
              <section
                data-testid="ai-log-detail-panel"
                className="pond-card flex flex-col gap-3 p-3 lg:col-span-2 lg:p-4"
              >
                {loadingDetail || !selected ? (
                  <div className="p-4 text-center text-[12.5px] text-[#5B7A8C]">
                    Memuat detail rekap...
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                              selected.recap_type === 'spending_expansion'
                                ? 'bg-[#063A5E]'
                                : 'bg-[#0A6EBD]'
                            }`}
                          >
                            {selected.recap_type === 'spending_expansion'
                              ? 'Belanja & Ekspansi'
                              : 'Rekap Harian'}
                          </span>
                          <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E]">
                            Ke-{selected.run_sequence}
                          </span>
                          <h2 className="text-[15px] font-extrabold text-[#063A5E]">
                            Tanggal {selected.recap_date}
                          </h2>
                        </div>
                        <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                          Provider: {(selected.provider_used || '-').toUpperCase()}
                          {selected.model_used ? ` (${selected.model_used})` : ''} &bull; Dibuat:{' '}
                          {formatDateTime(selected.created_at)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setPrintRecap(selected)}
                        data-testid="ai-log-detail-print-btn"
                        className="pond-btn-primary min-h-[38px] px-3.5 text-[12px] font-extrabold"
                      >
                        Cetak Kertas A4
                      </button>
                    </div>

                    {selected.summary_text && (
                      <div className="rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-3 py-2.5 text-[13px] font-bold text-[#063A5E]">
                        {selected.summary_text}
                      </div>
                    )}

                    {/* Blok Khusus Belanja Aman & Ekspansi jika tersedia */}
                    {selected.spending_meta && (
                      <div className="flex flex-col gap-2.5 rounded-[12px] border-2 border-[#0A6EBD]/40 bg-[#EFF8FD] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-extrabold uppercase text-[#0A6EBD]">
                              Rekomendasi Belanja Maksimal Dana Aman
                            </p>
                            <p className="text-[20px] font-extrabold text-[#063A5E]">
                              {formatRupiah(selected.spending_meta.max_safe_spend_amount)}
                            </p>
                          </div>
                          <span className="rounded-full bg-[#063A5E] px-3 py-1 text-[11px] font-extrabold text-white">
                            {selected.spending_meta.stance_label}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[12px]">
                          <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                            <p className="font-extrabold text-[#063A5E]">Alasan Batas Aman:</p>
                            <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                              {selected.spending_meta.max_safe_spend_reason}
                            </p>
                          </div>
                          <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                            <p className="font-extrabold text-[#063A5E]">Keputusan Belanja:</p>
                            <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                              {selected.spending_meta.spend_decision_stance}
                            </p>
                          </div>
                          <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                            <p className="font-extrabold text-[#0A6EBD]">Strategi Belanja Aman:</p>
                            <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                              {selected.spending_meta.safe_shopping_strategy}
                            </p>
                          </div>
                          <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                            <p className="font-extrabold text-[#063A5E]">Analisa Ekspansi Bisnis:</p>
                            <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                              {selected.spending_meta.expansion_analysis}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Fakta Angka DB Snapshot Saat Rekap Dibuat */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <div className="rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] p-2">
                        <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Transaksi Hari Itu</p>
                        <p className="text-[13px] font-extrabold text-[#063A5E]">
                          {String(selected.snapshot_json.transaksi_hari_ini ?? 0)} Nota (
                          {formatRupiah(String(selected.snapshot_json.total_transaksi_hari_ini || '0'))})
                        </p>
                      </div>
                      <div className="rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] p-2">
                        <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Cash Masuk</p>
                        <p className="text-[13px] font-extrabold text-[#0A6EBD]">
                          {formatRupiah(String(selected.snapshot_json.pemasukan_cash_hari_ini || '0'))}
                        </p>
                      </div>
                      <div className="rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] p-2">
                        <p className="text-[10.5px] font-semibold text-[#5B7A8C]">Tanggungan / Bulan</p>
                        <p className="text-[13px] font-extrabold text-[#063A5E]">
                          {formatRupiah(String(selected.snapshot_json.tanggungan_bulanan_tetap || '0'))}
                        </p>
                      </div>
                    </div>

                    {/* 4 Bagian Insight & Saran Terpecah */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3">
                        <h3 className="text-[12px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                          1. Analisa Penjualan &amp; Transaksi
                        </h3>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#0B2A3F]">
                          {selected.insights_json.sales_insight}
                        </p>
                      </div>

                      <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3">
                        <h3 className="text-[12px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                          2. Pemasukan, Pengeluaran &amp; Tanggungan
                        </h3>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#0B2A3F]">
                          {selected.insights_json.cashflow_insight}
                        </p>
                      </div>

                      <div className="rounded-[12px] border border-[#F59E0B]/40 bg-[#FEF3C7]/45 p-3">
                        <h3 className="text-[12px] font-extrabold uppercase tracking-wide text-[#B45309]">
                          3. Piutang &amp; Jatuh Tempo
                        </h3>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#0B2A3F]">
                          {selected.insights_json.receivables_insight}
                        </p>
                      </div>

                      <div className="rounded-[12px] border border-[#063A5E]/30 bg-[#D9F0FB]/60 p-3">
                        <h3 className="text-[12px] font-extrabold uppercase tracking-wide text-[#063A5E]">
                          4. Saran Praktis ke Petani
                        </h3>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#063A5E]">
                          {selected.insights_json.farmer_advice}
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      <AiRecapA4Print
        open={printRecap !== null}
        recap={printRecap}
        onClose={() => setPrintRecap(null)}
      />
    </AppShell>
  )
}
