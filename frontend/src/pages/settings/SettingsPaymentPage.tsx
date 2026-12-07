import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type { PaymentAccountItem, PosSettings } from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { resolveMediaUrl } from '../../utils/media'
import { uploadQrisImageWithMitigation } from '../../utils/qrisUpload'

export function SettingsPaymentPage() {
  const { user, refreshUser } = useAuth()
  const { canAccess } = useAccess()
  const canViewSettings = canAccess('settings', 'view')
  const isOwner = user?.role === 'owner'
  const canEditPos = canAccess('settings', 'create_edit') || user?.role === 'branch_admin'

  const [posSettings, setPosSettings] = useState<PosSettings | null>(null)
  const [bankAccounts, setBankAccounts] = useState<PaymentAccountItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [payCash, setPayCash] = useState(true)
  const [payTransfer, setPayTransfer] = useState(true)
  const [payQris, setPayQris] = useState(true)
  const [payTempo, setPayTempo] = useState(false)
  const [savingMethods, setSavingMethods] = useState(false)
  const [uploadingQris, setUploadingQris] = useState(false)

  // Form Inline Rekening Bank (Non-Modal)
  const [bankFormOpen, setBankFormOpen] = useState(false)
  const [editingBank, setEditingBank] = useState<PaymentAccountItem | null>(null)
  const [bankName, setBankName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [accountHolder, setAccountHolder] = useState('')
  const [bankActive, setBankActive] = useState(true)
  const [savingBank, setSavingBank] = useState(false)

  const loadAll = useCallback(async () => {
    if (!canViewSettings) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [posRes, banksRes] = await Promise.all([
        apiRequest<PosSettings>('/v1/settings/pos'),
        apiRequest<PaymentAccountItem[]>('/v1/settings/bank-accounts'),
      ])
      setPosSettings(posRes)
      setPayCash(posRes.pay_cash_enabled)
      setPayTransfer(posRes.pay_transfer_enabled)
      setPayQris(posRes.pay_qris_enabled)
      setPayTempo(posRes.pay_tempo_enabled)
      setBankAccounts(banksRes)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat pengaturan pembayaran.',
      })
    } finally {
      setLoading(false)
    }
  }, [canViewSettings])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleSaveMethods() {
    if (!canEditPos || savingMethods) return
    setSavingMethods(true)
    setFeedback(null)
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
      setPosSettings(updated)
      setFeedback({ type: 'ok', text: 'Metode pembayaran kasir berhasil disimpan.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan metode pembayaran.',
      })
    } finally {
      setSavingMethods(false)
    }
  }

  async function handleQrisUpload(event: ChangeEvent<HTMLInputElement>) {
    const inputEl = event.currentTarget
    const file = inputEl.files?.[0]
    if (!file || !canEditPos || uploadingQris) {
      inputEl.value = ''
      return
    }

    setUploadingQris(true)
    setFeedback({ type: 'ok', text: 'Menyiapkan dan menyimpan gambar QRIS ke WebP...' })
    try {
      const updated = await uploadQrisImageWithMitigation(file)
      setPosSettings(updated)
      await refreshUser()
      setFeedback({ type: 'ok', text: 'Gambar QRIS statis Farm berhasil diperbarui.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Gagal mengunggah gambar QRIS. Pastikan file foto QRIS valid lalu coba lagi.',
      })
    } finally {
      try {
        inputEl.value = ''
      } catch {
        // Abaikan bila WebView sudah me-reset input
      }
      setUploadingQris(false)
    }
  }

  function openAddBank() {
    setEditingBank(null)
    setBankName('')
    setAccountNumber('')
    setAccountHolder('')
    setBankActive(true)
    setBankFormOpen(true)
  }

  function openEditBank(acc: PaymentAccountItem) {
    setEditingBank(acc)
    setBankName(acc.bank_name)
    setAccountNumber(acc.account_number)
    setAccountHolder(acc.account_holder)
    setBankActive(acc.is_active)
    setBankFormOpen(true)
  }

  async function handleSaveBank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isOwner || savingBank) return
    setSavingBank(true)
    setFeedback(null)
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
        setFeedback({ type: 'ok', text: `Rekening ${bankName.trim()} berhasil diperbarui.` })
      } else {
        await apiRequest<PaymentAccountItem>('/v1/settings/bank-accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setFeedback({ type: 'ok', text: `Rekening ${bankName.trim()} berhasil ditambahkan.` })
      }
      setBankFormOpen(false)
      const banksRes = await apiRequest<PaymentAccountItem[]>('/v1/settings/bank-accounts')
      setBankAccounts(banksRes)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan rekening bank.',
      })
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
      setFeedback({
        type: 'ok',
        text: `Rekening ${acc.bank_name} (${acc.account_number}) dihapus.`,
      })
      const banksRes = await apiRequest<PaymentAccountItem[]>('/v1/settings/bank-accounts')
      setBankAccounts(banksRes)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus rekening bank.',
      })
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
    <AppShell title="Pembayaran & QRIS" subtitle="Metode Bayar, Bank & QRIS WebP">
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Pembayaran Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka Pengaturan Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Pembayaran, Bank & QRIS"
            subtitle="Aktifkan metode bayar kasir, kelola rekening transfer, dan unggah gambar QRIS statis."
          />
          <SettingsFeedbackBanner feedback={feedback} />

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="detail" label="Menyiapkan metode bayar kasir..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan rekening transfer & QRIS..." />
            </div>
          ) : (
            <>
              <section className="pond-card anim-panel-enter p-3 lg:p-5">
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
                      className={`anim-bounce-card flex flex-col justify-between rounded-[14px] border p-2.5 text-left disabled:opacity-65 lg:p-3 ${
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
                    onClick={() => void handleSaveMethods()}
                    className="pond-btn-primary anim-bounce-btn mt-3 w-full text-[13.5px] disabled:opacity-60 lg:w-auto lg:px-5"
                  >
                    {savingMethods ? 'Menyimpan...' : 'Simpan Metode Bayar'}
                  </button>
                )}
              </section>

              <section className="pond-card anim-panel-enter p-3 lg:p-5">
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
                      className="pond-btn-primary anim-bounce-btn px-3 text-[12.5px]"
                    >
                      + Tambah Rekening
                    </button>
                  )}
                </div>

                {bankFormOpen && (
                  <form
                    onSubmit={(e) => void handleSaveBank(e)}
                    className="anim-panel-enter mt-3 rounded-[14px] border border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="pond-h2 text-[var(--blue-deep)]">
                        {editingBank ? 'Edit Rekening Bank' : 'Tambah Rekening Bank'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setBankFormOpen(false)}
                        className="pond-meta font-bold text-[var(--text-muted)]"
                      >
                        Batal
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Nama Bank / E-Wallet</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={80}
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="BCA / BRI / Mandiri"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Nomor Rekening</label>
                        <input
                          type="text"
                          required
                          minLength={3}
                          maxLength={60}
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="1234567890"
                          className="pond-input w-full px-3 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Pemilik Rekening (a.n.)</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={120}
                          value={accountHolder}
                          onChange={(e) => setAccountHolder(e.target.value)}
                          placeholder="Budi Santoso"
                          className="pond-input w-full px-3"
                        />
                      </div>
                    </div>
                    <label className="flex items-center justify-between rounded-[10px] border border-[var(--border)] bg-white px-3 py-2">
                      <span className="text-[12.5px] font-bold">Rekening Aktif di Kasir</span>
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
                      className="pond-btn-primary anim-bounce-btn w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
                    >
                      {savingBank ? 'Menyimpan...' : editingBank ? 'Simpan Perubahan' : 'Simpan Rekening'}
                    </button>
                  </form>
                )}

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
                              className="anim-bounce-btn h-[32px] flex-1 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteBank(acc)}
                              className="anim-bounce-btn h-[32px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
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

              <section className="pond-card anim-panel-enter p-3 lg:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="flex h-[116px] w-[116px] shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg)]">
                    {qrisSrc ? (
                      <img
                        src={qrisSrc}
                        alt="QRIS Statis Farm"
                        className="h-full w-full bg-white object-contain p-1"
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
                      <label className="anim-bounce-btn mt-2.5 inline-flex min-h-[44px] cursor-pointer items-center rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3.5 text-[13px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/*"
                          onChange={(e) => void handleQrisUpload(e)}
                          disabled={uploadingQris}
                          data-testid="payment-qris-file-input"
                          className="hidden"
                        />
                        {uploadingQris
                          ? 'Mengunggah QRIS...'
                          : qrisSrc
                            ? 'Ganti Gambar QRIS'
                            : '+ Upload Gambar QRIS'}
                      </label>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
