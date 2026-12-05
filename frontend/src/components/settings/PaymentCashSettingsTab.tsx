import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../services/api'
import type { PaymentAccountItem, PosSettings } from '../../types/niatra'
import { resolveMediaUrl } from '../../utils/media'
import { BottomSheetModal } from '../BottomSheetModal'

interface PaymentCashSettingsTabProps {
  posSettings: PosSettings | null
  bankAccounts: PaymentAccountItem[]
  isOwner: boolean
  canEditPos: boolean
  onPosUpdated: (next: PosSettings) => void
  onReloadBanks: () => Promise<void>
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function PaymentCashSettingsTab({
  posSettings,
  bankAccounts,
  isOwner,
  canEditPos,
  onPosUpdated,
  onReloadBanks,
  onFeedback,
}: PaymentCashSettingsTabProps) {
  const [payCash, setPayCash] = useState(true)
  const [payTransfer, setPayTransfer] = useState(true)
  const [payQris, setPayQris] = useState(true)
  const [payTempo, setPayTempo] = useState(false)
  const [savingMethods, setSavingMethods] = useState(false)
  const [uploadingQris, setUploadingQris] = useState(false)

  // Modal Rekening Bank
  const [bankModalOpen, setBankModalOpen] = useState(false)
  const [editingBank, setEditingBank] = useState<PaymentAccountItem | null>(null)
  const [bankName, setBankName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [accountHolder, setAccountHolder] = useState('')
  const [bankActive, setBankActive] = useState(true)
  const [savingBank, setSavingBank] = useState(false)

  useEffect(() => {
    if (!posSettings) return
    setPayCash(posSettings.pay_cash_enabled)
    setPayTransfer(posSettings.pay_transfer_enabled)
    setPayQris(posSettings.pay_qris_enabled)
    setPayTempo(posSettings.pay_tempo_enabled)
  }, [posSettings])

  async function handleSaveMethods() {
    if (!canEditPos || savingMethods) return
    setSavingMethods(true)
    try {
      const updated = await apiRequest<PosSettings>('/v1/settings/pos', {
        method: 'PUT',
        body: JSON.stringify({
          pay_cash_enabled: payCash,
          pay_transfer_enabled: payTransfer,
          pay_qris_enabled: payQris,
          pay_tempo_enabled: payTempo,
        }),
      })
      onPosUpdated(updated)
      onFeedback('ok', 'Metode pembayaran kasir berhasil disimpan.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan metode pembayaran.',
      )
    } finally {
      setSavingMethods(false)
    }
  }

  async function handleQrisUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !canEditPos || uploadingQris) return

    setUploadingQris(true)
    onFeedback('ok', 'Mengompresi dan menyimpan gambar QRIS ke WebP...')
    try {
      const formData = new FormData()
      formData.append('file', file)
      const updated = await apiRequest<PosSettings>('/v1/settings/qris', {
        method: 'POST',
        body: formData,
      })
      const cacheBusted = updated.qris_image_url
        ? {
            ...updated,
            qris_image_url: `${updated.qris_image_url}${updated.qris_image_url.includes('?') ? '&' : '?'}t=${Date.now()}`,
          }
        : updated
      onPosUpdated(cacheBusted)
      onFeedback('ok', 'Gambar QRIS statis Farm berhasil diperbarui.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal mengunggah gambar QRIS.',
      )
    } finally {
      setUploadingQris(false)
    }
  }

  function openAddBank() {
    setEditingBank(null)
    setBankName('')
    setAccountNumber('')
    setAccountHolder('')
    setBankActive(true)
    setBankModalOpen(true)
  }

  function openEditBank(acc: PaymentAccountItem) {
    setEditingBank(acc)
    setBankName(acc.bank_name)
    setAccountNumber(acc.account_number)
    setAccountHolder(acc.account_holder)
    setBankActive(acc.is_active)
    setBankModalOpen(true)
  }

