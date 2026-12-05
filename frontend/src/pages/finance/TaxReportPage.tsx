import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  downloadReportCsv,
  getDatePresetRange,
  getTaxSummary,
  type TaxSummaryDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

export function TaxReportPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('tax_report', 'view')
  const canExport = canAccess('finance_sak', 'view')

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [data, setData] = useState<TaxSummaryDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getTaxSummary({ start_date: startDate, end_date: endDate })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Laporan Pajak.')
    } finally {
      setLoading(false)
    }
  }, [canView, endDate, startDate])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  async function handleExport() {
    setExporting(true)
    try {
      await downloadReportCsv('tax_summary', { start_date: startDate, end_date: endDate })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh Rekap Pajak CSV.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <AppShell title="Laporan Pajak" subtitle="PKP / Non-PKP UMKM">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Laporan Pajak Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Laporan Pajak PKP / UMKM."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Laporan Pajak Usaha"
            subtitle="Titipan Ongkir (Pass-Through) dipisahkan dari omzet kena pajak sesuai aturan PKP/UMKM."
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
            onExportCsv={canExport ? () => void handleExport() : undefined}
            exportingCsv={exporting}
            exportLabel="Unduh Rekap Pajak (CSV)"
          />

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Menghitung ringkasan pajak...
            </div>
          ) : (
            <>
              {/* Kartu Status Pajak Aktif */}
              <section className="pond-card flex flex-wrap items-center justify-between gap-2 bg-[var(--blue-water-bg-2)] p-3 lg:p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="pond-chip bg-[var(--blue-pond)] px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                      {data.is_pkp ? `Mode PKP (PPN ${data.tax_percent}%)` : 'Mode Non-PKP / UMKM'}
                    </span>
                    {data.npwp_number && (
                      <span className="pond-meta font-bold text-[var(--blue-deep)]">
                        NPWP: {data.npwp_number}
                      </span>
                    )}
                  </div>
                  <p className="pond-meta mt-1 text-[var(--text-muted)]">
                    {data.is_pkp
                      ? data.tax_enabled
                        ? `PPN Keluaran ${data.tax_percent}% diterapkan otomatis pada DPP (Penjualan + Packing).`
                        : 'Status PKP aktif, tetapi pungutan PPN kasir sedang dimatikan.'
                      : data.umkm_final_tax_enabled
                        ? `Estimasi PPh Final UMKM dihitung ${data.umkm_final_tax_percent}% dari omzet kena pajak.`
                        : 'Perhitungan PPh Final UMKM belum diaktifkan.'}
                  </p>
                </div>
                <Link
                  to="/app/settings/pos-tax"
                  className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px]"
                >
                  Ubah di Pengaturan
                </Link>
              </section>

              {/* Sorotan Pajak Utama */}
              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-4">
                <div className="pond-card p-3 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Total Omzet Kena Pajak (Penjualan, Packing &amp; Non-POS)
                  </p>
                  <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-deep)] lg:text-[24px]">
                    {formatRupiah(data.total_taxable_turnover)}
                  </p>
                </div>

                {data.is_pkp ? (
                  <div className="pond-card bg-[var(--aqua-soft)]/55 p-3 lg:p-4">
                    <p className="pond-meta font-bold text-[var(--blue-deep)]">
                      Total PPN Keluaran ({data.tax_percent}%)
                    </p>
                    <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-pond)] lg:text-[24px]">
                      {formatRupiah(data.total_ppn_keluaran)}
                    </p>
                  </div>
                ) : (
                  <div className="pond-card bg-[var(--aqua-soft)]/55 p-3 lg:p-4">
                    <p className="pond-meta font-bold text-[var(--blue-deep)]">
                      Estimasi PPh Final UMKM ({data.umkm_final_tax_percent}%)
                    </p>
                    <p className="mt-1 text-[20px] font-extrabold text-[var(--blue-pond)] lg:text-[24px]">
                      {formatRupiah(data.estimated_umkm_final_tax)}
                    </p>
                  </div>
                )}
              </div>

              {/* Rincian Angka */}
              <section className="pond-card divide-y divide-[var(--border-soft)] p-2.5 lg:p-4">
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Jumlah Transaksi Penjualan</span>
                  <span className="font-extrabold text-[var(--blue-navy-text)]">
                    {data.total_transactions} Nota
                  </span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Penjualan Kotor Item</span>
                  <span className="font-bold">{formatRupiah(data.total_gross_sales)}</span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Total Diskon</span>
                  <span className="font-bold text-[var(--danger)]">
                    -{formatRupiah(data.total_discount)}
                  </span>
                </div>
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="text-[var(--text-muted)]">Total Biaya Packing</span>
                  <span className="font-bold">{formatRupiah(data.total_packing_fee)}</span>
                </div>
                {Number(data.other_revenue_amount || 0) > 0 && (
                  <div className="flex justify-between py-2 text-[12.5px]">
                    <span className="font-semibold text-[var(--blue-pond)]">
                      Pendapatan Non-POS (Jasa / Komisi / Lainnya)
                    </span>
                    <span className="font-extrabold text-[var(--blue-pond)]">
                      {formatRupiah(data.other_revenue_amount || '0')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-2 text-[13px] font-extrabold text-[var(--blue-deep)]">
                  <span>Dasar Pengenaan Pajak (DPP)</span>
                  <span>{formatRupiah(data.total_taxable_turnover)}</span>
                </div>
                {Number(data.non_taxable_capital_inflow || 0) > 0 && (
                  <div className="flex justify-between py-2 text-[12.5px]">
                    <span className="text-[var(--text-muted)]">
                      Tambahan Modal Pemilik (3101 — Bukan Objek Pajak)
                    </span>
                    <span className="font-bold text-[var(--blue-deep)]">
                      {formatRupiah(data.non_taxable_capital_inflow || '0')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between py-2 text-[12.5px]">
                  <span className="font-semibold text-[var(--blue-pond)]">
                    Titipan Ongkir (Pass-Through — Tidak Kena Pajak)
                  </span>
                  <span className="font-extrabold text-[var(--blue-deep)]">
                    {formatRupiah(data.total_shipping_passthrough)}
                  </span>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
