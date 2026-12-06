import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  createCustomer,
  getCustomerDetail,
  refreshCustomerSuggestionsCache,
  updateCustomer,
} from '../../services/customerService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

export function CustomerFormPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const isEdit = Boolean(publicId)
  const navigate = useNavigate()
  const { canAccess } = useAccess()
  const canEdit = canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')

  const [name, setName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [email, setEmail] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [txCount, setTxCount] = useState(0)
  const [txTotalSpent, setTxTotalSpent] = useState('0.00')
  const [loading, setLoading] = useState(isEdit)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!isEdit || !publicId || !canEdit) return
    setLoading(true)
    getCustomerDetail(publicId)
      .then((res) => {
        const c = res.customer
        setName(c.name)
        setCompanyName(c.company_name || '')
        setWhatsapp(c.whatsapp || c.phone || '')
        setEmail(c.email || '')
        setCity(c.city || '')
        setAddress(c.address || '')
        setNotes(c.notes || '')
        setTxCount(res.summary.pos_transaction_count)
        setTxTotalSpent(res.summary.total_pos_spent)
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat profil pelanggan.')
      })
      .finally(() => setLoading(false))
  }, [canEdit, isEdit, publicId])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canEdit || submitting) return
    setErrorMsg('')

    const cleanName = name.trim()
    if (cleanName.length < 2) {
      setErrorMsg('Nama pembeli / pelanggan wajib diisi minimal 2 huruf.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        name: cleanName,
        company_name: companyName.trim() || null,
        whatsapp: whatsapp.trim() || null,
        phone: whatsapp.trim() || null,
        email: email.trim() || null,
        city: city.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      }
      if (isEdit && publicId) {
        const updated = await updateCustomer(publicId, payload)
        void refreshCustomerSuggestionsCache()
        navigate(`/app/customers/${updated.public_id}`, {
          replace: true,
          state: {
            successMessage: updated.offline_queued
              ? `Perubahan '${updated.name}' disimpan offline di HP & akan disinkronkan saat online.`
              : `Profil '${updated.name}' berhasil diperbarui.`,
          },
        })
      } else {
        const created = await createCustomer(payload)
        void refreshCustomerSuggestionsCache()
        navigate(created.offline_queued ? '/app/customers' : `/app/customers/${created.public_id}`, {
          replace: true,
          state: {
            successMessage: created.offline_queued
              ? `Pelanggan '${created.name}' disimpan offline di HP & akan dikirim ke server saat online.`
              : `Pelanggan '${created.name}' berhasil ditambahkan.`,
          },
        })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data pelanggan.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell
      title={isEdit ? 'Lengkapi Profil Pelanggan' : 'Tambah Pelanggan'}
      subtitle="Data Pembeli, Toko/Perusahaan, & Kontak Farm"
    >
      {!canEdit ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mengubah Pelanggan"
          message="Peran akun Anda belum memiliki izin menambah atau mengubah data pelanggan."
        />
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title={isEdit ? 'Lengkapi / Edit Pelanggan' : 'Tambah Pelanggan Baru'}
            subtitle="Data member dipakai untuk Smart Search kasir, riwayat belanja, & tagihan rutin A4."
            backTo={isEdit && publicId ? `/app/customers/${publicId}` : '/app/customers'}
            backLabel={isEdit ? 'Detail Pelanggan' : 'Data Pelanggan'}
          />

          {isEdit && !loading && (
            <section className="grid grid-cols-2 gap-[6px]">
              <div className="pond-card p-[8px] lg:p-3.5">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">Jumlah Transaksi</p>
                <p className="mt-0.5 text-[15px] font-extrabold text-[#063A5E] lg:text-[18px]">
                  {txCount} Nota POS
                </p>
              </div>
              <div className="pond-card p-[8px] lg:p-3.5">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Belanja</p>
                <p className="mt-0.5 text-[15px] font-extrabold text-[#0A6EBD] lg:text-[18px]">
                  {formatRupiah(txTotalSpent)}
                </p>
              </div>
            </section>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {loading ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan profil pelanggan..." />
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-5"
            >
              <div>
                <label htmlFor="cust-name" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nama Pembeli / Pelanggan *
                </label>
                <input
                  id="cust-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Pak Slamet / Bapak Hendra Wijaya"
                  className="pond-input mt-0.5 w-full px-3 font-bold"
                />
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                <div>
                  <label htmlFor="cust-company" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Nama Perusahaan / Toko (Opsional)
                  </label>
                  <input
                    id="cust-company"
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Contoh: Toko Koi Jaya"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
                <div>
                  <label htmlFor="cust-wa" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Nomor HP / WhatsApp (Opsional)
                  </label>
                  <input
                    id="cust-wa"
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                <div>
                  <label htmlFor="cust-email" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Alamat Email (Opsional)
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
                <div>
                  <label htmlFor="cust-city" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Kota / Kabupaten (Opsional)
                  </label>
                  <input
                    id="cust-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Contoh: Blitar / Surabaya"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="cust-address" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Alamat Lengkap (Opsional)
                </label>
                <textarea
                  id="cust-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat lengkap pengiriman atau lokasi usaha pelanggan"
                  className="pond-input w-full p-2.5"
                />
                <GpsAddressCaptureButton
                  value={address}
                  onChange={(nextAddress) => setAddress(nextAddress)}
                  label="Ambil Alamat GPS"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="cust-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Catatan (Opsional)
                </label>
                <textarea
                  id="cust-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferensi ikan, jam kirim, atau catatan tambahan"
                  className="pond-input w-full p-2.5"
                />
                <VoiceMicButton
                  value={notes}
                  onChange={setNotes}
                  label="Dikte Catatan Pelanggan"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
              >
                {submitting
                  ? 'Menyimpan...'
                  : isEdit
                    ? 'Simpan Perubahan'
                    : 'Simpan Pelanggan'}
              </button>
            </form>
          )}
        </div>
      )}
    </AppShell>
  )
}
