import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import {
  generateAiRecap,
  getAiRecapDetail,
  getAiRecapStatus,
  listAiRecaps,
  type AiRecapItemDto,
  type AiRecapStatusDto,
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

export function AiRecapLogPage() {
  const { canAccess } = useAccess()
  const canViewFinance = canAccess('finance_sak', 'view')

  const [filterDate, setFilterDate] = useState('')
  const [statusData, setStatusData] = useState<AiRecapStatusDto | null>(null)
  const [items, setItems] = useState<AiRecapItemDto[]>([])
  const [selected, setSelected] = useState<AiRecapItemDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [generating, setGenerating] = useState(false)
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
        listAiRecaps({ recap_date: filterDate || undefined, limit: 60 }),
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
  }, [canViewFinance, filterDate])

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

  async function handleGenerate() {
    if (generating || !statusData?.can_generate) return
    setGenerating(true)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const created = await generateAiRecap()
      setSuccessMsg(`Rekapitulasi AI ke-${created.run_sequence} (${created.recap_date}) berhasil dibuat.`)
      await loadData()
      setSelected(created)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat Rekapitulasi AI.')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <AppShell title="Log Rekapitulasi AI" subtitle="Arsip Analisa & Saran Petani">
      {!canViewFinance ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Log Rekapitulasi AI Khusus Keuangan"
          message="Peran akun Anda belum memiliki izin melihat analisa keuangan & Rekapitulasi AI."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header Status & Kuota Harian */}
          <section className="pond-card flex flex-wrap items-center justify-between gap-2.5 bg-[#E6F4FB] p-3 lg:p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="pond-h1 text-[#063A5E]">Log Rekapitulasi AI Harian</h1>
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
                Buka kembali arsip analisa penjualan, kas, piutang &amp; saran praktis kapan saja (maks 3x/hari).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {statusData?.is_connected ? (
                <button
                  type="button"
                  disabled={generating || !statusData.can_generate}
                  onClick={() => void handleGenerate()}
                  data-testid="ai-log-generate-btn"
                  className="pond-btn-primary min-h-[40px] px-3.5 text-[12.5px] font-extrabold disabled:opacity-55"
                >
                  {generating
                    ? 'Menganalisa...'
                    : statusData.can_generate
                      ? 'Buat Rekap Hari Ini'
                      : `Kuota ${statusData.used_today}/${statusData.max_daily_quota} Tercapai`}
                </button>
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

          {/* Filter Tanggal */}
          <section className="pond-card flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-bold text-[#063A5E]">Filter Tanggal:</label>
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
                  Semua Tanggal
                </button>
              )}
            </div>
            <span className="pond-meta font-bold text-[#5B7A8C]">
              {items.length} Arsip Tersimpan
            </span>
          </section>

          {loading ? (
            <div className="pond-card p-6 text-center text-[13px] text-[#5B7A8C]">
              Memuat arsip Rekapitulasi AI...
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card p-6 text-center text-[13px] text-[#5B7A8C]">
              Belum ada arsip Rekapitulasi AI{filterDate ? ` untuk tanggal ${filterDate}` : ''}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-3 lg:gap-4">
              {/* Daftar Arsip Log */}
              <section
                data-testid="ai-log-list"
                className="pond-card flex flex-col divide-y divide-[var(--border-soft)] p-2.5 lg:col-span-1 lg:p-3"
              >
                {items.map((item) => {
                  const isActive = selected?.public_id === item.public_id
                  return (
                    <button
                      key={item.public_id}
                      type="button"
                      onClick={() => void handleSelectItem(item.public_id)}
                      data-testid={`ai-log-item-${item.run_sequence}`}
                      className={`flex w-full flex-col gap-1 rounded-[10px] p-2.5 text-left transition ${
                        isActive
                          ? 'border-l-4 border-[#0A6EBD] bg-[#E6F4FB]'
                          : 'hover:bg-[#EFF8FD]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-[#063A5E] text-[12.5px]">
                          {item.recap_date}
                        </span>
                        <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                          Ke-{item.run_sequence}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-[11.5px] leading-snug text-[#0B2A3F]">
                        {item.summary_text || item.insights_json.sales_insight}
                      </p>
                      <span className="text-[10px] font-semibold text-[#5B7A8C]">
                        {(item.provider_used || 'AI').toUpperCase()} &bull;{' '}
                        {formatDateTime(item.created_at)}
                      </span>
                    </button>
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
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                            Analisa ke-{selected.run_sequence}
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
                    </div>

                    {selected.summary_text && (
                      <div className="rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-3 py-2.5 text-[13px] font-bold text-[#063A5E]">
                        {selected.summary_text}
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
    </AppShell>
  )
}
