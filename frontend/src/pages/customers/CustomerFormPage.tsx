import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  createCustomer,
  getCustomerDetail,
  updateCustomer,
} from '../../services/customerService'
import { useAccess } from '../../utils/access'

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
        setWhatsapp(c.whatsapp || '')
        setEmail(c.email || '')
        setCity(c.city || '')
        setAddress(c.address || '')
        setNotes(c.notes || '')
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
      setErrorMsg('Nama pelanggan wajib diisi minimal 2 huruf.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        name: cleanName,
        company_name: companyName.trim() || null,
        whatsapp: whatsapp.trim() || null,
        email: email.trim() || null,
        city: city.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      }
      if (isEdit && publicId) {
        const updated = await updateCustomer(publicId, payload)
        navigate(`/app/customers/${updated.public_id}`, {
          replace: true,
          state: { successMessage: `Profil '${updated.name}' berhasil diperbarui.` },
        })
      } else {
        const created = await createCustomer(payload)
        navigate(`/app/customers/${created.public_id}`, {
          replace: true,
          state: { successMessage: `Pelanggan '${created.name}' berhasil ditambahkan.` },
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
      title={isEdit ? 'Edit Pelanggan' : 'Tambah Pelanggan'}
      subtitle="Profil Kontak & Alamat Farm/Komunitas"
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
            title={isEdit ? 'Edit Data Pelanggan' : 'Tambah Pelanggan Baru'}
            subtitle="Data pelanggan dipakai untuk tagihan rutin (Pemasukan Tetap) & Invoice A4."
            backTo={isEdit && publicId ? `/app/customers/${publicId}` : '/app/customers'}
            backLabel={isEdit ? 'Detail Pelanggan' : 'Daftar Pelanggan'}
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
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Memuat profil pelanggan...
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-5"
            >
              <div>
                <label htmlFor="cust-name" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Nama Pelanggan *
                </label>
                <input
                  id="cust-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Bapak Hendra Wijaya"
                  className="pond-input mt-0.5 w-full px-3 font-bold"
                />
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                <div>
                  <label htmlFor="cust-wa" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    No. WhatsApp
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
                <div>
                  <label htmlFor="cust-city" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Kota / Kabupaten
                  </label>
                  <input
                    id="cust-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Contoh: Surabaya"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                <div>
                  <label htmlFor="cust-company" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Nama Usaha / Komunitas (Opsional)
                  </label>
                  <input
                    id="cust-company"
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Contoh: Kolam Koi Puri Asri"
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
                <div>
                  <label htmlFor="cust-email" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                    Email (Opsional)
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
              </div>

              <div>
                <label htmlFor="cust-address" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Alamat Lengkap
                </label>
                <textarea
                  id="cust-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat pengiriman atau lokasi kolam pelanggan"
                  className="pond-input mt-0.5 w-full p-2.5"
                />
              </div>

              <div>
                <label htmlFor="cust-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                  Catatan Khusus (Opsional)
                </label>
                <textarea
                  id="cust-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Jadwal perawatan rutin, ukuran kolam, atau preferensi pengiriman"
                  className="pond-input mt-0.5 w-full p-2.5"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="pond-btn-primary mt-1 min-h-[44px] w-full px-4 text-[13.5px] disabled:opacity-55"
              >
                {submitting ? 'Menyimpan Pelanggan...' : 'Simpan Pelanggan'}
              </button>
            </form>
          )}
        </div>
      )}
    </AppShell>
  )
}
