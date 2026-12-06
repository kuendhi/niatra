import { RupiahInput } from '../RupiahInput'
import { SmartItemNameInput, type StockChoiceResult } from '../SmartItemNameInput'
import { VoiceMicButton } from '../VoiceMicButton'
import { type InvoiceItemType } from '../../services/invoiceService'
import { formatRupiah } from '../../utils/formatters'

export interface InvoiceDraftItemRow {
  rowKey: string
  koiItemPublicId: string | null
  itemName: string
  itemNotes: string
  itemType: InvoiceItemType
  qtyInput: string
  unit: string
  unitPriceInput: string
  unitCostInput: string
  stockBadge: string | null
}

export function createEmptyInvoiceDraftRow(): InvoiceDraftItemRow {
  return {
    rowKey: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    koiItemPublicId: null,
    itemName: '',
    itemNotes: '',
    itemType: 'goods',
    qtyInput: '1',
    unit: 'unit',
    unitPriceInput: '0',
    unitCostInput: '0',
    stockBadge: null,
  }
}

interface InvoiceItemsEditorProps {
  rows: InvoiceDraftItemRow[]
  itemSuggestions?: string[]
  canViewCost?: boolean
  compact?: boolean
  onChangeRows: (updater: (prev: InvoiceDraftItemRow[]) => InvoiceDraftItemRow[]) => void
}

