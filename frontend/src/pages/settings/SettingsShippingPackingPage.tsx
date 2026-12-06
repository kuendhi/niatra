import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type {
  PackingFeeItem,
  ShippingMethodType,
  ShippingRateItem,
} from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

const METHOD_LABELS: Record<ShippingMethodType, string> = {
  bus: 'Bus',
  kereta: 'Kereta',
  kargo_udara: 'Kargo Udara',
  kurir_lokal: 'Kurir Lokal',
  ambil_farm: 'Ambil di Farm',
}

export function SettingsShippingPackingPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canViewSettings = canAccess('settings', 'view')
  const canEdit = canAccess('settings', 'create_edit') || user?.role === 'branch_admin'

  const [shippingRates, setShippingRates] = useState<ShippingRateItem[]>([])
  const [packingFees, setPackingFees] = useState<PackingFeeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Form Inline Ekspedisi
  const [shipFormOpen, setShipFormOpen] = useState(false)
  const [editingShip, setEditingShip] = useState<ShippingRateItem | null>(null)
  const [methodType, setMethodType] = useState<ShippingMethodType>('kereta')
  const [providerName, setProviderName] = useState('')
  const [regionNote, setRegionNote] = useState('')
  const [baseFee, setBaseFee] = useState('0')
  const [shipActive, setShipActive] = useState(true)
  const [savingShip, setSavingShip] = useState(false)

  // Form Inline Packing
  const [packFormOpen, setPackFormOpen] = useState(false)
  const [editingPack, setEditingPack] = useState<PackingFeeItem | null>(null)
  const [packName, setPackName] = useState('')
  const [capacityNote, setCapacityNote] = useState('')
  const [feeAmount, setFeeAmount] = useState('0')
  const [packActive, setPackActive] = useState(true)
  const [savingPack, setSavingPack] = useState(false)

  const loadAll = useCallback(async () => {
    if (!canViewSettings) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [ships, packs] = await Promise.all([
        apiRequest<ShippingRateItem[]>('/v1/settings/operations/shipping'),
        apiRequest<PackingFeeItem[]>('/v1/settings/operations/packing'),
      ])
      setShippingRates(ships)
      setPackingFees(packs)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat tarif ekspedisi & packing.',
      })
    } finally {
      setLoading(false)
    }
  }, [canViewSettings])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  function openAddShip() {
    setEditingShip(null)
    setMethodType('kereta')
    setProviderName('')
    setRegionNote('')
    setBaseFee('0')
    setShipActive(true)
    setShipFormOpen(true)
  }

  function openEditShip(item: ShippingRateItem) {
    setEditingShip(item)
    setMethodType(item.method_type)
    setProviderName(item.provider_name)
    setRegionNote(item.region_note || '')
    setBaseFee(String(Number(item.base_fee)))
    setShipActive(item.is_active)
    setShipFormOpen(true)
  }

  async function handleSaveShip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingShip || !canEdit) return
    setSavingShip(true)
    setFeedback(null)
    try {
      const payload = {
        method_type: methodType,
        provider_name: providerName.trim(),
        region_note: regionNote.trim() || null,
        base_fee: Number(baseFee || 0).toFixed(2),
        is_active: shipActive,
      }
      if (editingShip) {
        await apiRequest<ShippingRateItem>(
          `/v1/settings/operations/shipping/${editingShip.public_id}`,
          { method: 'PUT', body: JSON.stringify(payload) },
        )
        setFeedback({ type: 'ok', text: `Ekspedisi "${providerName.trim()}" berhasil diperbarui.` })
      } else {
        await apiRequest<ShippingRateItem>('/v1/settings/operations/shipping', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setFeedback({ type: 'ok', text: `Ekspedisi "${providerName.trim()}" berhasil ditambahkan.` })
      }
      setShipFormOpen(false)
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan ekspedisi.',
      })
    } finally {
      setSavingShip(false)
    }
  }

  async function handleToggleShip(item: ShippingRateItem) {
    if (!canEdit) return
    try {
      await apiRequest<ShippingRateItem>(`/v1/settings/operations/shipping/${item.public_id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !item.is_active }),
      })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status ekspedisi.',
      })
    }
  }

  async function handleDeleteShip(item: ShippingRateItem) {
    if (!canEdit) return
    try {
      await apiRequest<{ status: string }>(`/v1/settings/operations/shipping/${item.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `Ekspedisi "${item.provider_name}" dihapus.` })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus ekspedisi.',
      })
    }
  }

  function openAddPack() {
    setEditingPack(null)
    setPackName('')
    setCapacityNote('')
    setFeeAmount('0')
    setPackActive(true)
    setPackFormOpen(true)
  }

  function openEditPack(item: PackingFeeItem) {
    setEditingPack(item)
    setPackName(item.pack_name)
    setCapacityNote(item.capacity_note || '')
    setFeeAmount(String(Number(item.fee_amount)))
    setPackActive(item.is_active)
    setPackFormOpen(true)
  }

  async function handleSavePack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingPack || !canEdit) return
    setSavingPack(true)
    setFeedback(null)
    try {
      const payload = {
        pack_name: packName.trim(),
        capacity_note: capacityNote.trim() || null,
        fee_amount: Number(feeAmount || 0).toFixed(2),
        is_active: packActive,
      }
      if (editingPack) {
        await apiRequest<PackingFeeItem>(
          `/v1/settings/operations/packing/${editingPack.public_id}`,
          { method: 'PUT', body: JSON.stringify(payload) },
        )
        setFeedback({ type: 'ok', text: `Paket "${packName.trim()}" berhasil diperbarui.` })
      } else {
        await apiRequest<PackingFeeItem>('/v1/settings/operations/packing', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setFeedback({ type: 'ok', text: `Paket "${packName.trim()}" berhasil ditambahkan.` })
      }
      setPackFormOpen(false)
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan biaya packing.',
      })
    } finally {
      setSavingPack(false)
    }
  }

  async function handleTogglePack(item: PackingFeeItem) {
    if (!canEdit) return
    try {
      await apiRequest<PackingFeeItem>(`/v1/settings/operations/packing/${item.public_id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !item.is_active }),
      })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status packing.',
      })
    }
  }

  async function handleDeletePack(item: PackingFeeItem) {
    if (!canEdit) return
    try {
      await apiRequest<{ status: string }>(`/v1/settings/operations/packing/${item.public_id}`, {
        method: 'DELETE',
      })
      setFeedback({ type: 'ok', text: `Paket "${item.pack_name}" dihapus.` })
      await loadAll()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus paket packing.',
      })
    }
  }

  return (
    <AppShell title="Ekspedisi & Packing" subtitle="Ongkir Koi & Box Oksigen">
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Logistik Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka Pengaturan Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Tarif Ekspedisi & Biaya Packing"
            subtitle="Atur preset tarif pengiriman koi (Titipan Ongkir) dan biaya box styrofoam oksigen untuk Kasir POS."
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan tarif ekspedisi..." />
              <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan biaya packing..." />
            </div>
          ) : (
            <>
              {/* Blok 1: Tarif Ekspedisi */}
              <section className="pond-card p-3 lg:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">Tarif Ekspedisi Koi</h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Kalog, KIB, Bus Malam, Kargo Udara, atau Ambil di Farm.
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={openAddShip}
                      className="pond-btn-primary px-3 text-[12.5px]"
                    >
                      + Tambah Ekspedisi
                    </button>
                  )}
                </div>

                {shipFormOpen && (
                  <form
                    onSubmit={(e) => void handleSaveShip(e)}
                    className="mt-3 space-y-2.5 rounded-[14px] border border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="pond-h2 text-[var(--blue-deep)]">
                        {editingShip ? 'Edit Tarif Ekspedisi' : 'Tambah Tarif Ekspedisi'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShipFormOpen(false)}
                        className="pond-meta font-bold text-[var(--text-muted)]"
                      >
                        Batal
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Jenis Ekspedisi</label>
                        <select
                          value={methodType}
                          onChange={(e) => setMethodType(e.target.value as ShippingMethodType)}
                          className="pond-input w-full px-3"
                        >
                          {Object.entries(METHOD_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">
                          Nama Layanan / Ekspedisi
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={100}
                          value={providerName}
                          onChange={(e) => setProviderName(e.target.value)}
                          placeholder="Kalog Express / Bus Malam"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <label className="block text-[12px] font-bold">Catatan Wilayah</label>
                        <input
                          type="text"
                          maxLength={120}
                          value={regionNote}
                          onChange={(e) => setRegionNote(e.target.value.slice(0, 120))}
                          placeholder="Pulau Jawa / Dalam Kota"
                          className="pond-input w-full px-3"
                        />
                        <VoiceMicButton
                          value={regionNote}
                          onChange={(nextVal) => setRegionNote(nextVal.slice(0, 120))}
                          label="Dikte Wilayah"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Tarif Dasar (Rp)</label>
                        <input
                          type="number"
                          required
                          min={0}
                          step="any"
                          value={baseFee}
                          onChange={(e) => setBaseFee(e.target.value)}
                          className="pond-input w-full px-3 font-extrabold tabular-nums"
                        />
                      </div>
                    </div>
                    <label className="flex items-center justify-between rounded-[10px] border border-[var(--border)] bg-white px-3 py-2">
                      <span className="text-[12.5px] font-bold">Tersedia saat Transaksi</span>
                      <input
                        type="checkbox"
                        checked={shipActive}
                        onChange={(e) => setShipActive(e.target.checked)}
                        className="h-4 w-4 accent-[var(--blue-pond)]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingShip}
                      className="pond-btn-primary w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
                    >
                      {savingShip ? 'Menyimpan...' : 'Simpan Ekspedisi'}
                    </button>
                  </form>
                )}

                {shippingRates.length === 0 ? (
                  <div className="mt-2.5 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3 text-center">
                    <p className="pond-body text-[var(--text-muted)]">Belum ada tarif ekspedisi diatur.</p>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
                    {shippingRates.map((item) => (
                      <article
                        key={item.public_id}
                        className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-1.5 py-0.5 font-bold text-[var(--blue-pond)]">
                              {METHOD_LABELS[item.method_type]}
                            </span>
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => void handleToggleShip(item)}
                              className={`pond-chip pond-meta px-1.5 py-0.5 font-bold ${
                                item.is_active
                                  ? 'bg-[var(--blue-pond)] text-white'
                                  : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                              }`}
                            >
                              {item.is_active ? 'Aktif' : 'Off'}
                            </button>
                          </div>
                          <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                            {item.provider_name}
                          </p>
                          <p className="pond-meta line-clamp-1 text-[var(--text-muted)]">
                            {item.region_note || 'Semua wilayah'}
                          </p>
                          <p className="pond-price mt-1 font-extrabold text-[var(--blue-pond)]">
                            {formatRupiah(item.base_fee)}
                          </p>
                        </div>

                        {canEdit && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditShip(item)}
                              className="h-[32px] flex-1 rounded-[8px] border border-[var(--border)] bg-white text-[12px] font-bold text-[var(--blue-pond)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteShip(item)}
                              className="h-[32px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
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

              {/* Blok 2: Biaya Packing */}
              <section className="pond-card p-3 lg:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                      Biaya Packing (Styrofoam &amp; Oksigen)
                    </h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Paket box pengiriman aman untuk menjaga koi tetap sehat di perjalanan.
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={openAddPack}
                      className="pond-btn-primary px-3 text-[12.5px]"
                    >
                      + Tambah Packing
                    </button>
                  )}
                </div>

                {packFormOpen && (
                  <form
                    onSubmit={(e) => void handleSavePack(e)}
                    className="mt-3 space-y-2.5 rounded-[14px] border border-[var(--blue-pond)]/35 bg-[var(--blue-water-bg-2)] p-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="pond-h2 text-[var(--blue-deep)]">
                        {editingPack ? 'Edit Biaya Packing' : 'Tambah Paket Packing'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setPackFormOpen(false)}
                        className="pond-meta font-bold text-[var(--text-muted)]"
                      >
                        Batal
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Nama Paket Packing</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={100}
                          value={packName}
                          onChange={(e) => setPackName(e.target.value)}
                          placeholder="Box Sedang + Oksigen"
                          className="pond-input w-full px-3"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <label className="block text-[12px] font-bold">
                          Catatan Kapasitas Ikan
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={capacityNote}
                          onChange={(e) => setCapacityNote(e.target.value.slice(0, 120))}
                          placeholder="1-3 ekor ukuran < 35 cm"
                          className="pond-input w-full px-3"
                        />
                        <VoiceMicButton
                          value={capacityNote}
                          onChange={(nextVal) => setCapacityNote(nextVal.slice(0, 120))}
                          label="Dikte Kapasitas"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[12px] font-bold">Biaya Packing (Rp)</label>
                        <input
                          type="number"
                          required
                          min={0}
                          step="any"
                          value={feeAmount}
                          onChange={(e) => setFeeAmount(e.target.value)}
                          className="pond-input w-full px-3 font-extrabold tabular-nums"
                        />
                      </div>
                    </div>
                    <label className="flex items-center justify-between rounded-[10px] border border-[var(--border)] bg-white px-3 py-2">
                      <span className="text-[12.5px] font-bold">Paket Packing Aktif</span>
                      <input
                        type="checkbox"
                        checked={packActive}
                        onChange={(e) => setPackActive(e.target.checked)}
                        className="h-4 w-4 accent-[var(--blue-pond)]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={savingPack}
                      className="pond-btn-primary w-full min-h-[42px] text-[13px] disabled:opacity-60 sm:w-auto sm:px-5"
                    >
                      {savingPack ? 'Menyimpan...' : 'Simpan Biaya Packing'}
                    </button>
                  </form>
                )}

                {packingFees.length === 0 ? (
                  <div className="mt-2.5 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3 text-center">
                    <p className="pond-body text-[var(--text-muted)]">Belum ada biaya packing diatur.</p>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-3">
                    {packingFees.map((item) => (
                      <article
                        key={item.public_id}
                        className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-white p-2.5 lg:p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-1.5 py-0.5 font-bold text-[var(--blue-pond)]">
                              Box Oksigen
                            </span>
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => void handleTogglePack(item)}
                              className={`pond-chip pond-meta px-1.5 py-0.5 font-bold ${
                                item.is_active
                                  ? 'bg-[var(--blue-pond)] text-white'
                                  : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                              }`}
                            >
                              {item.is_active ? 'Aktif' : 'Off'}
                            </button>
                          </div>
                          <p className="pond-h2 mt-1.5 line-clamp-1 text-[var(--blue-navy-text)]">
                            {item.pack_name}
                          </p>
                          <p className="pond-meta line-clamp-1 text-[var(--text-muted)]">
                            {item.capacity_note || 'Kapasitas standar'}
                          </p>
                          <p className="pond-price mt-1 font-extrabold text-[var(--blue-pond)]">
                            {formatRupiah(item.fee_amount)}
                          </p>
                        </div>

                        {canEdit && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPack(item)}
                              className="h-[32px] flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[12px] font-bold text-[var(--blue-pond)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePack(item)}
                              className="h-[32px] rounded-[8px] border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 text-[12px] font-bold text-[var(--danger)]"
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
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