  async function handleSaveBank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || savingBank) return
    setSavingBank(true)
    try {
      const payload = {
        bank_name: bankName.trim(),
        account_number: accountNumber.trim(),
        account_holder: accountHolder.trim(),
        is_active: bankActive,
      }
      if (editingBank) {
        await apiRequest<PaymentAccountItem>(`/v1/settings/bank-accounts/${editingBank.public_id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        onFeedback('ok', `Rekening ${bankName.trim()} berhasil diperbarui.`)
      } else {
        await apiRequest<PaymentAccountItem>('/v1/settings/bank-accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        onFeedback('ok', `Rekening ${bankName.trim()} berhasil ditambahkan.`)
      }
      setBankModalOpen(false)
      await onReloadBanks()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan rekening bank.',
      )
    } finally {
      setSavingBank(false)
    }
  }

  async function handleDeleteBank(acc: PaymentAccountItem) {
    if (!isOwner) return
    try {
      await apiRequest<{ status: string }>(`/v1/settings/bank-accounts/${acc.public_id}`, {
        method: 'DELETE',
      })
      onFeedback('ok', `Rekening ${acc.bank_name} (${acc.account_number}) dihapus.`)
      await onReloadBanks()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menghapus rekening bank.',
      )
    }
  }

  const qrisSrc = resolveMediaUrl(posSettings?.qris_image_url)

  const methods = [
    {
      key: 'cash',
      label: 'Tunai / Cash',
      desc: 'Uang tunai langsung di kasir',
      checked: payCash,
      onChange: () => setPayCash((v) => !v),
    },
    {
      key: 'transfer',
      label: 'Transfer Bank',
      desc: 'BCA, BRI, Mandiri, BNI, dll',
      checked: payTransfer,
      onChange: () => setPayTransfer((v) => !v),
    },
    {
      key: 'qris',
      label: 'QRIS Statis',
      desc: 'Scan QRIS farm di meja kasir',
      checked: payQris,
      onChange: () => setPayQris((v) => !v),
    },
    {
      key: 'tempo',
      label: 'Tempo / Kasbon',
      desc: 'Catat piutang pelanggan',
      checked: payTempo,
      onChange: () => setPayTempo((v) => !v),
    },
  ]

  return (
    <div className="flex flex-col gap-[8px] lg:gap-4">
      {/* Metode Pembayaran Aktif */}
      <section className="pond-card p-3 lg:p-5">
        <h2 className="pond-h2 text-[var(--blue-navy-text)]">Metode Pembayaran Kasir</h2>
        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
          Pilih cara bayar yang boleh dipilih saat transaksi penjualan koi atau pakan.
        </p>

        <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
          {methods.map((m) => (
            <button
              key={m.key}
              type="button"
              disabled={!canEditPos}
              onClick={m.onChange}
              aria-pressed={m.checked}
              className={`flex flex-col justify-between rounded-[14px] border p-2.5 text-left transition disabled:opacity-65 lg:p-3 ${
                m.checked
                  ? 'border-[var(--blue-pond)] bg-[var(--aqua-soft)]/60'
                  : 'border-[var(--border)] bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
                  {m.label}
                </span>
                <span
                  className={`pond-chip px-1.5 py-0.5 text-[10px] font-bold ${
                    m.checked
                      ? 'bg-[var(--blue-pond)] text-white'
                      : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {m.checked ? 'ON' : 'OFF'}
                </span>
              </div>
              <span className="pond-meta mt-1 text-[var(--text-muted)]">{m.desc}</span>
            </button>
          ))}
        </div>

        {canEditPos && (
          <button
            type="button"
            disabled={savingMethods}
            onClick={handleSaveMethods}
            className="pond-btn-primary mt-3 w-full text-[13.5px] disabled:opacity-60 lg:w-auto lg:px-5"
          >
            {savingMethods ? 'Menyimpan...' : 'Simpan Metode Bayar'}
          </button>
        )}
      </section>

      {/* Multi Rekening Bank */}
      <section className="pond-card p-3 lg:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Daftar Rekening Bank Farm</h2>
            <p className="pond-meta text-[var(--text-muted)]">
              Ditampilkan kepada pembeli saat memilih Transfer Bank.
            </p>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={openAddBank}
              className="pond-btn-primary px-3 text-[12.5px]"
            >
              + Tambah Rekening
            </button>
          )}
        </div>

        {bankAccounts.length === 0 ? (
          <div className="mt-2.5 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3 text-center">
            <p className="pond-body text-[var(--text-muted)]">
              Belum ada rekening bank terdaftar.
            </p>
          </div>
        ) : (
          <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
            {bankAccounts.map((acc) => (
              <article
                key={acc.public_id}
                className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
                      {acc.bank_name}
                    </span>
                    <span
                      className={`pond-chip pond-meta px-1.5 py-0.5 font-bold ${
                        acc.is_active
                          ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                          : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                      }`}
                    >
                      {acc.is_active ? 'Aktif' : 'Off'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[14px] font-extrabold tracking-tight text-[var(--blue-navy-text)] tabular-nums">
                    {acc.account_number}
                  </p>
                  <p className="pond-meta line-clamp-1 text-[var(--text-muted)]">
                    a.n. {acc.account_holder}
                  </p>
                </div>

                {isOwner && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditBank(acc)}
                      className="h-[30px] flex-1 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBank(acc)}
                      className="h-[30px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Upload & Preview QRIS Statis */}
      <section className="pond-card p-3 lg:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex h-[116px] w-[116px] shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg)]">
            {qrisSrc ? (
              <img
                src={qrisSrc}
                alt="QRIS Statis Farm"
                className="h-full w-full object-contain bg-white p-1"
              />
            ) : (
              <span className="pond-meta px-2 text-center font-bold text-[var(--text-muted)]">
                Belum Ada QRIS
              </span>
            )}
          </div>
          <div className="flex-1">
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Gambar QRIS Statis Farm</h2>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              Unggah foto QRIS toko Anda (otomatis dikompresi WebP aman) untuk ditampilkan di kasir.
            </p>
            {canEditPos && (
              <label className="mt-2.5 inline-flex min-h-[38px] cursor-pointer items-center rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3.5 text-[13px] font-bold text-[var(--blue-pond)] transition hover:bg-[var(--aqua-soft)]/80">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleQrisUpload}
                  disabled={uploadingQris}
                  className="hidden"
                />
                {uploadingQris ? 'Mengunggah QRIS...' : qrisSrc ? 'Ganti Gambar QRIS' : '+ Upload Gambar QRIS'}
              </label>
            )}
          </div>
        </div>
      </section>

      {/* Modal Tambah/Edit Rekening Bank */}
      <BottomSheetModal
        open={bankModalOpen}
        onClose={() => setBankModalOpen(false)}
        title={editingBank ? 'Edit Rekening Bank' : 'Tambah Rekening Bank'}
      >
        <form onSubmit={handleSaveBank} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nama Bank / E-Wallet
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="BCA / BRI / Mandiri"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nomor Rekening
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={60}
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="1234567890"
              className="pond-input w-full px-3 text-[14px] tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]">
              Nama Pemilik Rekening (a.n.)
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="Budi Santoso"
              className="pond-input w-full px-3 text-[14px]"
            />
          </div>
          <label className="flex items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
            <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
              Rekening Aktif di Kasir
            </span>
            <input
              type="checkbox"
              checked={bankActive}
              onChange={(e) => setBankActive(e.target.checked)}
              className="h-4 w-4 accent-[var(--blue-pond)]"
            />
          </label>
          <button
            type="submit"
            disabled={savingBank}
            className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
          >
            {savingBank ? 'Menyimpan...' : editingBank ? 'Simpan Perubahan' : 'Simpan Rekening'}
          </button>
        </form>
      </BottomSheetModal>
    </div>
  )
}