export function InvoiceItemsEditor({
  rows,
  itemSuggestions = [],
  canViewCost = false,
  compact = false,
  onChangeRows,
}: InvoiceItemsEditorProps) {
  function updateRow(rowKey: string, patch: Partial<InvoiceDraftItemRow>) {
    onChangeRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)))
  }

  function handleStockChoice(rowKey: string, choice: StockChoiceResult) {
    if (choice.action === 'use_stock' && choice.stockItem) {
      const stock = choice.stockItem
      updateRow(rowKey, {
        itemName: choice.itemName,
        itemType: 'goods',
        koiItemPublicId: stock.koi_item_public_id,
        unit: stock.unit_label || 'unit',
        unitPriceInput: stock.sell_price
          ? String(Math.round(Number(stock.sell_price)))
          : undefined,
        unitCostInput: stock.unit_cost
          ? String(Math.round(Number(stock.unit_cost)))
          : '0',
        stockBadge: `Ambil stok ${stock.source_badge} (sisa ${stock.available_qty})`,
      })
    } else {
      updateRow(rowKey, {
        itemName: choice.itemName,
        koiItemPublicId: null,
        stockBadge: 'Belum ada di gudang -> otomatis dibuatkan aset gudang baru (jika Barang)',
      })
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={compact ? 'text-[12.5px] font-extrabold text-[#063A5E]' : 'pond-h2 text-[#063A5E]'}>
          Rincian Item (Barang Gudang, Jasa, &amp; Lainnya)
        </p>
        <button
          type="button"
          data-testid="invoice-add-item-row-btn"
          onClick={() => onChangeRows((prev) => [...prev, createEmptyInvoiceDraftRow()])}
          className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
        >
          + Tambah Baris Item
        </button>
      </div>

      {rows.map((row, idx) => {
        const rowSubtotal = Math.max(0, (Number(row.qtyInput) || 0) * (Number(row.unitPriceInput) || 0))
        return (
          <div
            key={row.rowKey}
            data-testid={`invoice-draft-row-${idx + 1}`}
            className="rounded-[14px] border border-[var(--border)] bg-white p-3"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-extrabold text-[#063A5E]">
                  Item #{idx + 1}
                </span>
                <span className="rounded-full bg-[#EFF8FD] px-2 py-0.5 text-[11px] font-extrabold text-[#0A6EBD] tabular-nums">
                  {formatRupiah(rowSubtotal)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['goods', 'service', 'other'] as InvoiceItemType[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() =>
                      updateRow(row.rowKey, {
                        itemType: kind,
                        koiItemPublicId: kind === 'goods' ? row.koiItemPublicId : null,
                        stockBadge:
                          kind === 'goods'
                            ? row.stockBadge
                            : 'Tanpa potong stok fisik gudang',
                      })
                    }
                    className={`min-h-[36px] rounded-full border px-3 text-[11px] font-bold transition ${
                      row.itemType === kind
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[#D6EBF7] bg-[#EFF8FD]/60 text-[#063A5E]'
                    }`}
                  >
                    {kind === 'goods' ? 'Barang (Gudang)' : kind === 'service' ? 'Jasa' : 'Lainnya'}
                  </button>
                ))}
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeRows((prev) => prev.filter((item) => item.rowKey !== row.rowKey))
                    }
                    className="min-h-[36px] rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-2.5 text-[11px] font-bold text-[#DC2626]"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                  Nama Item / Jasa * (ketik min. 2 huruf)
                </label>
                <SmartItemNameInput
                  value={row.itemName}
                  suggestions={itemSuggestions}
                  enableStockDetection={row.itemType === 'goods'}
                  stockContextLabel="kuitansi"
                  activeStockBadge={row.stockBadge}
                  onClearStockLink={() =>
                    updateRow(row.rowKey, {
                      koiItemPublicId: null,
                      stockBadge: null,
                    })
                  }
                  onSelectStockAction={(choice) => handleStockChoice(row.rowKey, choice)}
                  onChange={(val) =>
                    updateRow(row.rowKey, {
                      itemName: val,
                      koiItemPublicId: null,
                      stockBadge:
                        row.itemType !== 'goods'
                          ? 'Tanpa potong stok fisik gudang'
                          : val.trim().length >= 2
                            ? 'Bila belum ada di gudang, otomatis jadi aset gudang baru'
                            : null,
                    })
                  }
                  placeholder="Ketik pakan, koi, pompa, jasa kolam, dll."
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:col-span-3">
                <div>
                  <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">Jumlah</label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={row.qtyInput}
                    onChange={(e) => updateRow(row.rowKey, { qtyInput: e.target.value })}
                    className="pond-input min-h-[44px] w-full px-2.5 tabular-nums"
                  />
                </div>
                <div>
                  <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">Satuan</label>
                  <input
                    type="text"
                    value={row.unit}
                    onChange={(e) => updateRow(row.rowKey, { unit: e.target.value })}
                    placeholder="unit / ekor / bulan"
                    className="pond-input min-h-[44px] w-full px-2.5"
                  />
                </div>
              </div>

              <div className="sm:col-span-4">
                <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                  Harga Satuan (Rp) *
                </label>
                <RupiahInput
                  value={row.unitPriceInput}
                  onChange={(val) => updateRow(row.rowKey, { unitPriceInput: val })}
                  className="pond-input min-h-[44px] w-full px-3 font-extrabold text-[#063A5E]"
                />
              </div>
            </div>

            <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-2">
              <div className="flex-1">
                <label className="pond-meta mb-0.5 block font-bold text-[#5B7A8C]">
                  Keterangan Item (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={row.itemNotes}
                  onChange={(e) => updateRow(row.rowKey, { itemNotes: e.target.value })}
                  placeholder="Contoh: ukuran, warna, garansi, atau rincian pekerjaan"
                  className="pond-input min-h-[44px] w-full px-3"
                />
              </div>
              <VoiceMicButton
                value={row.itemNotes}
                onChange={(nextVal) => updateRow(row.rowKey, { itemNotes: nextVal.slice(0, 500) })}
                label="Dikte Ket."
              />
            </div>

            {canViewCost && row.itemType === 'goods' && !row.koiItemPublicId && (
              <div className="mt-2 max-w-[260px]">
                <label className="pond-meta mb-0.5 block font-bold text-[#5B7A8C]">
                  Harga Modal / Nilai Aset Satuan (Opsional, Rp)
                </label>
                <RupiahInput
                  value={row.unitCostInput}
                  onChange={(val) => updateRow(row.rowKey, { unitCostInput: val })}
                  className="pond-input min-h-[44px] w-full px-2.5"
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
