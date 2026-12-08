import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { BottomSheetModal } from '../BottomSheetModal'
import { SmartCustomerNameInput } from '../SmartCustomerNameInput'
import { VoiceMicButton } from '../VoiceMicButton'
import {
  InvoiceItemsEditor,
  createEmptyInvoiceDraftRow,
  type InvoiceDraftItemRow,
} from './InvoiceItemsEditor'
import { type CustomerSuggestionDto } from '../../services/customerService'
import {
  RECURRING_FREQUENCY_LABELS,
  isCustomerInvoiceEditable,
  updateCustomerInvoice,
  type BillingMode,
  type CustomerInvoiceDto,
  type RecurringFrequency,
} from '../../services/invoiceService'
import { formatRupiah } from '../../utils/formatters'

interface InvoiceEditModalProps {
  invoice: CustomerInvoiceDto | null
  itemSuggestions: string[]
  canViewCost: boolean
  onClose: () => void
  onSaved: (updated: CustomerInvoiceDto) => void | Promise<void>
}

export function InvoiceEditModal({
  invoice,
  itemSuggestions,
  canViewCost,
  onClose,
  onSaved,
}: InvoiceEditModalProps) {
  const [customerName, setCustomerName] = useState('')
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerWhatsapp, setCustomerWhatsapp] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [billingMode, setBillingMode] = useState<BillingMode>('one_time')
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('monthly')
  const [recurringIntervalDays, setRecurringIntervalDays] = useState('30')
  const [notes, setNotes] = useState('')
  const [draftItems, setDraftItems] = useState<InvoiceDraftItemRow[]>([])
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!invoice) return
    setCustomerName(invoice.customer_name || '')
    setCustomerPublicId(invoice.customer_public_id || null)
    setCustomerWhatsapp(invoice.customer_whatsapp || '')
    setInvoiceDate(invoice.invoice_date || '')
    setDueDate(invoice.due_date || '')
    setBillingMode(invoice.billing_mode || 'one_time')
    setRecurringFrequency(invoice.recurring_frequency || 'monthly')
    setRecurringIntervalDays(
      invoice.recurring_interval_days ? String(invoice.recurring_interval_days) : '30',
    )
    setNotes(invoice.notes || '')
    setErrorMsg('')
    setDraftItems(
      invoice.items && invoice.items.length > 0
        ? invoice.items.map((it, idx) => ({
            ...createEmptyInvoiceDraftRow(),
            rowKey: `edit-${invoice.public_id}-${it.id || idx}-${idx}`,
            koiItemPublicId:
              it.source_ref_id && it.source_ref_id.startsWith('koi:')
                ? it.source_ref_id.slice(4)
                : null,
            itemName: it.item_name || '',
            itemNotes: it.item_notes || '',
            itemType: it.item_type || 'goods',
            qtyInput: String(Number(it.qty) || 1),
            unit: it.unit || 'unit',
            unitPriceInput: String(Math.round(Number(it.unit_price) || 0)),
            unitCostInput: '0',
            stockBadge: null,
          }))
        : [createEmptyInvoiceDraftRow()],
    )
  }, [invoice])

  const totalAmountPreview = useMemo(() => {
    return draftItems.reduce((acc, row) => {
      const qty = Math.max(0, Number(row.qtyInput) || 0)
      const price = Math.max(0, Number(row.unitPriceInput) || 0)
      return acc + qty * price
    }, 0)
  }, [draftItems])

  const eligibility = invoice ? isCustomerInvoiceEditable(invoice) : { canEdit: false, blockedReason: null }

  function handleCustomerPick(
    name: string,
    pubId: string | null,
    picked?: CustomerSuggestionDto,
  ) {
    setCustomerName(name)
    setCustomerPublicId(pubId)
    if (picked) {
      if (picked.whatsapp || picked.phone) {
        setCustomerWhatsapp(picked.whatsapp || picked.phone || '')
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!invoice || saving) return
    if (!eligibility.canEdit) {
      setErrorMsg(
        eligibility.blockedReason ||
          'Terkunci sesuai SAK: sudah ada DP/pembayaran atau sudah lunas.',
      )
      return
    }

    const validItems = draftItems.filter(
      (it) => it.itemName.trim().length >= 2 && Number(it.qtyInput) > 0,
    )
    if (validItems.length === 0) {
      setErrorMsg('Isi minimal 1 item barang atau jasa lengkap beserta jumlahnya.')
      return
    }
    if (totalAmountPreview <= 0) {
      setErrorMsg('Total nominal tagihan wajib lebih besar dari Rp 0.')
      return
    }
    if (dueDate && invoiceDate && dueDate < invoiceDate) {
      setErrorMsg('Tanggal jatuh tempo tidak boleh lebih awal dari tanggal tagihan.')
      return
    }
    if (
      !customerPublicId &&
      customerName.trim().length < 2 &&
      customerWhatsapp.trim().length < 6
    ) {
      setErrorMsg('Isi nama pelanggan minimal 2 huruf atau nomor WhatsApp.')
      return
    }

    setSaving(true)
    setErrorMsg('')
    try {
      const updated = await updateCustomerInvoice(invoice.public_id, {
        customer_id: customerPublicId || null,
        customer_name: customerName.trim() || null,
        customer_whatsapp: customerWhatsapp.trim() || null,
        invoice_date: invoiceDate || null,
        due_date: dueDate || null,
        billing_mode: billingMode,
        recurring_frequency: billingMode === 'recurring' ? recurringFrequency : null,
        recurring_interval_days:
          billingMode === 'recurring' && recurringFrequency === 'custom'
            ? Math.max(1, Number(recurringIntervalDays) || 30)
            : null,
        notes: notes.trim() || null,
        items: validItems.map((it) => ({
          koi_item_public_id: it.koiItemPublicId,
          item_code: it.itemCode || null,
          barcode: it.barcode || null,
          item_name: it.itemName.trim(),
          item_notes: it.itemNotes.trim() || null,
          item_type: it.itemType,
          qty: String(Math.max(0.01, Number(it.qtyInput) || 1)),
          unit: it.unit.trim() || 'unit',
          unit_price: String(Math.max(0, Number(it.unitPriceInput) || 0)),
          unit_cost: String(Math.max(0, Number(it.unitCostInput) || 0)),
        })),
      })
      await onSaved(updated)
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan perubahan invoice. Pastikan tagihan belum memiliki pembayaran.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheetModal
      open={Boolean(invoice)}
      onClose={onClose}
      title={invoice ? `Edit Invoice ${invoice.invoice_no}` : 'Edit Invoice'}
    >
      {invoice && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          data-testid="invoice-edit-form"
          className="space-y-3 pb-2"
        >
          <div className="rounded-[12px] border border-[#2EC5E6]/60 bg-[#EFF8FD] p-2.5 text-[11.5px] font-semibold text-[#063A5E]">
            Belum ada pembayaran (DP/cicilan) pada invoice ini. Perubahan otomatis membalik jurnal SAK lama, menyesuaikan stok gudang, piutang pelanggan, &amp; laporan keuangan.
          </div>

          {!eligibility.canEdit && (
            <div className="rounded-[12px] border border-[#F59E0B]/60 bg-[#FEF3C7] p-2.5 text-[12px] font-bold text-[#92400E]">
              {eligibility.blockedReason ||
                'Terkunci sesuai SAK: sudah ada DP/pembayaran atau sudah lunas.'}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-bold text-[#B91C1C]">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                Nama Pelanggan *
              </label>
              <SmartCustomerNameInput
                testId="invoice-edit-customer-name"
                value={customerName}
                customerPublicId={customerPublicId}
                onChange={handleCustomerPick}
                placeholder="Pilih atau ketik nama pelanggan"
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>

            <div>
              <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                No. WhatsApp (Opsional)
              </label>
              <input
                type="tel"
                value={customerWhatsapp}
                onChange={(e) => setCustomerWhatsapp(e.target.value)}
                placeholder="081234567890"
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>

            <div>
              <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                Tanggal Tagihan
              </label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>

            <div>
              <label className="pond-meta mb-1 block font-bold text-[#0B2A3F]">
                Jatuh Tempo (Opsional)
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="pond-input min-h-[44px] w-full px-3"
              />
            </div>
          </div>

          <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-2.5">
            <p className="pond-meta mb-1.5 font-bold text-[#063A5E]">Jenis Penagihan</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBillingMode('one_time')}
                className={`min-h-[44px] rounded-[11px] border px-3 text-[12.5px] font-extrabold transition ${
                  billingMode === 'one_time'
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                }`}
              >
                Satu Kali
              </button>
              <button
                type="button"
                onClick={() => setBillingMode('recurring')}
                className={`min-h-[44px] rounded-[11px] border px-3 text-[12.5px] font-extrabold transition ${
                  billingMode === 'recurring'
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                }`}
              >
                Rutin / Berulang
              </button>
            </div>

            {billingMode === 'recurring' && (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  value={recurringFrequency}
                  onChange={(e) => setRecurringFrequency(e.target.value as RecurringFrequency)}
                  className="pond-input min-h-[44px] w-full px-3"
                >
                  {(Object.keys(RECURRING_FREQUENCY_LABELS) as RecurringFrequency[]).map((fk) => (
                    <option key={fk} value={fk}>
                      {RECURRING_FREQUENCY_LABELS[fk]}
                    </option>
                  ))}
                </select>
                {recurringFrequency === 'custom' && (
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={recurringIntervalDays}
                    onChange={(e) => setRecurringIntervalDays(e.target.value)}
                    placeholder="Interval hari"
                    className="pond-input min-h-[44px] w-full px-3"
                  />
                )}
              </div>
            )}
          </div>

          <InvoiceItemsEditor
            rows={draftItems}
            itemSuggestions={itemSuggestions}
            canViewCost={canViewCost}
            compact
            onChangeRows={setDraftItems}
          />

          <div className="flex flex-col gap-1.5">
            <label className="pond-meta font-bold text-[#0B2A3F]">
              Catatan Invoice (Opsional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan tambahan tagihan..."
              className="pond-input w-full px-3 py-2 text-[12.5px]"
            />
            <VoiceMicButton
              value={notes}
              onChange={setNotes}
              label="Dikte Catatan Invoice"
            />
          </div>

          <div className="flex flex-col gap-2 rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#063A5E]">Total Tagihan Baru</span>
              <span className="text-[16px] font-extrabold text-[#0A6EBD] tabular-nums">
                {formatRupiah(totalAmountPreview)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[46px] rounded-[12px] border border-[#D6EBF7] bg-white px-4 text-[13px] font-bold text-[#063A5E] hover:bg-[#EFF8FD]"
              >
                Batal
              </button>
              <button
                type="submit"
                data-testid="invoice-edit-submit-btn"
                disabled={saving || !eligibility.canEdit}
                className="pond-btn-primary min-h-[48px] px-4 text-[13px] font-extrabold disabled:opacity-60"
              >
                {saving ? 'Menyimpan & Sinkron SAK...' : 'Simpan Perubahan Invoice'}
              </button>
            </div>
          </div>
        </form>
      )}
    </BottomSheetModal>
  )
}
