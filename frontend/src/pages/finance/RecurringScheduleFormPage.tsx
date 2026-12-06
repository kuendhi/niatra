import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { getCustomers, type CustomerDto } from '../../services/customerService'
import {
  EXPENSE_CATEGORY_OPTIONS,
  INCOME_CATEGORY_OPTIONS,
  getDatePresetRange,
} from '../../services/financeService'
import {
  createRecurringSchedule,
  getRecurringSchedules,
  updateRecurringSchedule,
  type BillingCycle,
  type RecurringScheduleType,
} from '../../services/recurringService'
import { useAccess } from '../../utils/access'

interface RecurringScheduleFormPageProps {
  fixedType?: RecurringScheduleType
}

const INCOME_CATS = INCOME_CATEGORY_OPTIONS.filter((c) => c.code !== '3101')
const EXPENSE_CATS = EXPENSE_CATEGORY_OPTIONS.filter((c) => c.code !== '2103')

export function RecurringScheduleFormPage({ fixedType }: RecurringScheduleFormPageProps) {
  const { publicId } = useParams<{ publicId: string }>()
  const [searchParams] = useSearchParams()
  const isEdit = Boolean(publicId)
  const navigate = useNavigate()
  const { canAccess } = useAccess()
  const canEdit = canAccess('finance_sak', 'create_edit')

  const [scheduleType, setScheduleType] = useState<RecurringScheduleType>(fixedType || 'income')
  const [customers, setCustomers] = useState<CustomerDto[]>([])
  const [customerPublicId, setCustomerPublicId] = useState(
    () => searchParams.get('customer') || '',
  )
  const [counterpartyName, setCounterpartyName] = useState('')
  const [categoryCode, setCategoryCode] = useState(
    fixedType === 'expense' ? '6101' : '4103',
  )
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [applyTaxIfPkp, setApplyTaxIfPkp] = useState(true)
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly')
  const [billingDay, setBillingDay] = useState(() => Math.min(new Date().getDate(), 28))
  const [dueDays, setDueDays] = useState(7)
  const [startDate, setStartDate] = useState(() => getDatePresetRange('today').endDate)

  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!canEdit) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)

    Promise.all([
      getCustomers({ page_size: 200 }).catch(() => null),
      isEdit && publicId ? getRecurringSchedules(undefined, { include_inactive: true }) : null,
    ])
      .then(([custRes, schedRes]) => {
        if (cancelled) return
        if (custRes && custRes.items.length > 0) {
          setCustomers(custRes.items)
          const qsCust = searchParams.get('customer')
          if (!isEdit) {
            if (qsCust && custRes.items.some((c) => c.public_id === qsCust)) {
              setCustomerPublicId(qsCust)
            } else if ((fixedType || 'income') === 'income' && !customerPublicId) {
              setCustomerPublicId(custRes.items[0].public_id)
            }
          }
        }
        if (isEdit && schedRes && publicId) {
          const found = schedRes.items.find((s) => s.public_id === publicId)
          if (!found) {
            setErrorMsg('Jadwal rutin tidak ditemukan.')
          } else {
            setScheduleType(found.schedule_type)
            setCustomerPublicId(found.customer_public_id || '')
            setCounterpartyName(found.counterparty_name || '')
            setCategoryCode(found.category_account_code)
            setTitle(found.title)
            setDescription(found.description || '')
            setAmountInput(String(Number(found.amount)))
            setApplyTaxIfPkp(found.apply_tax_if_pkp)
            setBillingCycle(found.billing_cycle)
            setBillingDay(found.billing_day)
            setDueDays(found.due_days)
            setStartDate(found.next_run_date)
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [canEdit, customerPublicId, fixedType, isEdit, publicId, searchParams])

  const isIncome = scheduleType === 'income'
  const categoryOptions = isIncome ? INCOME_CATS : EXPENSE_CATS
  const backPath = isIncome ? '/app/finance/recurring-incomes' : '/app/finance/recurring-expenses'

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canEdit || submitting) return
    setErrorMsg('')

    const cleanTitle = title.trim()
    const numAmount = Number(amountInput)
    if (!cleanTitle) {
      setErrorMsg('Judul tagihan/jadwal wajib diisi.')
      return
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErrorMsg('Nominal wajib lebih besar dari Rp 0.')
      return
    }
    if (isIncome && !customerPublicId) {
      setErrorMsg('Pilih pelanggan terlebih dahulu untuk jadwal Pemasukan Tetap.')
      return
    }
    if (!isIncome && !counterpartyName.trim()) {
      setErrorMsg('Nama vendor / penerima pengeluaran tetap wajib diisi.')
      return
    }

    setSubmitting(true)
    try {
      if (isEdit && publicId) {
        const updated = await updateRecurringSchedule(publicId, {
          customer_public_id: isIncome ? customerPublicId : null,
          counterparty_name: !isIncome ? counterpartyName.trim() : null,
          title: cleanTitle,
          description: description.trim() || null,
          category_account_code: categoryCode,
          amount: numAmount.toFixed(2),
          apply_tax_if_pkp: isIncome ? applyTaxIfPkp : false,
          billing_cycle: billingCycle,
          billing_day: billingDay,
          due_days: dueDays,
          next_run_date: startDate,
        })
        navigate(backPath, {
          replace: true,
          state: { successMessage: `Jadwal '${updated.title}' berhasil diperbarui.` },
        })
      } else {
        const created = await createRecurringSchedule({
          schedule_type: scheduleType,
          customer_public_id: isIncome ? customerPublicId : null,
          counterparty_name: !isIncome ? counterpartyName.trim() : null,
          title: cleanTitle,
          description: description.trim() || null,
          category_account_code: categoryCode,
          amount: numAmount.toFixed(2),
          apply_tax_if_pkp: isIncome ? applyTaxIfPkp : false,
          billing_cycle: billingCycle,
          billing_day: billingDay,
          due_days: dueDays,
          start_date: startDate,
          next_run_date: startDate,
        })
        navigate(backPath, {
          replace: true,
          state: { successMessage: `Jadwal '${created.title}' berhasil dibuat.` },
        })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal rutin.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell
      title={
        isEdit
          ? 'Edit Jadwal Tetap'
          : isIncome
            ? 'Buat Jadwal Pemasukan Tetap'
            : 'Buat Jadwal Pengeluaran Tetap'
      }
      subtitle="Penagihan Otomatis & Akrual SAK"
    >
      {!canEdit ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mengatur Jadwal Tetap"
          message="Peran akun Anda belum memiliki izin membuat/mengubah jadwal Keuangan & SAK."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title={
              isEdit
                ? `Edit Jadwal ${isIncome ? 'Pemasukan Tetap' : 'Pengeluaran Tetap'}`
                : isIncome
                  ? 'Buat Jadwal Pemasukan Tetap'
                  : 'Buat Jadwal Pengeluaran Tetap'
            }
            subtitle={
              isIncome
                ? 'Tagihan & Jurnal Piutang SAK terbit otomatis saat jatuh tanggal tagih.'
                : 'Bukti pengeluaran & Jurnal Utang SAK terbit otomatis saat jatuh tanggal.'
            }
            backTo={backPath}
            backLabel={isIncome ? 'Pemasukan Tetap' : 'Pengeluaran Tetap'}
          />

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {loading ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan formulir jadwal..." />
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-5"
            >
              {isIncome ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="rec-customer"
                      className="pond-meta font-bold text-[var(--blue-navy-text)]"
                    >
                      Pilih Pelanggan *
                    </label>
                    <Link
                      to="/app/customers/new"
                      className="text-[11.5px] font-extrabold text-[#0A6EBD] hover:underline"
                    >
                      + Pelanggan Baru
                    </Link>
                  </div>
                  <select
                    id="rec-customer"
                    required
                    value={customerPublicId}
                    onChange={(e) => setCustomerPublicId(e.target.value)}
                    className="pond-input mt-0.5 w-full px-3 font-bold"
                  >
                    <option value="">-- Pilih Pelanggan --</option>
                    {customers.map((c) => (
                      <option key={c.public_id} value={c.public_id}>
                        {c.name} {c.city ? `(${c.city})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="rec-vendor"
                    className="pond-meta font-bold text-[var(--blue-navy-text)]"
                  >
                    Penerima / Vendor *
                  </label>
                  <input
                    id="rec-vendor"
                    type="text"
                    required
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder="Contoh: Niatra SaaS / Pemilik Lahan / PLN"
                    className="pond-input mt-0.5 w-full px-3 font-bold"
                  />
                </div>
              )}

              <div>
                <p className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Kategori Akun SAK
                </p>
                <div className="mt-1 grid grid-cols-2 gap-[6px]">
                  {categoryOptions.map((opt) => {
                    const selected = categoryCode === opt.code
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setCategoryCode(opt.code)}
                        className={`flex min-h-[40px] flex-col items-start justify-center rounded-[12px] border px-2.5 py-1.5 text-left transition ${
                          selected
                            ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                            : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)] hover:bg-[var(--aqua-soft)]'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-extrabold ${
                            selected ? 'text-[var(--aqua-soft)]' : 'text-[var(--blue-pond)]'
                          }`}
                        >
                          {opt.code}
                        </span>
                        <span className="line-clamp-1 text-[11.5px] font-bold">
                          {opt.shortLabel}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="rec-title" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Judul Tagihan / Kontrak *
                </label>
                <input
                  id="rec-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    isIncome
                      ? 'Contoh: Perawatan Kolam Rutin Bulanan'
                      : 'Contoh: Langganan Aplikasi Niatra / Internet Farm'
                  }
                  className="pond-input mt-0.5 w-full px-3"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="rec-desc" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Deskripsi Detail Layanan (Tampil di Invoice A4)
                </label>
                <textarea
                  id="rec-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Rincian layanan, frekuensi kunjungan, atau keterangan kontrak"
                  className="pond-input w-full p-2.5"
                />
                <VoiceMicButton
                  value={description}
                  onChange={setDescription}
                  label="Dikte Deskripsi Layanan"
                />
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                <div>
                  <label htmlFor="rec-amount" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Nominal per Periode (Rp) *
                  </label>
                  <input
                    id="rec-amount"
                    type="number"
                    min={1}
                    step="any"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Contoh: 500000"
                    className="pond-input mt-0.5 w-full px-3 font-extrabold text-[var(--blue-pond)]"
                  />
                </div>
                <div>
                  <label htmlFor="rec-cycle" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Siklus Penagihan
                  </label>
                  <select
                    id="rec-cycle"
                    value={billingCycle}
                    onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                    className="pond-input mt-0.5 w-full px-3 font-semibold"
                  >
                    <option value="weekly">Mingguan</option>
                    <option value="monthly">Bulanan</option>
                    <option value="quarterly">Kuartalan (3 Bulan)</option>
                    <option value="yearly">Tahunan</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-[6px] sm:gap-2">
                <div>
                  <label htmlFor="rec-day" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Tgl Tagih (1-28)
                  </label>
                  <input
                    id="rec-day"
                    type="number"
                    min={1}
                    max={28}
                    value={billingDay}
                    onChange={(e) => setBillingDay(Math.min(28, Math.max(1, Number(e.target.value) || 1)))}
                    className="pond-input mt-0.5 w-full px-2.5 text-center font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="rec-due" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Tempo (Hari)
                  </label>
                  <input
                    id="rec-due"
                    type="number"
                    min={0}
                    max={90}
                    value={dueDays}
                    onChange={(e) => setDueDays(Math.max(0, Number(e.target.value) || 0))}
                    className="pond-input mt-0.5 w-full px-2.5 text-center font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="rec-start" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    {isEdit ? 'Terbit Berikutnya' : 'Tanggal Mulai'}
                  </label>
                  <input
                    id="rec-start"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="pond-input mt-0.5 w-full px-2 text-[12px]"
                  />
                </div>
              </div>

              {isIncome && (
                <label className="flex cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
                  <input
                    type="checkbox"
                    checked={applyTaxIfPkp}
                    onChange={(e) => setApplyTaxIfPkp(e.target.checked)}
                    className="h-4 w-4 accent-[#0A6EBD]"
                  />
                  <span>Terapkan PPN otomatis jika status usaha PKP aktif</span>
                </label>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
              >
                {submitting ? 'Menyimpan Jadwal...' : 'Simpan Jadwal Tetap'}
              </button>
            </form>
          )}
        </div>
      )}
    </AppShell>
  )
}
