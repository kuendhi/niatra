import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  downloadReportCsv,
  exportFinancialReportPdf,
  getDatePresetRange,
  getProfitLoss,
  type ProfitLossDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'

export function ProfitLossPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')

  const initial = getDatePresetRange('this_month')
  const [startDate, setStartDate] = useState(initial.startDate)
  const [endDate, setEndDate] = useState(initial.endDate)
  const [data, setData] = useState<ProfitLossDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadReport = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getProfitLoss({ start_date: startDate, end_date: endDate })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat laporan Laba Rugi.')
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
      await downloadReportCsv('profit_loss', { start_date: startDate, end_date: endDate })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh CSV.')
    } finally {
      setExporting(false)
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('profit_loss', {
        start_date: startDate,
        end_date: endDate,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Laba Rugi PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Laba Rugi PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Laba Rugi A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  const netProfitNum = Number(data?.net_profit ?? 0)
  const operatingProfitVal =
    data?.operating_profit ??
    String(Number(data?.gross_profit ?? 0) - Number(data?.total_expenses ?? 0))
  const totalOtherIncomeVal = data?.total_other_income ?? '0.00'
  const profitBeforeTaxVal =
    data?.profit_before_tax ??
    String(Number(operatingProfitVal) + Number(totalOtherIncomeVal))
  const totalTaxExpenseVal = data?.total_tax_expense ?? '0.00'
  const otherIncomes = data?.other_incomes ?? []
  const taxExpenses = data?.tax_expenses ?? []
  const sakStandard = data?.sak_standard || 'SAK EMKM / SAK Entitas Privat'

  return (
    <AppShell title="Laba Rugi SAK" subtitle="Omzet, HPP & Profit">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Laporan Laba Rugi Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Laporan Laba Rugi (SAK)"
            subtitle={`Acuan: ${sakStandard} · Titipan Ongkir (2103) tidak dihitung ke dalam omzet.`}
            dateMode="range"
            startDate={startDate}
            endDate={endDate}
            onDateRangeChange={(s, e) => {
              setStartDate(s)
              setEndDate(e)
            }}
            onExportCsv={() => void handleExport()}
            exportingCsv={exporting}
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
          />

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2.5 lg:gap-3">
                <CardLoadingSkeleton variant="metric" label="Pendapatan" />
                <CardLoadingSkeleton variant="metric" label="Laba Bersih" />
              </div>
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan rincian Laba Rugi..." />
            </div>
          ) : (
            <>
              <div className="anim-stagger-group grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Pendapatan Usaha</p>
                  <p className="mt-0.5 text-[15px] font-extrabold text-[var(--blue-deep)] lg:text-[20px]">
                    {formatRupiah(data.total_revenue)}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Laba / Rugi Usaha</p>
                  <p
                    className={`mt-0.5 text-[15px] font-extrabold lg:text-[20px] ${
                      Number(operatingProfitVal) < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-deep)]'
                    }`}
                  >
                    {formatRupiah(operatingProfitVal)}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Laba Sblm Pajak</p>
                  <p
                    className={`mt-0.5 text-[15px] font-extrabold lg:text-[20px] ${
                      Number(profitBeforeTaxVal) < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-deep)]'
                    }`}
                  >
                    {formatRupiah(profitBeforeTaxVal)}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Laba / Rugi Bersih</p>
                  <p
                    className={`mt-0.5 text-[15px] font-extrabold lg:text-[20px] ${
                      netProfitNum < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-pond)]'
                    }`}
                  >
                    {formatRupiah(data.net_profit)}
                  </p>
                </div>
              </div>

              {/* Rincian Laba Rugi */}
              <section className="pond-card flex flex-col gap-3 p-2.5 lg:p-4">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">1. Pendapatan Usaha</h2>
                  <div className="mt-1.5 divide-y divide-[var(--border-soft)]">
                    {data.revenues.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12.5px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">
                            <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                            {line.account_name}
                          </p>
                          {line.items_summary && (
                            <p className="truncate text-[10.5px] font-semibold text-[#0A6EBD]">
                              Item: {line.items_summary}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-[var(--blue-navy-text)]">
                          {formatRupiah(line.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-deep)]">
                      <span>Total Pendapatan Usaha</span>
                      <span>{formatRupiah(data.total_revenue)}</span>
                    </div>
                  </div>
                  <p className="mt-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-1)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--blue-deep)]">
                    <strong>Pemetaan Akun:</strong> <code>4103</code> untuk jasa kolam, perawatan &amp; tagihan/kuitansi langsung non-barang · <code>4105</code> untuk penjualan barang/ikan langsung di luar kasir POS &amp; <code>4103</code>.
                  </p>
                </div>

                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">2. Harga Pokok Penjualan (HPP)</h2>
                  <div className="mt-1.5 divide-y divide-[var(--border-soft)]">
                    {data.cogs.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12.5px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">
                            <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                            {line.account_name}
                          </p>
                          {line.items_summary && (
                            <p className="truncate text-[10.5px] font-semibold text-[#0A6EBD]">
                              Item: {line.items_summary}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-[var(--blue-navy-text)]">
                          {formatRupiah(line.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between bg-[var(--aqua-soft)]/55 px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-deep)]">
                      <span>Laba Kotor (Gross Profit)</span>
                      <span>{formatRupiah(data.gross_profit)}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">3. Beban Operasional</h2>
                  <div className="mt-1.5 divide-y divide-[var(--border-soft)]">
                    {data.expenses.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                          {line.account_name}
                        </span>
                        <span className="shrink-0 font-bold text-[var(--blue-navy-text)]">
                          {formatRupiah(line.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                      <span>Total Beban Operasional</span>
                      <span>{formatRupiah(data.total_expenses)}</span>
                    </div>
                    <div className="flex justify-between bg-[var(--aqua-soft)]/55 px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-deep)]">
                      <span>Laba / Rugi Usaha (Operasional)</span>
                      <span>{formatRupiah(operatingProfitVal)}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">
                    4. Pendapatan / Beban Lain-Lain (Non-Operasional)
                  </h2>
                  <div className="mt-1.5 divide-y divide-[var(--border-soft)]">
                    {otherIncomes.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                          {line.account_name}
                        </span>
                        <span className="shrink-0 font-bold text-[var(--blue-navy-text)]">
                          {formatRupiah(line.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-deep)]">
                      <span>Total Pendapatan Lain-Lain (4109)</span>
                      <span>{formatRupiah(totalOtherIncomeVal)}</span>
                    </div>
                    <div className="flex justify-between bg-[var(--aqua-soft)]/55 px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-deep)]">
                      <span>Laba / Rugi Sebelum Pajak</span>
                      <span>{formatRupiah(profitBeforeTaxVal)}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h2 className="pond-h2 text-[var(--blue-deep)]">
                    5. Beban Pajak Penghasilan / PPh Final UMKM
                  </h2>
                  <div className="mt-1.5 divide-y divide-[var(--border-soft)]">
                    {taxExpenses.map((line) => (
                      <div key={line.account_code} className="flex justify-between gap-2 py-1.5 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          <strong className="text-[var(--text-muted)]">{line.account_code}</strong>{' '}
                          {line.account_name}
                        </span>
                        <span className="shrink-0 font-bold text-[var(--blue-navy-text)]">
                          {formatRupiah(line.amount)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between bg-[var(--blue-water-bg-2)] px-2 py-1.5 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                      <span>Total Beban Pajak (6109)</span>
                      <span>{formatRupiah(totalTaxExpenseVal)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-[12px] bg-[var(--aqua-soft)] px-3 py-2.5">
                  <span className="text-[14px] font-extrabold text-[var(--blue-deep)]">
                    Laba / Rugi Bersih Periode Berjalan
                  </span>
                  <span
                    className={`text-[18px] font-extrabold ${
                      netProfitNum < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-pond)]'
                    }`}
                  >
                    {formatRupiah(data.net_profit)}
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
